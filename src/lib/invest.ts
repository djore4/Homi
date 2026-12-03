import { supabaseBrowser } from "./supabase/client";

/** O tab "Investimentos" é visível a todos os membros do Homi (casa_members).
 *  A verificação real está na edge function `casa-invest`. */

export interface Position {
  ticker: string;
  code: string;
  name: string;
  short: string;
  isin: string | null;
  type: string | null;
  currency: string | null;
  quantity: number;
  avgPrice: number; // preço médio de entrada (moeda do instrumento)
  price: number;
  ppl: number; // lucro/prejuízo em EUR (inclui câmbio)
  fxPpl: number; // parte do P/L que vem do câmbio
  since: string | null; // primeira compra da posição atual
  valueNative: number;
  valueEur: number | null;
  costEur: number | null;
  weight: number | null; // % da carteira
  dayPct: number | null;
  prevClose: number | null;
  dividends: number; // EUR recebidos
}

export interface T212 {
  positions: Position[];
  account: { currency: string | null; total: number; invested: number; ppl: number; free: number; value: number } | null;
  dayEur: number;
  divTotal: number;
  at: number;
  stale: boolean;
  staleReason: string | null;
}

export type Range = "1w" | "1m" | "3m" | "6m" | "1y" | "5y";

export interface Order {
  at: string | null;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  eur: number | null;
}

export interface PositionDetail {
  symbol: string | null;
  exchange: string | null;
  currency: string | null;
  points: { t: number; c: number }[];
  chartError: string | null;
  high52: number | null;
  low52: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  orders: Order[];
  ordersError: string | null;
  dividends: { at: number; amt: number }[];
}

export interface JournalData {
  symbol: string;
  currency: string | null;
  fx: number | null; // unidades da moeda por 1 EUR
  gmtoffset: number;
  price: number | null;
  daily: { d: string; c: number }[];
  intraday: { t: number; c: number }[];
  bench: { name: string; daily: { d: string; c: number }[] } | null;
  orders: Order[];
  ordersError: string | null;
  dividends: { at: number; amt: number }[];
}

export interface PprBuy {
  id: string;
  d: string; // yyyy-mm-dd
  amt: number; // € entregues
  units: number;
}

export interface PprFund {
  id: string;
  name: string;
  buys: PprBuy[];
  price?: { d: string; v: number } | null;
  pxh?: { d: string; v: number }[];
}

export type PprOp =
  | { type: "addFund"; name: string }
  | { type: "renameFund"; fundId: string; name: string }
  | { type: "removeFund"; fundId: string }
  | { type: "setPrice"; fundId: string; d: string; v: number }
  | { type: "addBuy"; fundId: string; d: string; amt: number; units: number }
  | { type: "removeBuy"; fundId: string; buyId: string };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseBrowser().functions.invoke("casa-invest", { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : null;
      if (j?.error) msg = j.error;
    } catch {
      /* corpo não-JSON */
    }
    throw new Error(msg);
  }
  return data as T;
}

export const invest = {
  t212: (force = false) => call<T212>({ action: "t212", force }),
  position: (ticker: string, range: Range) => call<PositionDetail>({ action: "position", ticker, range }),
  journal: (ticker: string, since: string | null) => call<JournalData>({ action: "journal", ticker, since: since?.slice(0, 10) ?? "" }),
  ppr: () => call<{ funds: PprFund[]; rev: number }>({ action: "ppr-get" }),
  pprOp: (op: PprOp) => call<{ funds: PprFund[]; rev: number }>({ action: "ppr-op", op }),
};

/** Valor, investido e ganho de um PPR (unidades × cotação). */
export function fundStats(f: PprFund) {
  const units = f.buys.reduce((s, b) => s + b.units, 0);
  const invested = f.buys.reduce((s, b) => s + b.amt, 0);
  const value = f.price ? units * f.price.v : null;
  const gain = value != null ? value - invested : null;
  const pct = gain != null && invested > 0 ? (gain / invested) * 100 : null;
  const year = String(new Date().getFullYear());
  const thisYear = f.buys.filter((b) => b.d.startsWith(year)).reduce((s, b) => s + b.amt, 0);
  return { units, invested, value, gain, pct, thisYear };
}
