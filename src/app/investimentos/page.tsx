"use client";

import { useMoneyHidden } from "@/lib/privacy";
import { useEffect, useState } from "react";
import { money } from "@/lib/format";
import Link from "next/link";
import { fundStats, invest, type Position, type PprFund, type PprOp, type T212 } from "@/lib/invest";
import { ago, colorFor, cur, curAmt, qty, fmtNum, pct, signed, tone } from "@/lib/investFormat";
import { ConfirmButton } from "@/components/DeleteButton";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
const parseNum = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

export default function Investimentos() {
  return <Inner />;
}

function Inner() {
  useMoneyHidden(); // redesenha ao ligar/desligar o modo privado
  const [t212, setT212] = useState<T212 | null>(null);
  const [t212Err, setT212Err] = useState("");
  const [funds, setFunds] = useState<PprFund[] | null>(null);
  const [pprErr, setPprErr] = useState("");

  useEffect(() => {
    invest.t212().then(setT212, (e) => setT212Err(String(e.message ?? e)));
    invest.ppr().then((r) => setFunds(r.funds), (e) => setPprErr(String(e.message ?? e)));
  }, []);

  const pprValue = funds?.reduce((s, f) => s + (fundStats(f).value ?? fundStats(f).invested), 0) ?? 0;
  const pprGain = funds?.reduce((s, f) => s + (fundStats(f).gain ?? 0), 0) ?? 0;
  // Só ações + PPR: o dinheiro livre na conta T212 (depósitos ainda por investir) não conta como investimento.
  const stocksValue = t212 ? stocksEur(t212) : 0;
  const ready = !!t212 || !!funds;
  const total = pprValue + stocksValue;
  const gain = pprGain + (t212?.account?.ppl ?? 0);
  // variação de hoje: só as ações têm cotação diária (o PPR é atualizado à mão), mas a % é sobre o total do topo
  const dayEur = t212?.dayEur ?? 0;
  const dayPctTotal = t212 && total - dayEur > 0 ? (dayEur / (total - dayEur)) * 100 : null;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-muted">Investimentos</p>
          <Link href="/investimentos/diario/" className="chip hover:text-ink">
            📔 Diário de bordo
          </Link>
        </div>
        <h1 className="tnum text-3xl font-bold tracking-tight">{ready ? money(total) : "…"}</h1>
        {ready && (
          <p className={`tnum mt-0.5 text-sm font-semibold ${tone(gain)}`}>
            {signed(gain)} <span className="font-medium text-muted">em ganhos por realizar</span>
          </p>
        )}
        {t212 && (
          <p className={`tnum mt-0.5 text-sm font-semibold ${tone(dayEur)}`} title="Variação de hoje das ações; o PPR não tem cotação diária">
            {Math.abs(dayEur) < 0.005 ? (
              <span className="font-medium text-muted">Sem variação hoje</span>
            ) : (
              <>
                {signed(dayEur)}
                {dayPctTotal != null && <span className="ml-1.5 opacity-80">({pct(dayPctTotal, 2)})</span>}
                <span className="ml-1.5 font-medium text-muted">hoje</span>
              </>
            )}
          </p>
        )}
        {ready && (
          <p className="tnum mt-0.5 text-xs text-muted">
            Ações {t212 ? money(stocksValue) : "…"} · PPR {funds ? money(pprValue) : "…"}
          </p>
        )}
      </div>

      <T212Section data={t212} error={t212Err} onData={setT212} />
      <PprSection funds={funds} error={pprErr} onChange={setFunds} />
    </div>
  );
}

/* ───────────────────────────── PPR ───────────────────────────── */

function PprSection({
  funds,
  error,
  onChange,
}: {
  funds: PprFund[] | null;
  error: string;
  onChange: (f: PprFund[]) => void;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);

  async function run(op: PprOp, ok: string) {
    try {
      const r = await invest.pprOp(op);
      onChange(r.funds);
      toast(ok);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
      throw e;
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-lg font-bold tracking-tight">PPR</h2>
        {funds && (
          <button className="btn btn-ghost px-3 py-2 text-sm" onClick={() => setAdding(true)}>
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.4} /> Novo PPR
          </button>
        )}
      </div>

      {error ? (
        <ErrorCard message={error} />
      ) : !funds ? (
        <Skeleton className="h-56" />
      ) : funds.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="font-semibold">Ainda sem PPR</p>
          <p className="mb-4 text-sm text-muted">Cria um e regista as entregas e a cotação.</p>
          <button className="btn" onClick={() => setAdding(true)}>
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Novo PPR
          </button>
        </div>
      ) : (
        funds.map((f) => <FundCard key={f.id} fund={f} run={run} />)
      )}

      <NameModal
        open={adding}
        title="Novo PPR"
        onClose={() => setAdding(false)}
        onSave={(name) => run({ type: "addFund", name }, "PPR criado")}
      />
    </section>
  );
}

