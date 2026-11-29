"use client";

import { useEffect, useState } from "react";
import { money } from "@/lib/format";
import { canInvest, fundStats, invest, type Position, type PprFund, type PprOp, type T212 } from "@/lib/invest";
import { useHousehold } from "@/components/AppShell";
import { ConfirmButton } from "@/components/DeleteButton";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const today = () => new Date().toISOString().slice(0, 10);
const fmtNum = (n: number, d = 2) => n.toLocaleString("pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d });
const cur = (n: number, c: string | null) => {
  try {
    return new Intl.NumberFormat("pt-PT", { style: "currency", currency: c || "EUR" }).format(n);
  } catch {
    return `${fmtNum(n)} ${c ?? ""}`;
  }
};
const pct = (n: number) => `${n > 0 ? "+" : ""}${fmtNum(n, 1)}%`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
const tone = (n: number | null) => (n == null || n === 0 ? "text-muted" : n > 0 ? "text-success" : "text-danger");
const dateLabel = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
const parseNum = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

export default function Investimentos() {
  const { email } = useHousehold();
  if (!canInvest(email))
    return (
      <div className="card p-10 text-center">
        <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-soft text-2xl">🔒</div>
        <p className="font-semibold">Sem acesso</p>
        <p className="text-sm text-muted">Esta secção ainda não está disponível para esta conta.</p>
      </div>
    );
  return <Inner />;
}

function Inner() {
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
  const t212Total = t212?.account?.total ?? 0;
  const ready = !!t212 || !!funds;
  const total = pprValue + t212Total;
  const gain = pprGain + (t212?.account?.ppl ?? 0);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-muted">Investimentos</p>
        <h1 className="tnum text-3xl font-bold tracking-tight">{ready ? money(total) : "…"}</h1>
        {ready && (
          <p className={`tnum mt-0.5 text-sm font-semibold ${tone(gain)}`}>
            {signed(gain)} <span className="font-medium text-muted">em ganhos por realizar</span>
          </p>
        )}
      </div>

      <PprSection funds={funds} error={pprErr} onChange={setFunds} />
      <T212Section data={t212} error={t212Err} onData={setT212} />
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
          <Stat label="Unidades" value={fmtNum(s.units, 4)} />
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
                  {fmtNum(b.units, 4)} un. a {fmtNum(b.amt / b.units, 4)}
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

function ago(at: number) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return "agora mesmo";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : new Date(at).toLocaleDateString("pt-PT");
}

function T212Section({ data, error, onData }: { data: T212 | null; error: string; onData: (d: T212) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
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
  const positions = [...(data?.positions ?? [])].sort((a, b) => b.quantity * b.price - a.quantity * a.price);
  const accPct = acc && acc.invested > 0 ? (acc.ppl / acc.invested) * 100 : null;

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
        <Skeleton className="h-64" />
      ) : (
        <div className="card overflow-hidden">
          {acc && (
            <div className="p-5">
              <p className="text-sm font-semibold text-muted">Valor da conta</p>
              <p className="tnum text-2xl font-bold tracking-tight">{cur(acc.total, acc.currency)}</p>
              <p className={`tnum text-sm font-semibold ${tone(acc.ppl)}`}>
                {acc.ppl > 0 ? "+" : ""}
                {cur(acc.ppl, acc.currency)}
                {accPct != null && <span className="ml-1.5 opacity-80">({pct(accPct)})</span>}
              </p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                <Stat label="Investido" value={cur(acc.invested, acc.currency)} />
                <Stat label="Em ações" value={cur(acc.value, acc.currency)} />
                <Stat label="Liquidez" value={cur(acc.free, acc.currency)} />
              </dl>
            </div>
          )}
          <ul className="divide-y divide-line border-t border-line">
            {positions.map((p) => (
              <PositionRow key={p.ticker} p={p} />
            ))}
            {positions.length === 0 && <li className="p-5 text-sm text-muted">Sem posições abertas.</li>}
          </ul>
          <p className="border-t border-line px-5 py-2.5 text-xs text-muted">
            Atualizado {data.at ? ago(data.at) : "—"}
            {data.stale && " · a T212 não respondeu, a mostrar os últimos dados"}
          </p>
        </div>
      )}
    </section>
  );
}

function PositionRow({ p }: { p: Position }) {
  const chg = p.avgPrice > 0 ? (p.price / p.avgPrice - 1) * 100 : null;
  return (
    <li className="flex items-center gap-3.5 px-5 py-3.5">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-xs font-bold text-accent">
        {p.short.slice(0, 4)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{p.name}</p>
        <p className="tnum truncate text-xs text-muted">
          {fmtNum(p.quantity, p.quantity % 1 ? 4 : 0)} × {cur(p.price, p.currency)}
          <span className="opacity-50"> · </span>médio {cur(p.avgPrice, p.currency)}
        </p>
      </div>
      <div className="text-right">
        <p className="tnum font-bold">{cur(p.quantity * p.price, p.currency)}</p>
        <p className={`tnum text-xs font-semibold ${tone(p.ppl)}`}>
          {signed(p.ppl)}
          {chg != null && <span className="opacity-80"> · {pct(chg)}</span>}
        </p>
      </div>
    </li>
  );
}
