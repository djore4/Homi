import { money } from "./format";
import { MASK, moneyHidden } from "./privacy";

export const fmtNum = (n: number, d = 2) =>
  n.toLocaleString("pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d });

/** Valor numa moeda qualquer (GBX = pence). */
export function cur(n: number, c: string | null, d?: number) {
  if (c === "GBX") return `${fmtNum(n, d ?? 2)} p`;
  try {
    return new Intl.NumberFormat("pt-PT", {
      style: "currency",
      currency: c || "EUR",
      ...(d != null ? { minimumFractionDigits: d, maximumFractionDigits: d } : {}),
    }).format(n);
  } catch {
    return `${fmtNum(n, d ?? 2)} ${c ?? ""}`;
  }
}

/** Montante detido numa moeda qualquer (mascarado no modo privado). Para cotações usar `cur`. */
export const curAmt = (n: number, c: string | null, d?: number) =>
  moneyHidden() ? `${MASK}${c === "GBX" ? " p" : ""}` : cur(n, c, d);

/** Quantidade detida (unidades/ações): com a cotação revelaria o valor, por isso também se oculta. */
export const qty = (n: number, d = 4) => (moneyHidden() ? MASK : fmtNum(n, d));

export const pct = (n: number, d = 1) => `${n > 0 ? "+" : ""}${fmtNum(n, d)}%`;
export const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
export const tone = (n: number | null | undefined) =>
  n == null || Math.abs(n) < 1e-9 ? "text-muted" : n > 0 ? "text-success" : "text-danger";

export function ago(at: number) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return "agora mesmo";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : new Date(at).toLocaleDateString("pt-PT");
}

export const shortDate = (d: string | number | Date) =>
  new Date(d).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });

export const daysSince = (d: string | number) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000));

/** Cor estável por ticker para a barra de alocação. */
const PALETTE = ["#2b2f77", "#e8603f", "#1f9a80", "#c9a227", "#7a5af8", "#d6457a", "#2f8fd8", "#8a6a4f", "#5e9e3d", "#9aa3bd"];
export const colorFor = (i: number) => PALETTE[i % PALETTE.length];