function FundCard({ fund: f, run }: { fund: PprFund; run: (op: PprOp, ok: string) => Promise<void> }) {
  const s = fundStats(f);
  const [modal, setModal] = useState<"price" | "buy" | "rename" | null>(null);
  const [showBuys, setShowBuys] = useState(false);
  const year = new Date().getFullYear();

  return (
    <div className="card overflow-hidden">
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-muted">{f.name}</p>
            <p className="tnum text-2xl font-bold tracking-tight">
              {s.value != null ? money(s.value) : <span className="text-muted">Sem cotação</span>}
            </p>
            {s.gain != null && (
              <p className={`tnum text-sm font-semibold ${tone(s.gain)}`}>
                {signed(s.gain)}
                {s.pct != null && <span className="ml-1.5 opacity-80">({pct(s.pct)})</span>}
              </p>
            )}
          </div>
          <button className="icon-btn" aria-label="Mudar nome" onClick={() => setModal("rename")}>
            <Icon name="pencil" className="h-4 w-4" />
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Stat label="Entregue" value={money(s.invested)} />
          <Stat label="Unidades" value={qty(s.units)} />
          <Stat
            label="Cotação"
            value={f.price ? fmtNum(f.price.v, 4) : "—"}
            hint={f.price ? dateLabel(f.price.d) : undefined}
          />
          <Stat label={`Entregue em ${year}`} value={money(s.thisYear)} hint={`dedução IRS até ${money(Math.min(s.thisYear * 0.2, 400))}`} />
        </dl>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button className="btn btn-ghost text-sm" onClick={() => setModal("price")}>
            <Icon name="trend" className="h-4 w-4" /> Cotação
          </button>
          <button className="btn text-sm" onClick={() => setModal("buy")}>
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Nova entrega
          </button>
        </div>
      </div>

      <button
        className="flex w-full items-center justify-between border-t border-line px-5 py-3 text-sm font-semibold text-muted transition hover:bg-soft/60"
        onClick={() => setShowBuys((x) => !x)}
      >
        Entregas ({f.buys.length})
        <Icon name="chevronDown" className={`h-4 w-4 transition ${showBuys ? "rotate-180" : ""}`} />
      </button>
      {showBuys && (
        <ul className="divide-y divide-line border-t border-line">
          {[...f.buys].reverse().map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{dateLabel(b.d)}</p>
                <p className="tnum text-xs text-muted">
                  {qty(b.units)} un. a {fmtNum(b.amt / b.units, 4)}
                </p>
              </div>
              <p className="tnum font-bold">{money(b.amt)}</p>
              <ConfirmButton
                className="icon-btn"
                title="Apagar entrega?"
                message={`${money(b.amt)} de ${dateLabel(b.d)}. Também desaparece no Asset Manager.`}
                action={() => run({ type: "removeBuy", fundId: f.id, buyId: b.id }, "Entrega apagada")}
              >
                <Icon name="trash" className="h-4 w-4" />
              </ConfirmButton>
            </li>
          ))}
          {f.buys.length === 0 && <li className="px-5 py-4 text-sm text-muted">Sem entregas.</li>}
          <li className="px-5 py-3">
            <ConfirmButton
              className="text-sm font-semibold text-danger"
              title="Apagar este PPR?"
              message={`"${f.name}" e todas as entregas e cotações são apagados, aqui e no Asset Manager.`}
              action={() => run({ type: "removeFund", fundId: f.id }, "PPR apagado")}
            >
              Apagar PPR
            </ConfirmButton>
          </li>
        </ul>
      )}

      <PriceModal
        open={modal === "price"}
        current={f.price?.v}
        onClose={() => setModal(null)}
        onSave={(d, v) => run({ type: "setPrice", fundId: f.id, d, v }, "Cotação atualizada")}
      />
      <BuyModal
        open={modal === "buy"}
        price={f.price?.v}
        onClose={() => setModal(null)}
        onSave={(d, amt, units) => run({ type: "addBuy", fundId: f.id, d, amt, units }, "Entrega registada")}
      />
      <NameModal
        open={modal === "rename"}
        title="Nome do PPR"
        initial={f.name}
        onClose={() => setModal(null)}
        onSave={(name) => run({ type: "renameFund", fundId: f.id, name }, "Nome alterado")}
      />
    </div>
  );
}

