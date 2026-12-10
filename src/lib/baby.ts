import { supabaseBrowser } from "./supabase/client";
import type { KidSlot, UserId } from "./types";

/** Registo do bebé (tabela casa_baby_log). Cada tipo guarda os seus campos em `data`. */
export type BabyKind = "feed" | "bottle" | "pump" | "diaper" | "sleep" | "growth" | "temp" | "med" | "bath" | "colic" | "note";
export type Side = "L" | "R";

export interface FeedData {
  /** segundos em cada mama */
  left_s?: number;
  right_s?: number;
  /** mama em curso e desde quando (só com o cronómetro a correr) */
  cur?: Side | null;
  cur_since?: string | null;
  /** dor da mãe, 0–10 */
  pain?: number | null;
  pain_where?: "L" | "R" | "both" | null;
  latch?: "bom" | "dificil" | null;
  /** sinais na mama: fissura, ingurgitamento, vermelhidão, … */
  breast?: string[];
}
export interface BottleData { ml?: number; milk?: "materno" | "formula" }
export interface PumpData { ml_l?: number; ml_r?: number }
export interface DiaperData { pee?: boolean; poo?: boolean; color?: string | null; texture?: string | null; amount?: "pouco" | "normal" | "muito" | null }
export interface GrowthData { weight_g?: number | null; length_cm?: number | null; head_cm?: number | null }
export interface TempData { c?: number }
export interface MedData { name?: string; dose?: string }
export interface BathData {
  type?: "imersao" | "esponja" | null;
  /** lavou a cabeça */
  hair?: boolean;
  /** temperatura da água, °C */
  water_c?: number | null;
}
export interface ColicData {
  intensity?: "leve" | "moderada" | "forte" | null;
  /** o que ajudou a acalmar (chaves de COLIC_HELPS) */
  helped?: string[];
}

export interface BabyLog {
  id: string;
  kid: KidSlot;
  kind: BabyKind;
  at: string;
  endAt: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  note: string | null;
  author: UserId | null;
}

export interface Kid {
  slot: KidSlot;
  name: string;
  color: string;
  birthDate: string | null;
}

/** bebé = sem data de nascimento (ainda por definir) ou com menos de 3 anos; os mais velhos não aparecem no separador */
export const BABY_MAX_DAYS = 3 * 365;
export const isBaby = (k: Kid, now = new Date()) =>
  !k.birthDate || (now.getTime() - new Date(k.birthDate + "T00:00:00").getTime()) / 864e5 < BABY_MAX_DAYS;

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toLog = (r: any): BabyLog => ({
  id: r.id,
  kid: r.kid,
  kind: r.kind,
  at: r.at,
  endAt: r.end_at,
  data: r.data ?? {},
  note: r.note,
  author: r.author,
});

export type BabyInput = Pick<BabyLog, "kid" | "kind" | "at" | "endAt" | "data" | "note">;

