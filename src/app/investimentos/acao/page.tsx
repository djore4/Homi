"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { money } from "@/lib/format";
import { canInvest, invest, type Position, type PositionDetail, type Range, type T212 } from "@/lib/invest";
import { cur, daysSince, fmtNum, pct, shortDate, signed, tone } from "@/lib/investFormat";
import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { PriceChart } from "@/components/PriceChart";
import { ErrorCard, Skeleton } from "@/components/Skeleton";

const RANGES: [Range, string][] = [
  ["1w", "1S"],
  ["1m", "1M"],
  ["3m", "3M"],
  ["6m", "6M"],
  ["1y", "1A"],
  ["5y", "5A"],
];

export default function Acao() {
  return (
    <Suspense>
      <AcaoInner />
    </Suspense>
  );
}

function AcaoInner() {
  const { email } = useHousehold();
  const ticker = useSearchParams().get("t") ?? "";
  const [t212, setT212] = useState<T212 | null>(null);
  const [err, setErr] = useState("");
  const [range, setRange] = useState<Range>("6m");
  const [detail, setDetail] = useState<PositionDetail | null>(null);
  const [detailErr, setDetailErr] = useState("");
  const [loadingChart, setLoadingChart] = useState(true);
  const allowed = canInvest(email);

  useEffect(() => {
    if (!allowed) return;
    invest.t212().then(setT212, (e) => setErr(String(e.message ?? e)));
  }, [allowed]);

  useEffect(() => {
    if (!allowed || !ticker) return;
    let live = true;
    setLoadingChart(true);
    invest.position(ticker, range).then(
      (d) => live && (setDetail(d), setDetailErr(""), setLoadingChart(false)),
      (e) => live && (setDetailErr(String(e.message ?? e)), setLoadingChart(false)),
    );
    return () => {
      live = false;
    };
  }, [allowed, ticker, range]);

  if (!allowed) return <ErrorCard message="Sem acesso a esta secção." />;
  const back = <BackButton href="/investimentos/" label="Investimentos" />;
  if (err)
    return (
      <div className="space-y-5">
        {back}
        <ErrorCard message={err} />
      </div>
    );
  if (!t212)
    return (
      <div className="space-y-5">
        {back}
        <Skeleton className="h-24" />
        <Skeleton className="h-80" />
        <Skeleton className="h-64" />
      </div>
    );

  const p = t212.positions.find((x) => x.ticker === ticker);
  if (!p)
    return (
      <div className="space-y-5">
        {back}
        <ErrorCard message="Esta posição já não está na carteira." />
      </div>
    );

  return (
    <div className="space-y-5">
      {back}
      <Header p={p} d={detail} />

      <div className="card p-4 sm:p-5">
        <div className="seg mb-4 text-xs">
          {RANGES.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)} className="!py-1.5 !text-xs">
              {l}
            </button>
          ))}
        </div>
        {loadingChart && !detail ? (
          <Skeleton className="h-[290px]" />
        ) : detailErr ? (
          <p className="py-16 text-center text-sm text-muted">Não foi possível carregar o gráfico: {detailErr}</p>
        ) : detail?.chartError ? (
          <p className="py-16 text-center text-sm text-muted">Gráfico indisponível ({detail.chartError}).</p>
        ) : detail ? (
          <div className={loadingChart ? "opacity-50 transition" : "transition"}>
            <PriceChart
              points={detail.points}
              entry={p.avgPrice || null}
              orders={detail.orders}
              currency={p.currency ?? detail.currency}
              intraday={range === "1w"}
            />
          </div>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PositionCard p={p} />
        <MarketCard p={p} d={detail} />
      </div>

      {detail && <OrdersCard p={p} d={detail} />}
    </div>
  );
}

function Header({ p, d }: { p: Position; d: PositionDetail | null }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-muted">
          {[p.code, d?.exchange, p.isin].filter(Boolean).join(" · ")}
        </p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{p.name}</h1>
      </div>
      <div className="text-right">
        <p className="tnum text-2xl font-bold tracking-tight">{cur(p.price, p.currency)}</p>
        {p.dayPct != null && (
          <p className={`tnum text-sm font-semibold ${tone(p.dayPct)}`}>
            {pct(p.dayPct, 2)} <span className="font-medium text-muted">hoje</span>
          </p>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, sub, cls = "" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`tnum text-right font-semibold ${cls}`}>
        {value}
        {sub && <span className="block text-xs font-medium text-muted">{sub}</span>}
      </dd>
    </div>
  );
}

