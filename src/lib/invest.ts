import { supabaseBrowser } from "./supabase/client";

/** Quem vê o tab "Investimentos". A proteção real está na edge function `casa-invest` (mesma lista). */
export const INVEST_EMAILS = ["joao4duarte@hotmail.com"];
export const canInvest = (email?: string | null) => !!email && INVEST_EMAILS.includes(email.toLowerCase());

export interface Position {
  ticker: string;
  name: string;
  short: string;
  type: string | null;
  currency: string | null;
  quantity: number;
  avgPrice: number;
  price: number;
  ppl: number; // lucro/prejuízo na moeda da conta
  fxPpl: number;
  since: string | null;
}

export interface T212 {
  positions: Position[];
  account: { currency: string | null; total: number; invested: number; ppl: number; free: number; value: number } | null;
  at: number;
  stale: boolean;
  staleReason: string | null;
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