export const baby = {
  async kids(): Promise<Kid[]> {
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_kids").select("slot,name,color,birth_date").order("slot"), "Filhos");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (rows as any[]).map((r) => ({ slot: r.slot, name: r.name, color: r.color, birthDate: r.birth_date }));
  },
  async setBirth(slot: KidSlot, d: string | null) {
    check(await supabaseBrowser().from("casa_kids").update({ birth_date: d }).eq("slot", slot), "Data de nascimento");
  },
  /** registos desde `sinceIso` (e os que ainda estão a decorrer) */
  async logs(kid: KidSlot, sinceIso: string): Promise<BabyLog[]> {
    const s = supabaseBrowser();
    const rows = check(
      await s
        .from("casa_baby_log")
        .select("*")
        .eq("kid", kid)
        .or(`at.gte.${sinceIso},end_at.is.null`)
        .order("at", { ascending: false })
        .limit(3000),
      "Registos",
    );
    return (rows as unknown[]).map(toLog);
  },
  /** registos entre duas datas (para os resumos da semana e do mês) */
  async range(kid: KidSlot, fromIso: string, toIso: string): Promise<BabyLog[]> {
    const s = supabaseBrowser();
    const rows = check(
      await s
        .from("casa_baby_log")
        .select("*")
        .eq("kid", kid)
        .gte("at", fromIso)
        .lt("at", toIso)
        .order("at", { ascending: true })
        .limit(5000),
      "Registos",
    );
    return (rows as unknown[]).map(toLog);
  },
  /** última medição antes de uma data (para calcular o ganho de peso no período) */
  async growthBefore(kid: KidSlot, beforeIso: string): Promise<BabyLog | null> {
    const s = supabaseBrowser();
    const rows = check(
      await s.from("casa_baby_log").select("*").eq("kid", kid).eq("kind", "growth").lt("at", beforeIso).order("at", { ascending: false }).limit(1),
      "Medidas",
    );
    return (rows as unknown[]).map(toLog)[0] ?? null;
  },
  /** há registos neste intervalo? (para o aviso do resumo no sino) */
  async hasLogs(kid: KidSlot, fromIso: string, toIso: string): Promise<boolean> {
    const s = supabaseBrowser();
    const r = await s.from("casa_baby_log").select("id", { count: "exact", head: true }).eq("kid", kid).gte("at", fromIso).lt("at", toIso);
    if (r.error) throw new Error(r.error.message);
    return (r.count ?? 0) > 0;
  },
  /** medidas de sempre (para o gráfico do peso) */
  async growth(kid: KidSlot): Promise<BabyLog[]> {
    const s = supabaseBrowser();
    const rows = check(
      await s.from("casa_baby_log").select("*").eq("kid", kid).eq("kind", "growth").order("at"),
      "Medidas",
    );
    return (rows as unknown[]).map(toLog);
  },
  async add(e: BabyInput): Promise<BabyLog> {
    const s = supabaseBrowser();
    const row = check(
      await s
        .from("casa_baby_log")
        .insert({ kid: e.kid, kind: e.kind, at: e.at, end_at: e.endAt, data: e.data, note: e.note || null })
        .select()
        .single(),
      "Guardar",
    );
    return toLog(row);
  },
  async update(id: string, e: Partial<BabyInput>) {
    const row: Record<string, unknown> = {};
    if (e.at !== undefined) row.at = e.at;
    if (e.endAt !== undefined) row.end_at = e.endAt;
    if (e.data !== undefined) row.data = e.data;
    if (e.note !== undefined) row.note = e.note || null;
    check(await supabaseBrowser().from("casa_baby_log").update(row).eq("id", id), "Guardar");
  },
  async remove(id: string) {
    check(await supabaseBrowser().from("casa_baby_log").delete().eq("id", id), "Apagar");
  },
};

/* ───────────────────────── cálculos ───────────────────────── */

export const running = (l: BabyLog) => (l.kind === "feed" || l.kind === "sleep" || l.kind === "colic") && !l.endAt;

/** segundos em cada mama, incluindo o troço em curso */
export function feedSecs(l: BabyLog, now = Date.now()): { L: number; R: number } {
  const d = l.data as FeedData;
  let L = d.left_s ?? 0;
  let R = d.right_s ?? 0;
  if (!l.endAt && d.cur && d.cur_since) {
    const extra = Math.max(0, (now - Date.parse(d.cur_since)) / 1000);
    if (d.cur === "L") L += extra;
    else R += extra;
  }
  return { L, R };
}

/** duração em segundos (mamada: soma das mamas; sono: fim − início) */
export function durationS(l: BabyLog, now = Date.now()): number {
  if (l.kind === "feed") {
    const s = feedSecs(l, now);
    const sum = s.L + s.R;
    if (sum > 0) return sum;
  }
  const end = l.endAt ? Date.parse(l.endAt) : now;
  return Math.max(0, (end - Date.parse(l.at)) / 1000);
}

/** a última mama usada numa mamada (para sugerir a próxima) */
export function lastSide(l: BabyLog): Side | null {
  const d = l.data as FeedData;
  if (d.cur) return d.cur;
  const s = feedSecs(l);
  if (!s.L && !s.R) return null;
  if (!s.L) return "R";
  if (!s.R) return "L";
  // as duas: a que ficou por último não se sabe, fica a que teve menos tempo como sugestão contrária
  return s.L >= s.R ? "R" : "L";
}

export const sideName = (s: Side | "both" | null | undefined) => (s === "L" ? "esquerda" : s === "R" ? "direita" : s === "both" ? "as duas" : "");