/** Valor das ações em EUR: o da conta T212 (moeda EUR) ou a soma das posições convertidas. Nunca inclui dinheiro livre. */
function stocksEur(d: T212): number {
  const acc = d.account;
  if (acc && (acc.currency ?? "EUR") === "EUR" && acc.value > 0) return acc.value;
  return d.positions.reduce((s, p) => s + (p.valueEur ?? 0), 0);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-soft px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="tnum mt-0.5 font-bold">{value}</dd>
      {hint && <dd className="text-[11px] text-muted">{hint}</dd>}
    </div>
  );
}

/* ───────────────────────────── modais ───────────────────────────── */

function useSubmit(onSave: () => Promise<void>, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  return {
    busy,
    submit: async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        await onSave();
        onClose();
      } catch {
        /* toast já mostrado */
      } finally {
        setBusy(false);
      }
    },
  };
}

function NameModal({
  open,
  title,
  initial = "",
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  initial?: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (open) setName(initial);
  }, [open, initial]);
  const { busy, submit } = useSubmit(() => onSave(name.trim()), onClose);
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label">Nome</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
        </div>
        <button className="btn w-full" disabled={busy || !name.trim()}>
          Guardar
        </button>
      </form>
    </Modal>
  );
}

function PriceModal({
  open,
  current,
  onClose,
  onSave,
}: {
  open: boolean;
  current?: number;
  onClose: () => void;
  onSave: (d: string, v: number) => Promise<void>;
}) {
  const [v, setV] = useState("");
  const [d, setD] = useState(today());
  useEffect(() => {
    if (open) {
      setV("");
      setD(today());
    }
  }, [open]);
  const n = parseNum(v);
  const valid = n > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const { busy, submit } = useSubmit(() => onSave(d, n), onClose);
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Atualizar cotação">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Cotação (€/unidade)</label>
            <input
              className="input tnum"
              inputMode="decimal"
              placeholder={current ? fmtNum(current, 4) : "0,0000"}
              value={v}
              onChange={(e) => setV(e.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label className="label">Data</label>
            <input className="input" type="date" value={d} max={today()} onChange={(e) => setD(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted">Está no extrato ou na app da gestora. Fica também no histórico do Asset Manager.</p>
        <button className="btn w-full" disabled={busy || !valid}>
          Guardar
        </button>
      </form>
    </Modal>
  );
}

function BuyModal({
  open,
  price,
  onClose,
  onSave,
}: {
  open: boolean;
  price?: number;
  onClose: () => void;
  onSave: (d: string, amt: number, units: number) => Promise<void>;
}) {
  const [amt, setAmt] = useState("");
  const [units, setUnits] = useState("");
  const [d, setD] = useState(today());
  useEffect(() => {
    if (open) {
      setAmt("");
      setUnits("");
      setD(today());
    }
  }, [open]);
  const a = parseNum(amt);
  const u = parseNum(units);
  const valid = a > 0 && u > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const { busy, submit } = useSubmit(() => onSave(d, a, u), onClose);
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Nova entrega">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Montante (€)</label>
            <input
              className="input tnum"
              inputMode="decimal"
              placeholder="0,00"
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label className="label">Data</label>
            <input className="input" type="date" value={d} max={today()} onChange={(e) => setD(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label">Unidades subscritas</label>
          <input
            className="input tnum"
            inputMode="decimal"
            placeholder="0,0000"
            value={units}
            onChange={(e) => setUnits(e.target.value)}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted">
            <span>{a > 0 && u > 0 ? `Cotação de compra: ${fmtNum(a / u, 4)} €` : "Vem no comprovativo da subscrição."}</span>
            {price && a > 0 && (
              <button
                type="button"
                className="font-semibold text-accent"
                onClick={() => setUnits(fmtNum(a / price, 4).replace(/\s/g, ""))}
              >
                Estimar pela última cotação
              </button>
            )}
          </div>
        </div>
        <button className="btn w-full" disabled={busy || !valid}>
          Guardar
        </button>
      </form>
    </Modal>
  );
}

/* ───────────────────────────── Trading 212 ───────────────────────────── */

type Sort = "weight" | "ret" | "day";

function T212Section({ data, error, onData }: { data: T212 | null; error: string; onData: (d: T212) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<Sort>("weight");
  const [asc, setAsc] = useState(false);
  const pick = (k: Sort) => {
    if (k === sort) setAsc((x) => !x);
    else {
      setSort(k);
      setAsc(false);
    }
  };

  async function refresh() {
    setBusy(true);
    try {
      const d = await invest.t212(true);
      onData(d);
      if (d.stale) toast("A T212 não respondeu: dados anteriores", "err");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusy(false);
    }
  }

  const acc = data?.account;
  const byWeight = [...(data?.positions ?? [])].sort((a, b) => (b.valueEur ?? 0) - (a.valueEur ?? 0));
  const color = new Map(byWeight.map((p, i) => [p.ticker, colorFor(i)]));
  const metric = (p: Position) =>
    sort === "weight" ? (p.valueEur ?? 0) : sort === "ret" ? (p.costEur ? p.ppl / p.costEur : 0) : (p.dayPct ?? 0);
  const positions = [...byWeight].sort((a, b) => (asc ? metric(a) - metric(b) : metric(b) - metric(a)));
  const accPct = acc && acc.invested > 0 ? (acc.ppl / acc.invested) * 100 : null;
  const dayPct = acc && acc.value > 0 && data ? (data.dayEur / (acc.value - data.dayEur)) * 100 : null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-lg font-bold tracking-tight">Ações · Trading 212</h2>
        {data && (
          <button className="icon-btn" onClick={refresh} disabled={busy} aria-label="Atualizar">
            <Icon name="refresh" className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>

      {error ? (
        <ErrorCard message={error} />
      ) : !data ? (
        <Skeleton className="h-80" />
      ) : (
        <div className="card overflow-hidden">
          {acc && (
            <div className="p-5">
              <p className="text-sm font-semibold text-muted">Valor em ações</p>
              <p className="tnum text-2xl font-bold tracking-tight">{money(stocksEur(data))}</p>
              <p className={`tnum text-sm font-semibold ${tone(acc.ppl)}`}>
                {signed(acc.ppl)}
                {accPct != null && <span className="ml-1.5 opacity-80">({pct(accPct)})</span>}
                <span className="ml-1.5 font-medium text-muted">desde a entrada</span>
              </p>
              {dayPct != null && Math.abs(data.dayEur) > 0.005 && (
                <p className={`tnum text-sm font-semibold ${tone(data.dayEur)}`}>
                  {signed(data.dayEur)}
                  <span className="ml-1.5 opacity-80">({pct(dayPct, 2)})</span>
                  <span className="ml-1.5 font-medium text-muted">hoje</span>
                </p>
              )}
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <Stat label="Investido" value={curAmt(acc.invested, acc.currency)} />
                <Stat
                  label="Dinheiro livre"
                  value={curAmt(acc.free, acc.currency)}
                  hint={acc.free > 0.005 ? "não conta para o total" : undefined}
                />
              </dl>

              {byWeight.length > 1 && (
                <div className="mt-5">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Alocação</p>
                  <div className="flex h-3 overflow-hidden rounded-full bg-soft">
                    {byWeight.map((p) =>
                      p.weight ? (
                        <div
                          key={p.ticker}
                          title={`${p.short} ${fmtNum(p.weight, 1)}%`}
                          style={{ width: `${p.weight}%`, background: color.get(p.ticker) }}
                          className="h-full border-r-2 border-card last:border-r-0"
                        />
                      ) : null,
                    )}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {byWeight.slice(0, 8).map((p) => (
                      <li key={p.ticker} className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: color.get(p.ticker) }} />
                        <span className="font-semibold">{p.short}</span>
                        <span className="tnum text-muted">{p.weight != null ? `${fmtNum(p.weight, 1)}%` : "—"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {positions.length > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
              <p className="text-sm font-semibold">Posições ({positions.length})</p>
              <div className="seg text-xs">
                {(
                  [
                    ["weight", "Peso"],
                    ["ret", "Retorno"],
                    ["day", "Hoje"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={sort === k}
                    onClick={() => pick(k)}
                    className="!px-3 !py-1.5 !text-xs"
                    title={sort === k ? "Inverter ordem" : undefined}
                  >
                    {l}
                    {sort === k && <span aria-hidden>{asc ? "↑" : "↓"}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ul className="divide-y divide-line border-t border-line">
            {positions.map((p) => (
              <PositionRow key={p.ticker} p={p} color={color.get(p.ticker)!} mode={sort} />
            ))}
            {positions.length === 0 && <li className="p-5 text-sm text-muted">Sem posições abertas.</li>}
          </ul>
          <p className="border-t border-line px-5 py-2.5 text-xs text-muted">
            Atualizado {data.at ? ago(data.at) : "—"}
            {data.stale && " · a T212 não respondeu, a mostrar os últimos dados"} · toca numa ação para ver o detalhe
          </p>
        </div>
      )}
    </section>
  );
}

function PositionRow({ p, color, mode }: { p: Position; color: string; mode: Sort }) {
  // Uma só lógica por linha, sempre na mesma base (€, com câmbio), igual ao resumo do topo:
  //  1.ª linha = hoje (cotação · % do dia · € do dia); 2.ª linha = acumulado (valor · € ganho · % sobre o custo).
  const retPct = p.costEur ? (p.ppl / p.costEur) * 100 : null;
  const dayEur = p.valueEur != null && p.dayPct != null ? p.valueEur - p.valueEur / (1 + p.dayPct / 100) : null;
  return (
    <li>
      <Link
        href={`/investimentos/acao/?t=${encodeURIComponent(p.ticker)}`}
        className="flex items-center gap-3.5 px-5 py-3.5 transition hover:bg-soft/60"
      >
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-[11px] font-bold"
          style={{ background: `color-mix(in srgb, ${color} 15%, transparent)`, color }}
        >
          {p.short.slice(0, 4)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{p.name}</p>
          <p className="tnum truncate text-xs text-muted">
            {cur(p.price, p.currency)}
            {mode !== "day" && p.dayPct != null && (
              <span className={`font-semibold ${tone(p.dayPct)}`}>
                {" "}· {pct(p.dayPct, 2)}
                {dayEur != null && ` (${signed(dayEur)})`}
              </span>
            )}
            {mode !== "day" && p.dayPct != null && " hoje"}
          </p>
          <p className="tnum truncate text-xs text-muted">
            {p.valueEur != null ? money(p.valueEur) : curAmt(p.valueNative, p.currency)}
            {mode !== "ret" && (
              <span className={`font-semibold ${tone(p.ppl)}`}>
                {" "}· {signed(p.ppl)}
                {retPct != null && ` (${pct(retPct)})`}
              </span>
            )}
            {mode !== "ret" && " desde a entrada"}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {mode === "weight" && (
            <>
              <p className="tnum font-bold">{p.weight != null ? `${fmtNum(p.weight, 1)}%` : "—"}</p>
              <p className="text-xs text-muted">da carteira</p>
            </>
          )}
          {mode === "ret" && (
            <>
              <p className={`tnum font-bold ${tone(retPct)}`}>{retPct != null ? pct(retPct) : "—"}</p>
              <p className={`tnum text-xs font-semibold ${tone(p.ppl)}`}>{signed(p.ppl)}</p>
            </>
          )}
          {mode === "day" && (
            <>
              <p className={`tnum font-bold ${tone(p.dayPct)}`}>{p.dayPct != null ? pct(p.dayPct, 2) : "—"}</p>
              <p className={`tnum text-xs font-semibold ${tone(dayEur)}`}>{dayEur != null ? signed(dayEur) : "hoje"}</p>
            </>
          )}
        </div>
        <Icon name="chevronRight" className="hidden h-4 w-4 shrink-0 text-muted sm:block" />
      </Link>
    </li>
  );
}
