"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { money } from "@/lib/format";
import { invest, type JournalData, type Position, type PprFund, type T212 } from "@/lib/invest";
import { buildJournal, type JDay, type Journal, type Mark } from "@/lib/journal";
import { ago, cur, fmtNum, pct, qty, signed, tone } from "@/lib/investFormat";
import { useMoneyHidden } from "@/lib/privacy";
import { BackButton } from "@/components/BackButton";
import { ErrorCard, Skeleton } from "@/components/Skeleton";

/* ───────────────────────── ativos ───────────────────────── */

interface Asset {
  key: string; // "t:<ticker>" | "p:<fundId>"
  code: string;
  name: string;
  kind: string; // AÇÃO / ETF / PPR
  currency: string;
  unit: string; // "ações" | "unidades"
  ppl: number | null; // resultado oficial (T212, inclui câmbio)
  position?: Position;
  fund?: PprFund;
}

function assetsOf(t212: T212 | null, funds: PprFund[] | null): Asset[] {
  const out: Asset[] = [];
  for (const p of [...(t212?.positions ?? [])].sort((a, b) => (b.valueEur ?? 0) - (a.valueEur ?? 0))) {
    out.push({
      key: `t:${p.ticker}`,
      code: p.code,
      name: p.name,
      kind: p.type === "ETF" ? "ETF" : "AÇÃO",
      currency: p.currency ?? "EUR",
      unit: p.type === "ETF" ? "unidades" : "ações",
      ppl: p.ppl,
      position: p,
    });
  }
  for (const f of funds ?? []) {
    if (!f.buys.length) continue;
    out.push({ key: `p:${f.id}`, code: f.name.slice(0, 14), name: f.name, kind: "PPR", currency: "EUR", unit: "unidades", ppl: null, fund: f });
  }
  return out;
}

/** PPR: cotações registadas + preço implícito de cada entrega (€ / unidades) nos dias sem cotação. */
function pprJournal(f: PprFund): Journal | null {
  const map = new Map<string, number>();
  for (const b of f.buys) if (b.units > 0) map.set(b.d, b.amt / b.units);
  for (const p of f.pxh ?? []) map.set(p.d, p.v);
  if (f.price) map.set(f.price.d, f.price.v);
  const daily = [...map].map(([d, c]) => ({ d, c })).sort((a, b) => a.d.localeCompare(b.d));
  return buildJournal({
    daily,
    fx: 1,
    execs: f.buys.map((b) => ({ at: b.d, side: "BUY" as const, qty: b.units, price: b.amt / b.units })),
    qtyNow: f.buys.reduce((s, b) => s + b.units, 0),
    since: f.buys[0]?.d ?? null,
    today: new Date().toISOString().slice(0, 10),
  });
}

/* ───────────────────────── página ───────────────────────── */

export default function Diario() {
  return (
    <Suspense>
      <DiarioInner />
    </Suspense>
  );
}

function DiarioInner() {
  useMoneyHidden();
  const router = useRouter();
  const sel = useSearchParams().get("a");
  const [t212, setT212] = useState<T212 | null>(null);
  const [funds, setFunds] = useState<PprFund[] | null>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(0);

  useEffect(() => {
    invest.t212().then(setT212, (e) => setErr(String(e.message ?? e))).finally(() => setLoaded((n) => n + 1));
    invest.ppr().then((r) => setFunds(r.funds), () => setFunds([])).finally(() => setLoaded((n) => n + 1));
  }, []);

  const assets = useMemo(() => assetsOf(t212, funds), [t212, funds]);
  const asset = assets.find((a) => a.key === sel) ?? assets[0] ?? null;
  const back = <BackButton href="/investimentos/" label="Investimentos" />;

  return (
    <div className="space-y-5">
      {back}
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Diário de bordo</p>
        <h1 className="text-2xl font-bold tracking-tight">Acompanhamento dia a dia</h1>
      </div>

      {assets.length > 0 && (
        <div className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          <div className="seg w-max">
            {assets.map((a) => (
              <button
                key={a.key}
                type="button"
                aria-pressed={asset?.key === a.key}
                onClick={() => router.replace(`/investimentos/diario/?a=${encodeURIComponent(a.key)}`, { scroll: false })}
                className="!px-3.5 !py-2 !text-sm whitespace-nowrap"
              >
                {a.code}
              </button>
            ))}
          </div>
        </div>
      )}

      {err && !assets.length && <ErrorCard message={err} />}
      {loaded < 2 && !assets.length ? (
        <>
          <Skeleton className="h-[34rem]" />
          <Skeleton className="h-72" />
        </>
      ) : !asset ? (
        !err && <div className="card p-8 text-center text-sm text-muted">Sem posições nem PPR com entregas.</div>
      ) : (
        <AssetJournal key={asset.key} asset={asset} />
      )}
    </div>
  );
}