export function fmtDur(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;
}

export function fmtClock(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function ago(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (m < 1) return "agora mesmo";
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });

/** idade em texto: "3 dias", "2 semanas e 1 dia", "3 meses e 5 dias" */
export function ageLabel(birth: string, now = new Date()): string {
  const b = new Date(birth + "T00:00:00");
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - b.getTime()) / 864e5);
  if (days < 0) return "ainda não nasceu";
  if (days === 0) return "nasceu hoje";
  if (days < 14) return `${days} ${days === 1 ? "dia" : "dias"}`;
  if (days < 61) {
    const w = Math.floor(days / 7);
    const r = days % 7;
    return `${w} semanas${r ? ` e ${r} ${r === 1 ? "dia" : "dias"}` : ""}`;
  }
  let months = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth();
  if (now.getDate() < b.getDate()) months--;
  const anchor = new Date(b.getFullYear(), b.getMonth() + months, b.getDate());
  const r = Math.floor((now.getTime() - anchor.getTime()) / 864e5);
  return `${months} ${months === 1 ? "mês" : "meses"}${r ? ` e ${r} ${r === 1 ? "dia" : "dias"}` : ""}`;
}

export const daysOld = (birth: string | null, now = new Date()) =>
  birth ? Math.floor((now.getTime() - new Date(birth + "T00:00:00").getTime()) / 864e5) : null;

/* ───────────────────────── datas (input datetime-local) ───────────────────────── */
const pad = (n: number) => String(n).padStart(2, "0");
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => new Date(v).toISOString();
export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/* ───────────────────────── fraldas ───────────────────────── */
export const POO_COLORS: { k: string; label: string; hex: string; alert?: string }[] = [
  { k: "meconio", label: "Mecónio", hex: "#2b2a1f" },
  { k: "verde", label: "Verde", hex: "#5f7d2e" },
  { k: "amarelo", label: "Amarelo", hex: "#e2b93b" },
  { k: "mostarda", label: "Mostarda", hex: "#c69214" },
  { k: "castanho", label: "Castanho", hex: "#7a4a1f" },
  { k: "branco", label: "Branco / cinza", hex: "#d9d6cf", alert: "Fezes brancas ou cinzentas: falar com o pediatra." },
  { k: "vermelho", label: "Com sangue", hex: "#b3261e", alert: "Sangue nas fezes: falar com o pediatra." },
  { k: "preto", label: "Preto (depois do mecónio)", hex: "#111111", alert: "Fezes pretas depois dos primeiros dias: falar com o pediatra." },
];
export const POO_TEXTURES = [
  { k: "liquido", label: "Líquido" },
  { k: "mole", label: "Mole / grumos" },
  { k: "pastoso", label: "Pastoso" },
  { k: "duro", label: "Duro" },
];
export const BREAST_SIGNS = [
  { k: "fissura", label: "Fissura / mamilo gretado" },
  { k: "ingurgitamento", label: "Mama ingurgitada" },
  { k: "vermelhidao", label: "Zona vermelha / quente" },
  { k: "nodulo", label: "Nódulo / ducto entupido" },
  { k: "febre", label: "Febre / mal-estar" },
];

export const COLIC_HELPS = [
  { k: "colo", label: "Colo / embalar" },
  { k: "massagem", label: "Massagem na barriga" },
  { k: "bicicleta", label: "Pernas em bicicleta" },
  { k: "tigre", label: "Posição tigre" },
  { k: "arroto", label: "Arrotar" },
  { k: "mama", label: "Mama" },
  { k: "chupeta", label: "Chupeta" },
  { k: "ruido", label: "Ruído branco" },
  { k: "banho", label: "Banho morno" },
  { k: "passeio", label: "Passeio / carrinho" },
  { k: "gotas", label: "Gotas" },
  { k: "nada", label: "Nada ajudou" },
];
export const COLIC_INTENSITY = [
  { k: "leve", label: "Leve" },
  { k: "moderada", label: "Moderada" },
  { k: "forte", label: "Forte" },
] as const;