function PositionCard({ p }: { p: Position }) {
  const diff = p.price - p.avgPrice;
  const diffPct = p.avgPrice > 0 ? (p.price / p.avgPrice - 1) * 100 : null;
  const retPct = p.costEur ? (p.ppl / p.costEur) * 100 : null;
  const toEntry = diff < 0 && p.price > 0 ? (p.avgPrice / p.price - 1) * 100 : null;
  const foreign = p.currency && p.currency !== "EUR";
  return (
    <div className="card p-5">
      <h2 className="mb-1 font-bold">A tua posição</h2>
      <dl className="divide-y divide-line">
        <Row label="Preço médio de entrada" value={cur(p.avgPrice, p.currency)} />
        <Row label="Preço atual" value={cur(p.price, p.currency)} />
        <Row
          label="Diferencial para a entrada"
          cls={tone(diff)}
          value={`${diff > 0 ? "+" : ""}${cur(diff, p.currency)}`}
          sub={diffPct != null ? `${pct(diffPct, 2)} por ação` : undefined}
        />
        {toEntry != null && <Row label="Subida para voltar à entrada" value={pct(toEntry, 1)} />}
        <Row label="Quantidade" value={fmtNum(p.quantity, p.quantity % 1 ? 4 : 0)} />
        <Row label="Valor atual" value={p.valueEur != null ? money(p.valueEur) : cur(p.valueNative, p.currency)} sub={foreign ? cur(p.valueNative, p.currency) : undefined} />
        {p.costEur != null && <Row label="Custo (investido)" value={money(p.costEur)} sub={foreign ? cur(p.quantity * p.avgPrice, p.currency) : undefined} />}
        <Row
          label="Ganho / perda"
          cls={tone(p.ppl)}
          value={signed(p.ppl)}
          sub={retPct != null ? pct(retPct, 2) : undefined}
        />
        {foreign && Math.abs(p.fxPpl) > 0.005 && (
          <Row
            label="Preço / câmbio"
            value={
              <>
                <span className={tone(p.ppl - p.fxPpl)}>{signed(p.ppl - p.fxPpl)}</span>
                <span className="text-muted"> / </span>
                <span className={tone(p.fxPpl)}>{signed(p.fxPpl)}</span>
              </>
            }
          />
        )}
        {p.weight != null && <Row label="Peso na carteira" value={`${fmtNum(p.weight, 1)}%`} />}
        {p.since && <Row label="Primeira compra" value={shortDate(p.since)} sub={`há ${daysSince(p.since)} dias`} />}
        <Row label="Dividendos recebidos" value={money(p.dividends)} />
      </dl>
    </div>
  );
}

