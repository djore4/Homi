import type { Contract, Expense } from "./types";

/** Datas sempre ao meio-dia local, para não saltar de dia com fusos/horário de verão. */
const d = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00");
export const isoDay = (x: Date) =>
  `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
const addMonths = (x: Date, n: number) => {
  const r = new Date(x);
  r.setMonth(r.getMonth() + n);
  return r;
};
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

export type DeadlineLevel = "late" | "urgent" | "soon" | "upcoming" | "ok";

export interface ContractStatus {
  kind: "none" | "free" | "deadline";
  /** fim da fidelização / próxima renovação (já avançada se renova sozinho) */
  end?: string;
  /** data limite para cancelar/negociar = fim − pré-aviso */
  deadline?: string;
  daysToDeadline?: number;
  daysToEnd?: number;
  level: DeadlineLevel;
}

/**
 * Estado de um contrato hoje.
 * - sem data de fim → "none"
 * - fidelização que já acabou e não renova → "free" (dá para mudar ou negociar sem penalização)
 * - caso contrário → prazo: fim (avançado por períodos de renovação se renova sozinho) menos o pré-aviso
 */
export function contractStatus(c: Contract, today = new Date()): ContractStatus {
  if (!c.endDate) return { kind: "none", level: "ok" };
  const t = d(isoDay(today));
  let end = d(c.endDate);
  if (c.autoRenew) {
    // se o prazo de pré-aviso deste período já passou e o fim também, avança para o período seguinte
    while (end < t) end = addMonths(end, c.renewMonths);
  } else if (end < t) {
    return { kind: "free", end: isoDay(end), daysToEnd: daysBetween(t, end), level: "ok" };
  }
  const deadline = new Date(end);
  deadline.setDate(deadline.getDate() - c.noticeDays);
  const days = daysBetween(t, deadline);
  const level: DeadlineLevel = days < 0 ? "late" : days <= 7 ? "urgent" : days <= 30 ? "soon" : days <= 60 ? "upcoming" : "ok";
  return { kind: "deadline", end: isoDay(end), deadline: isoDay(deadline), daysToDeadline: days, daysToEnd: daysBetween(t, end), level };
}

export interface PriceInfo {
  last: Expense;
  /** variação da última fatura face ao preço contratado (%) */
  vsContract?: number;
  /** variação face à fatura de há ~12 meses (%) */
  vsYearAgo?: number;
  count: number;
}

/** Faturas do mesmo fornecedor (pelo NIF) para comparar com o preço contratado. */
export function priceInfo(c: Contract, expenses: Expense[]): PriceInfo | null {
  if (!c.supplierNif) return null;
  const list = expenses.filter((e) => e.supplierNif === c.supplierNif).sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) return null;
  const last = list[0];
  const limit = isoDay(addMonths(d(last.date), -11));
  const old = list.find((e) => e.date <= limit);
  const pctOf = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : undefined);
  return {
    last,
    vsContract: c.monthlyPrice ? pctOf(last.amount, c.monthlyPrice) : undefined,
    vsYearAgo: old ? pctOf(last.amount, old.amount) : undefined,
    count: list.length,
  };
}

export const RENEW_OPTIONS = [
  { months: 1, label: "Mensal" },
  { months: 12, label: "Anual" },
  { months: 24, label: "A cada 2 anos" },
];

/** "em 12 dias", "amanhã", "hoje", "há 3 dias". */
export function inDays(n: number) {
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  if (n === -1) return "ontem";
  return n > 0 ? `em ${n} dias` : `há ${-n} dias`;
}

export const longDate = (iso: string) =>
  d(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