export const KIND_META: Record<BabyKind, { emoji: string; label: string }> = {
  feed: { emoji: "🤱", label: "Mamada" },
  bottle: { emoji: "🍼", label: "Biberão" },
  pump: { emoji: "🫙", label: "Extração" },
  diaper: { emoji: "🧷", label: "Fralda" },
  sleep: { emoji: "😴", label: "Sono" },
  growth: { emoji: "⚖️", label: "Peso e medidas" },
  temp: { emoji: "🌡️", label: "Temperatura" },
  med: { emoji: "💊", label: "Medicamento" },
  bath: { emoji: "🛁", label: "Banho" },
  colic: { emoji: "😣", label: "Cólica" },
  note: { emoji: "📝", label: "Nota" },
};

/** resumo de uma linha para a cronologia */
export function describe(l: BabyLog, now = Date.now()): string {
  const d = l.data ?? {};
  switch (l.kind) {
    case "feed": {
      const s = feedSecs(l, now);
      const parts: string[] = [];
      if (s.L >= 30) parts.push(`E ${fmtDur(s.L)}`);
      if (s.R >= 30) parts.push(`D ${fmtDur(s.R)}`);
      if (!parts.length) parts.push(fmtDur(durationS(l, now)));
      if (d.pain != null && d.pain > 0) parts.push(`dor ${d.pain}/10${d.pain_where ? ` (${sideName(d.pain_where)})` : ""}`);
      if (d.latch === "dificil") parts.push("pega difícil");
      if (d.breast?.length) parts.push(d.breast.map((b: string) => BREAST_SIGNS.find((x) => x.k === b)?.label.split(" /")[0] ?? b).join(", ").toLowerCase());
      return parts.join(" · ");
    }
    case "bottle":
      return `${d.ml ?? "?"} ml${d.milk ? ` · ${d.milk === "materno" ? "leite materno" : "fórmula"}` : ""}`;
    case "pump": {
      const t = (d.ml_l ?? 0) + (d.ml_r ?? 0);
      return `${t} ml${d.ml_l || d.ml_r ? ` (E ${d.ml_l ?? 0} · D ${d.ml_r ?? 0})` : ""}`;
    }
    case "diaper": {
      const what = d.pee && d.poo ? "Xixi e cocó" : d.poo ? "Cocó" : d.pee ? "Xixi" : "Seca";
      const c = POO_COLORS.find((x) => x.k === d.color)?.label.toLowerCase();
      const t = POO_TEXTURES.find((x) => x.k === d.texture)?.label.toLowerCase();
      return [what, d.poo ? c : null, d.poo ? t : null, d.amount && d.amount !== "normal" ? d.amount : null].filter(Boolean).join(" · ");
    }
    case "sleep":
      return l.endAt ? `${fmtDur(durationS(l, now))} · ${hhmm(l.at)}–${hhmm(l.endAt)}` : `a dormir desde as ${hhmm(l.at)}`;
    case "growth":
      return [
        d.weight_g ? `${(d.weight_g / 1000).toLocaleString("pt-PT", { minimumFractionDigits: 3 })} kg` : null,
        d.length_cm ? `${String(d.length_cm).replace(".", ",")} cm` : null,
        d.head_cm ? `PC ${String(d.head_cm).replace(".", ",")} cm` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    case "temp":
      return `${String(d.c ?? "?").replace(".", ",")} °C${d.c >= 38 ? " · febre" : d.c < 36 ? " · baixa" : ""}`;
    case "med":
      return [d.name, d.dose].filter(Boolean).join(" · ");
    case "bath":
      return [
        d.type === "esponja" ? "Esponja" : d.type === "imersao" ? "Imersão" : null,
        d.hair ? "lavou a cabeça" : null,
        d.water_c ? `água a ${String(d.water_c).replace(".", ",")} °C` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    case "colic": {
      const helped = ((d.helped as string[]) ?? []).map((h) => COLIC_HELPS.find((x) => x.k === h)?.label.split(" /")[0] ?? h);
      return [
        l.endAt ? `${fmtDur(durationS(l, now))} · ${hhmm(l.at)}–${hhmm(l.endAt)}` : `a chorar desde as ${hhmm(l.at)}`,
        d.intensity ?? null,
        helped.length ? `ajudou: ${helped.join(", ").toLowerCase()}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    default:
      return "";
  }
}