function AssetJournal({ asset }: { asset: Asset }) {
  const [data, setData] = useState<JournalData | null>(null);
  const [err, setErr] = useState("");
  const [at, setAt] = useState(0);

  useEffect(() => {
    if (!asset.position) return;
    let live = true;
    invest.journal(asset.position.ticker, asset.position.since).then(
      (d) => live && (setData(d), setAt(Date.now())),
      (e) => live && setErr(String(e.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [asset.position]);

  const j = useMemo<Journal | null>(() => {
    if (asset.fund) return pprJournal(asset.fund);
    if (!data || !asset.position) return null;
    const p = asset.position;
    return buildJournal({
      daily: data.daily,
      execs: data.orders.filter((o) => o.at).map((o) => ({ at: o.at!, side: o.side, qty: o.quantity, price: o.price })),
      fx: data.fx ?? 1,
      gmtoffset: data.gmtoffset,
      bench: data.bench?.daily,
      intraday: data.intraday,
      livePrice: p.price || data.price,
      qtyNow: p.quantity,
      since: p.since,
    });
  }, [asset, data]);

  if (err) return <ErrorCard message={`Não foi possível carregar o diário: ${err}`} />;
  if (asset.position && !data)
    return (
      <>
        <Skeleton className="h-[34rem]" />
        <Skeleton className="h-72" />
      </>
    );
  if (!j) return <div className="card p-8 text-center text-sm text-muted">Ainda não há dados suficientes para este ativo.</div>;

  const benchName = data?.bench?.name ?? null;
  return (
    <>
      <Hero asset={asset} j={j} />
      {data?.ordersError && (
        <p className="px-1 text-xs text-muted">Ordens da T212 indisponíveis agora ({data.ordersError}); os dias sem operações continuam certos.</p>
      )}
      <Timeline asset={asset} j={j} benchName={benchName} at={asset.fund ? null : at} />
    </>
  );
}

/* ───────────────────────── cabeçalho ───────────────────────── */

const px = (n: number, c: string) => cur(n, c, Math.abs(n) < 2 ? 4 : n < 100 ? 3 : 2);
const longDay = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
const shortDay = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: "short" });

function Hero({ asset, j }: { asset: Asset; j: Journal }) {
  const c = asset.currency;
  const move = j.firstPrice && j.lastPrice ? (j.lastPrice / j.firstPrice - 1) * 100 : null;
  const vsAvg = j.avg > 0 && j.lastPrice ? (j.lastPrice / j.avg - 1) * 100 : null;
  const foreign = c !== "EUR";
  return (
    <section
      className="card overflow-hidden p-5 sm:p-6"
      style={{
        background:
          "linear-gradient(160deg, color-mix(in srgb, var(--accent) 9%, var(--card)) 0%, var(--card) 45%, color-mix(in srgb, " +
          (j.total >= 0 ? "var(--success)" : "var(--danger)") +
          " 8%, var(--card)) 100%)",
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-bold tracking-wider text-accent">{asset.kind}</span>
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
          {asset.code} · dia {j.days[j.days.length - 1].n} desde a abertura
        </span>
      </div>
      <p className={`tnum mt-2 text-4xl font-bold tracking-tight ${tone(j.total)}`}>{signed(j.total)}</p>
      <p className="tnum mt-1 text-sm leading-relaxed text-muted">
        Desde {longDay(j.start)} · realizado {signed(j.realized)} · por realizar {signed(j.unrealized)}
        {asset.ppl != null && foreign && <> · na T212, com câmbio: {signed(asset.ppl)}</>}
      </p>

      <PnlCurve days={j.days} />

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Tile label={`${asset.code} desde a 1.ª compra`} value={move != null ? pct(move) : "—"} cls={tone(move)} sub={j.firstPrice && j.lastPrice ? `${px(j.firstPrice, c)} → ${px(j.lastPrice, c)}` : undefined} />
        <Tile label="Melhor dia" value={j.best ? signed(j.best.pnl) : "—"} cls={tone(j.best?.pnl)} sub={j.best ? shortDay(j.best.d) : "ainda nenhum"} />
        <Tile label="Pior dia" value={j.worst ? signed(j.worst.pnl) : "—"} cls={tone(j.worst?.pnl)} sub={j.worst ? shortDay(j.worst.d) : "ainda nenhum"} />
        <Tile label="Pico / fundo" value={signed(j.peak)} cls={tone(j.peak)} sub={`fundo ${signed(j.trough)}`} />
        <Tile
          label={asset.fund ? "Entregas" : "Execuções"}
          value={asset.fund ? String(j.buys) : `${j.buys} ↑ · ${j.sells} ↓`}
          sub={`${asset.fund ? "unidades" : "compras"}: ${qty(j.bought, j.bought % 1 ? 2 : 0)}${j.synthetic ? ` (+${qty(j.synthetic, j.synthetic % 1 ? 2 : 0)} sem histórico)` : ""}`}
        />
        <Tile
          label="Preço médio"
          value={j.avg ? px(j.avg, c) : "—"}
          cls="text-[#b5741a]"
          sub={vsAvg != null ? `preço a ${pct(vsAvg)} do PM` : undefined}
        />
      </div>

      <Heatmap days={j.days} />
      {foreign && (
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          Valores em {asset.currency} convertidos para € ao câmbio de hoje; não incluem o ganho/perda do câmbio.
        </p>
      )}
    </section>
  );
}

function Tile({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card/80 p-3.5 backdrop-blur">
      <p className="text-[11px] font-semibold uppercase leading-tight tracking-[0.12em] text-muted">{label}</p>
      <p className={`tnum mt-1.5 text-lg font-bold leading-tight ${cls}`}>{value}</p>
      {sub && <p className="tnum mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

/** Resultado acumulado: verde acima de zero, vermelho abaixo, zero a tracejado. */
function PnlCurve({ days }: { days: JDay[] }) {
  const W = 320;
  const H = 110;
  if (days.length < 2) return null;
  const ys = [0, ...days.map((d) => d.cum)];
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (days.length - 1)) * W;
  const y = (v: number) => 6 + ((hi - v) / span) * (H - 12);
  const line = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.cum).toFixed(1)}`).join("");
  const z = y(0);
  const area = `${line}L${W},${z}L0,${z}Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-4 h-28 w-full" role="img" aria-label="Resultado acumulado ao longo do tempo">
      <defs>
        <clipPath id="j-up">
          <rect x="0" y="0" width={W} height={z} />
        </clipPath>
        <clipPath id="j-dn">
          <rect x="0" y={z} width={W} height={H - z} />
        </clipPath>
      </defs>
      <g clipPath="url(#j-up)">
        <path d={area} fill="var(--success)" opacity="0.16" />
        <path d={line} fill="none" stroke="var(--success)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </g>
      <g clipPath="url(#j-dn)">
        <path d={area} fill="var(--danger)" opacity="0.16" />
        <path d={line} fill="none" stroke="var(--danger)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </g>
      <line x1="0" x2={W} y1={z} y2={z} stroke="var(--muted)" strokeDasharray="3 3" strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.6" />
    </svg>
  );
}

/** Um quadrado por dia: cor e intensidade pelo resultado do dia. */
function Heatmap({ days }: { days: JDay[] }) {
  const shown = days.slice(-120);
  const max = Math.max(...shown.map((d) => Math.abs(d.pnl)), 1e-9);
  return (
    <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Resultado de cada dia">
      {shown.map((d) => {
        const k = Math.abs(d.pnl) / max;
        const col = d.pnl >= 0 ? "var(--success)" : "var(--danger)";
        return (
          <span
            key={d.d}
            title={`${shortDay(d.d)}: ${signed(d.pnl)}`}
            className="h-5 w-5 rounded-md"
            style={{ background: `color-mix(in srgb, ${col} ${Math.round(12 + k * 78)}%, var(--card))` }}
          />
        );
      })}
    </div>
  );
}

/* ───────────────────────── linha do tempo ───────────────────────── */

type Filter = "all" | "ops" | "marks";
const MARK: Record<Mark, { label: string; cls: string } | null> = {
  open: { label: "Abertura", cls: "bg-accent-soft text-accent" },
  best: { label: "Melhor dia", cls: "bg-success/12 text-success" },
  worst: { label: "Pior dia", cls: "bg-danger/12 text-danger" },
  peak: { label: "Novo máximo", cls: "bg-success/12 text-success" },
  trough: { label: "Novo mínimo", cls: "bg-danger/12 text-danger" },
  big: { label: "Movimento ≥ 5%", cls: "bg-[#e5a23a]/15 text-[#b5741a]" },
  sell: null, // já aparece como badge de venda
};
const PAGE = 30;

function Timeline({ asset, j, benchName, at }: { asset: Asset; j: Journal; benchName: string | null; at: number | null }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [n, setN] = useState(PAGE);
  const list = [...j.days]
    .reverse()
    .filter((d) => (filter === "ops" ? d.execs.length > 0 : filter === "marks" ? d.marks.some((m) => m !== "sell") || d.sold > 0 : true));
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="seg text-sm">
          {(
            [
              ["all", "Todos"],
              ["ops", "Operações"],
              ["marks", "Marcos"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => (setFilter(k), setN(PAGE))} className="!px-3 !py-1.5 !text-sm">
              {l}
            </button>
          ))}
        </div>
        {at ? <p className="text-xs text-muted">Atualizado {ago(at)}</p> : <p className="text-xs text-muted">Cotações registadas à mão</p>}
      </div>

      {list.length === 0 && <p className="card p-6 text-center text-sm text-muted">Nenhum dia neste filtro.</p>}
      <ol className="space-y-4">
        {list.slice(0, n).map((d, i) => (
          <DayCard key={d.d} asset={asset} d={d} benchName={benchName} last={i === Math.min(n, list.length) - 1} />
        ))}
      </ol>
      {list.length > n && (
        <button type="button" className="btn btn-ghost w-full" onClick={() => setN((x) => x + PAGE)}>
          Ver mais dias ({list.length - n})
        </button>
      )}
    </section>
  );
}

function dayTitle(d: JDay, ppr: boolean) {
  if (d.live) return "Dia em curso";
  if (d.marks.includes("open")) return "Abertura da posição";
  if (d.bought && d.sold) return "Compras e vendas";
  if (d.sold) return "Venda";
  if (d.bought) return ppr ? "Entrega" : "Reforço da posição";
  if (d.marks.includes("best")) return "Melhor dia";
  if (d.marks.includes("worst")) return "Pior dia";
  if (d.pct == null || Math.abs(d.pct) < 0.05) return "Dia estável";
  return d.pct > 0 ? "Dia de subida" : "Dia de descida";
}

function narrative(d: JDay, asset: Asset, benchName: string | null) {
  const c = asset.currency;
  const parts: string[] = [];
  if (d.pct != null && d.prevClose != null) {
    let s = `${asset.code} ${pct(d.pct)} (${px(d.prevClose, c)} → ${px(d.close, c)})`;
    if (benchName && d.benchPct != null) s += `, com o ${benchName} a ${pct(d.benchPct)}`;
    parts.push(s + ".");
  } else {
    parts.push(`${asset.code} a ${px(d.close, c)}.`);
  }
  const ex = d.execs.filter((e) => !e.synthetic);
  const syn = d.execs.find((e) => e.synthetic);
  if (syn) parts.push(`${qty(syn.qty, syn.qty % 1 ? 2 : 0)} ${asset.unit} já detidas antes do histórico de ordens disponível.`);
  const word = (side: "BUY" | "SELL") => (side === "SELL" ? "venda" : asset.fund ? "entrega" : "compra");
  if (ex.length > 0 && ex.length <= 3) {
    const t = ex.map((e, i) => `${i ? word(e.side) : word(e.side)[0].toUpperCase() + word(e.side).slice(1)} de ${qty(e.qty, e.qty % 1 ? 2 : 0)} a ${px(e.price, c)}`);
    parts.push(t.join("; ") + ".");
  } else if (ex.length > 3) {
    if (d.bought) parts.push(`${ex.filter((e) => e.side === "BUY").length} compras, ${qty(d.bought, d.bought % 1 ? 2 : 0)} ${asset.unit} no total.`);
    if (d.sold) parts.push(`${ex.filter((e) => e.side === "SELL").length} vendas, ${qty(d.sold, d.sold % 1 ? 2 : 0)} ${asset.unit} no total.`);
  }
  const lead = d.live ? "Até agora, o" : asset.fund ? "Desde a cotação anterior, o" : "No dia, o";
  parts.push(`${lead} resultado variou ${signed(d.pnl)}; acumulado ${signed(d.cum)}.`);
  return parts.join(" ");
}

function DayCard({ asset, d, benchName, last }: { asset: Asset; d: JDay; benchName: string | null; last: boolean }) {
  const date = new Date(d.d + "T12:00:00");
  const ppr = !!asset.fund;
  const badges: { label: string; cls: string }[] = [];
  if (d.live) badges.push({ label: "Em curso", cls: "bg-accent-soft text-accent" });
  if (d.bought) badges.push({ label: `${ppr ? "Entrega" : "Compra"} +${qty(d.bought, d.bought % 1 ? 2 : 0)}`, cls: "bg-success/12 text-success" });
  if (d.sold) badges.push({ label: `Venda −${qty(d.sold, d.sold % 1 ? 2 : 0)}`, cls: "bg-danger/12 text-danger" });
  for (const m of d.marks) if (MARK[m]) badges.push(MARK[m]!);
  const dot = d.pnl > 0 ? "bg-success" : d.pnl < 0 ? "bg-danger" : "bg-muted";
  const ex = d.execs.filter((e) => !e.synthetic);

  return (
    <li className="relative grid grid-cols-[3.25rem_1fr] gap-3">
      <div className="relative flex flex-col items-center pt-3 text-center">
        {!last && <span className="absolute bottom-[-1rem] top-3 w-px bg-line" aria-hidden />}
        <span className={`relative h-3 w-3 rounded-full ring-4 ring-bg ${dot}`} />
        <span className="relative mt-1.5 flex flex-col items-center bg-bg py-1">
          <span className="tnum text-xl font-bold leading-none">{date.getDate()}</span>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {date.toLocaleDateString("pt-PT", { month: "short" }).replace(".", "")}
          </span>
          <span className="mt-1 text-[11px] text-muted">dia {d.n}</span>
        </span>
      </div>

      <article className="card min-w-0 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <span key={b.label} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.cls}`}>
                {b.label}
              </span>
            ))}
          </div>
          <span className="shrink-0 text-xs text-muted">{date.toLocaleDateString("pt-PT", { weekday: "long" }).split("-")[0]}</span>
        </div>
        <h3 className="mt-2 text-lg font-bold tracking-tight">{dayTitle(d, ppr)}</h3>
        <p className="mt-1 text-sm italic leading-relaxed text-ink/80">{narrative(d, asset, benchName)}</p>

        {d.intraday.length > 3 && <Intraday d={d} currency={asset.currency} />}

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          <Stat label={asset.code} value={d.pct != null ? pct(d.pct) : "—"} cls={tone(d.pct)} />
          {benchName ? <Stat label={benchName} value={d.benchPct != null ? pct(d.benchPct) : "—"} cls={tone(d.benchPct)} /> : <Stat label="Preço" value={px(d.close, asset.currency)} />}
          <Stat label={d.live ? "Hoje" : ppr ? "No período" : "No dia"} value={signed(d.pnl)} cls={tone(d.pnl)} />
          <Stat label="Acumulado" value={signed(d.cum)} cls={tone(d.cum)} />
          <Stat label="Posição" value={`${qty(d.qty, d.qty % 1 ? 2 : 0)}`} />
          <Stat label="Preço médio" value={d.avg ? px(d.avg, asset.currency) : "—"} />
        </dl>

        {ex.length > 0 && (
          <ul className="mt-4 space-y-1.5 border-t border-line pt-3">
            {ex.slice(0, 12).map((e, i) => (
              <li key={i} className="tnum flex items-center gap-2.5 text-sm">
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md text-xs font-bold text-white ${e.side === "BUY" ? "bg-success" : "bg-danger"}`}>
                  {e.side === "BUY" ? "+" : "−"}
                </span>
                {e.at.length > 10 && (
                  <span className="text-muted">{new Date(e.at).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</span>
                )}
                <span className="min-w-0">
                  {e.side === "BUY" ? (ppr ? "Entrega" : "Compra") : "Venda"} de <b>{qty(e.qty, e.qty % 1 ? 4 : 0)}</b> a <b>{px(e.price, asset.currency)}</b>
                </span>
              </li>
            ))}
            {ex.length > 12 && <li className="text-xs text-muted">+ {ex.length - 12} operações</li>}
          </ul>
        )}
      </article>
    </li>
  );
}

function Stat({ label, value, cls = "" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className={`tnum truncate font-bold ${cls}`}>{value}</dd>
    </div>
  );
}

/** Evolução do preço ao longo do dia, com o preço médio e as operações. */
function Intraday({ d, currency }: { d: JDay; currency: string }) {
  const W = 320;
  const H = 110;
  const pts = d.intraday;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const ex = d.execs.filter((e) => !e.synthetic && e.at.length > 10);
  const ys = pts.map((p) => p.c).concat(ex.map((e) => e.price));
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  const pad = (hi - lo || hi * 0.01 || 1) * 0.1;
  lo -= pad;
  hi += pad;
  const R = W - 58; // espaço à direita para as etiquetas
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * R;
  const y = (v: number) => 8 + ((hi - v) / (hi - lo)) * (H - 28);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.c).toFixed(1)}`).join("");
  const up = pts[pts.length - 1].c >= pts[0].c;
  const col = up ? "var(--success)" : "var(--danger)";
  const avgIn = d.avg > 0 && d.avg >= lo && d.avg <= hi;
  const hours = [0, 0.33, 0.66, 1].map((k) => t0 + k * (t1 - t0));
  const lbl = (v: number) => fmtNum(v, Math.abs(v) < 2 ? 4 : 2);
  return (
    <div className="mt-4 rounded-2xl bg-soft/60 p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Preço ao longo do dia">
        <defs>
          <linearGradient id={`ig-${d.d}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={col} stopOpacity="0.25" />
            <stop offset="1" stopColor={col} stopOpacity="0" />
          </linearGradient>
        </defs>
        {hours.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1="6" y2={H - 18} stroke="var(--line)" strokeDasharray="2 3" />
            <text x={x(t)} y={H - 5} fontSize="9" fill="var(--muted)" textAnchor={t === t0 ? "start" : t === t1 ? "end" : "middle"}>
              {new Date(t).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}
            </text>
          </g>
        ))}
        <path d={`${line}L${x(t1)},${H - 18}L0,${H - 18}Z`} fill={`url(#ig-${d.d})`} />
        <path d={line} fill="none" stroke={col} strokeWidth="1.8" strokeLinejoin="round" />
        {avgIn && <line x1="0" x2={R} y1={y(d.avg)} y2={y(d.avg)} stroke="#c98a12" strokeDasharray="4 3" strokeWidth="1" />}
        <text x={W - 2} y={10} fontSize="9" fill="var(--muted)" textAnchor="end">{lbl(Math.max(...pts.map((p) => p.c)))}</text>
        <text x={W - 2} y={H - 22} fontSize="9" fill="var(--muted)" textAnchor="end">{lbl(Math.min(...pts.map((p) => p.c)))}</text>
        <text x={W - 2} y={avgIn ? Math.min(H - 34, Math.max(22, y(d.avg) + 3)) : d.avg > hi ? 22 : H - 34} fontSize="9" fill="#b5741a" textAnchor="end">
          PM {lbl(d.avg)}{avgIn ? "" : d.avg > hi ? " ↑" : " ↓"}
        </text>
        {ex.map((e, i) => {
          const tx = Math.min(R, Math.max(0, x(Date.parse(e.at))));
          const ty = y(e.price);
          const buy = e.side === "BUY";
          return (
            <path
              key={i}
              d={buy ? `M${tx},${ty - 4}L${tx + 4},${ty + 3}L${tx - 4},${ty + 3}Z` : `M${tx},${ty + 4}L${tx + 4},${ty - 3}L${tx - 4},${ty - 3}Z`}
              fill={buy ? "var(--success)" : "var(--danger)"}
              stroke="var(--card)"
              strokeWidth="1"
            />
          );
        })}
      </svg>
      <p className="sr-only">Preço em {currency}</p>
    </div>
  );
}