function RangeBar({ lo, hi, marks, currency }: { lo: number; hi: number; marks: { v: number; label: string; color: string }[]; currency: string | null }) {
  const pos = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo || 1)) * 100))}%`;
  return (
    <div className="pt-1">
      <div className="relative h-2 rounded-full bg-soft">
        {marks.map((m) => (
          <span
            key={m.label}
            title={`${m.label}: ${cur(m.v, currency)}`}
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card"
            style={{ left: pos(m.v), background: m.color }}
          />
        ))}
      </div>
      <div className="tnum mt-2 flex justify-between text-xs text-muted">
        <span>{cur(lo, currency)}</span>
        <span>{cur(hi, currency)}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        {marks.map((m) => (
          <span key={m.label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
            {m.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function MarketCard({ p, d }: { p: Position; d: PositionDetail | null }) {
  if (!d) return <Skeleton className="h-64" />;
  const c = p.currency ?? d.currency;
  const pts = d.points.map((x) => x.c);
  const pHi = pts.length ? Math.max(...pts) : null;
  const pLo = pts.length ? Math.min(...pts) : null;
  const fromHigh = d.high52 ? (p.price / d.high52 - 1) * 100 : null;
  const fromLow = d.low52 ? (p.price / d.low52 - 1) * 100 : null;
  const marks = [
    { v: p.price, label: "atual", color: "var(--accent)" },
    ...(p.avgPrice ? [{ v: p.avgPrice, label: "entrada", color: "var(--ink)" }] : []),
  ];
  return (
    <div className="card p-5">
      <h2 className="mb-1 font-bold">Mercado</h2>
      {d.high52 && d.low52 ? (
        <div className="py-2.5">
          <p className="mb-2 text-sm text-muted">Intervalo de 52 semanas</p>
          <RangeBar lo={Math.min(d.low52, p.avgPrice || d.low52)} hi={Math.max(d.high52, p.avgPrice || d.high52)} marks={marks} currency={c} />
        </div>
      ) : null}
      <dl className="divide-y divide-line">
        {d.high52 && <Row label="Máximo 52 semanas" value={cur(d.high52, c)} sub={fromHigh != null ? `${pct(fromHigh)} do máximo` : undefined} />}
        {d.low52 && <Row label="Mínimo 52 semanas" value={cur(d.low52, c)} sub={fromLow != null ? `${pct(fromLow)} acima do mínimo` : undefined} />}
        {pHi != null && pLo != null && <Row label="Máx / mín no gráfico" value={`${cur(pHi, c)} / ${cur(pLo, c)}`} />}
        {d.dayHigh && d.dayLow && <Row label="Intervalo do dia" value={`${cur(d.dayLow, c)} – ${cur(d.dayHigh, c)}`} />}
        {p.prevClose && <Row label="Fecho anterior" value={cur(p.prevClose, c)} />}
        {d.symbol && <Row label="Símbolo (Yahoo)" value={d.symbol} />}
      </dl>
    </div>
  );
}

function OrdersCard({ p, d }: { p: Position; d: PositionDetail }) {
  const [all, setAll] = useState(false);
  const ords = [...d.orders].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const buys = ords.filter((o) => o.side === "BUY");
  const sells = ords.filter((o) => o.side === "SELL");
  const sumEur = (xs: typeof ords) => xs.reduce((s, o) => s + (o.eur ?? 0), 0);
  const best = buys.length ? buys.reduce((a, b) => (b.price < a.price ? b : a)) : null;
  const worst = buys.length ? buys.reduce((a, b) => (b.price > a.price ? b : a)) : null;
  const shown = all ? ords : ords.slice(0, 8);
  return (
    <div className="card overflow-hidden">
      <div className="p-5 pb-3">
        <h2 className="font-bold">Ordens executadas</h2>
        {d.ordersError ? (
          <p className="mt-1 text-sm text-muted">Não foi possível obter as ordens ({d.ordersError}). Tenta daqui a um minuto.</p>
        ) : (
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Mini label="Compras" value={`${buys.length}`} hint={money(sumEur(buys))} />
            <Mini label="Vendas" value={`${sells.length}`} hint={money(sumEur(sells))} />
            {best && <Mini label="Compra mais barata" value={cur(best.price, p.currency)} hint={best.at ? shortDate(best.at) : undefined} />}
            {worst && <Mini label="Compra mais cara" value={cur(worst.price, p.currency)} hint={worst.at ? shortDate(worst.at) : undefined} />}
          </dl>
        )}
      </div>
      {ords.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {shown.map((o, i) => {
            const vs = o.price > 0 ? (p.price / o.price - 1) * 100 : null;
            return (
              <li key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[11px] font-bold ${
                    o.side === "BUY" ? "bg-success/15 text-success" : "bg-danger/15 text-danger"
                  }`}
                >
                  {o.side === "BUY" ? "C" : "V"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="tnum font-semibold">
                    {fmtNum(o.quantity, o.quantity % 1 ? 4 : 0)} × {cur(o.price, p.currency)}
                  </p>
                  <p className="text-xs text-muted">{o.at ? shortDate(o.at) : "—"}</p>
                </div>
                <div className="text-right">
                  {o.eur != null && <p className="tnum font-bold">{money(o.eur)}</p>}
                  {o.side === "BUY" && vs != null && <p className={`tnum text-xs font-semibold ${tone(vs)}`}>{pct(vs)} desde</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {ords.length > 8 && (
        <button className="w-full border-t border-line px-5 py-3 text-sm font-semibold text-accent" onClick={() => setAll((x) => !x)}>
          {all ? "Mostrar menos" : `Ver todas (${ords.length})`}
        </button>
      )}
      {d.dividends.length > 0 && (
        <div className="border-t border-line px-5 py-4">
          <p className="mb-2 text-sm font-semibold">Dividendos</p>
          <ul className="space-y-1 text-sm">
            {d.dividends.map((x, i) => (
              <li key={i} className="flex justify-between">
                <span className="text-muted">{shortDate(x.at)}</span>
                <span className="tnum font-semibold">{money(x.amt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-soft px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="tnum mt-0.5 font-bold">{value}</dd>
      {hint && <dd className="text-[11px] text-muted">{hint}</dd>}
    </div>
  );
}
