import { contractStatus, isoDay } from "./contracts";
import { isKid, type Contract, EventKind, EventRepeat, EventWho, FamilyEvent } from "./types";

/** Tipos de evento: cada um tem a sua cor no calendário. "prazo" vem dos contratos (só leitura). */
export const KINDS: Record<EventKind, { label: string; emoji: string; color: string }> = {
  ferias: { label: "Férias", emoji: "🏖️", color: "#14b8a6" },
  saude: { label: "Saúde", emoji: "🩺", color: "#ef4444" },
  escola: { label: "Escola", emoji: "🎒", color: "#f59e0b" },
  festa: { label: "Festas", emoji: "🎉", color: "#ec4899" },
  trabalho: { label: "Trabalho", emoji: "💼", color: "#6366f1" },
  casa: { label: "Casa", emoji: "🏠", color: "#22c55e" },
  outro: { label: "Outro", emoji: "📅", color: "#64748b" },
};
export const KIND_ORDER = Object.keys(KINDS) as EventKind[];
/** Um aniversário guarda-se como festa que se repete todos os anos, num só dia. */
export const isBirthday = (e: Pick<FamilyEvent, "kind" | "repeat">) => e.kind === "festa" && e.repeat === "yearly";
export const BIRTHDAY = { label: "Aniversários", emoji: "🎂", color: "#ec4899" };
export const birthdayTitle = (t: string) => (/anivers/i.test(t) ? t : `Aniversário: ${t}`);

export const DEADLINE = { label: "Prazos de contratos", emoji: "📄", color: "#8b5cf6" };

export const REPEATS: { key: EventRepeat; label: string }[] = [
  { key: "none", label: "Não" },
  { key: "weekly", label: "Semanal" },
  { key: "monthly", label: "Mensal" },
  { key: "yearly", label: "Anual" },
];

/** Um evento num dia concreto (as repetições e os prazos dos contratos viram ocorrências). */
export interface Occurrence {
  key: string;
  title: string;
  emoji: string;
  color: string;
  start: string;
  end: string;
  startTime?: string;
  endTime?: string;
  who?: EventWho;
  location?: string;
  /** aniversários: idade que faz (se a data guardada for a de nascimento) */
  age?: number;
  event?: FamilyEvent;
  /** prazos de contratos: abre o contrato */
  href?: string;
}

/* ---------- datas (sempre ao meio-dia local) ---------- */
export const day = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00");
export const todayIso = () => isoDay(new Date());
export const addDays = (iso: string, n: number) => {
  const x = day(iso);
  x.setDate(x.getDate() + n);
  return isoDay(x);
};
export const diffDays = (a: string, b: string) => Math.round((day(b).getTime() - day(a).getTime()) / 86_400_000);
/** soma meses sem saltar para o mês seguinte (31 jan + 1 mês = 28/29 fev) */
function addMonthsClamped(iso: string, n: number, dom: number) {
  const x = day(iso);
  const y = new Date(x.getFullYear(), x.getMonth() + n, 1, 12);
  const last = new Date(y.getFullYear(), y.getMonth() + 1, 0).getDate();
  y.setDate(Math.min(dom, last));
  return isoDay(y);
}

/** Ocorrências de um evento que tocam em [from, to]. */
function expand(e: FamilyEvent, from: string, to: string): Occurrence[] {
  const span = diffDays(e.start, e.end);
  const k = KINDS[e.kind] ?? KINDS.outro;
  const bday = isBirthday(e);
  const occ = (start: string): Occurrence => ({
    key: `${e.id}:${start}`,
    title: bday ? birthdayTitle(e.title) : e.title,
    emoji: bday ? BIRTHDAY.emoji : k.emoji,
    age: bday && start > e.start ? Number(start.slice(0, 4)) - Number(e.start.slice(0, 4)) : undefined,
    color: k.color,
    start,
    end: addDays(start, span),
    startTime: e.startTime,
    endTime: e.endTime,
    who: e.who,
    location: e.location,
    event: e,
  });
  if (e.repeat === "none") return e.end >= from && e.start <= to ? [occ(e.start)] : [];

  const out: Occurrence[] = [];
  const dom = day(e.start).getDate();
  let i = 0;
  let s = e.start;
  // salta para perto de `from` nas repetições semanais antigas
  if (e.repeat === "weekly" && s < from) {
    i = Math.max(0, Math.floor((diffDays(s, from) - span) / 7));
    s = addDays(e.start, 7 * i);
  }
  while (s <= to && i < 2000) {
    if (addDays(s, span) >= from) out.push(occ(s));
    i++;
    s = e.repeat === "weekly" ? addDays(e.start, 7 * i) : addMonthsClamped(e.start, e.repeat === "monthly" ? i : 12 * i, dom);
  }
  return out;
}

/** Prazos dos contratos ativos (data limite para cancelar/negociar) como ocorrências. */
function contractOccurrences(contracts: Contract[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (const c of contracts) {
    if (!c.active) continue;
    const st = contractStatus(c);
    if (st.kind !== "deadline" || !st.deadline) continue;
    if (st.deadline >= from && st.deadline <= to)
      out.push({
        key: `ct:${c.id}:${st.deadline}`,
        title: `Último dia para cancelar ${c.provider}`,
        emoji: DEADLINE.emoji,
        color: DEADLINE.color,
        start: st.deadline,
        end: st.deadline,
        href: `/contratos/editar/?id=${c.id}`,
      });
  }
  return out;
}

export function occurrences(events: FamilyEvent[], contracts: Contract[], from: string, to: string, who?: EventWho | "all") {
  const list = events
    .filter((e) => !who || who === "all" || e.who === who || e.who === "todos" || (isKid(who) && e.who === "filhos"))
    .flatMap((e) => expand(e, from, to));
  return [...list, ...(who && who !== "all" ? [] : contractOccurrences(contracts, from, to))].sort(sortOcc);
}

/** Vários dias primeiro (as barras das férias ficam alinhadas), depois por hora. */
export function sortOcc(a: Occurrence, b: Occurrence) {
  const la = diffDays(a.start, a.end);
  const lb = diffDays(b.start, b.end);
  if ((la > 0) !== (lb > 0)) return la > 0 ? -1 : 1;
  if (a.start !== b.start) return a.start.localeCompare(b.start);
  return (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.key.localeCompare(b.key);
}

export const onDay = (list: Occurrence[], iso: string) => list.filter((o) => o.start <= iso && o.end >= iso);

/* ---------- feriados nacionais ---------- */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return isoDay(new Date(y, month - 1, ((h + l - 7 * m + 114) % 31) + 1, 12));
}
const holidayCache = new Map<number, Map<string, string>>();
export function holidays(y: number): Map<string, string> {
  const hit = holidayCache.get(y);
  if (hit) return hit;
  const e = easter(y);
  const p = (m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const m = new Map<string, string>([
    [p(1, 1), "Ano Novo"],
    [addDays(e, -47), "Carnaval"],
    [addDays(e, -2), "Sexta-feira Santa"],
    [e, "Páscoa"],
    [p(4, 25), "25 de Abril"],
    [p(5, 1), "Dia do Trabalhador"],
    [addDays(e, 60), "Corpo de Deus"],
    [p(6, 10), "Dia de Portugal"],
    [p(8, 15), "Assunção"],
    [p(10, 5), "Implantação da República"],
    [p(11, 1), "Todos os Santos"],
    [p(12, 1), "Restauração da Independência"],
    [p(12, 8), "Imaculada Conceição"],
    [p(12, 25), "Natal"],
  ]);
  holidayCache.set(y, m);
  return m;
}
export const holiday = (iso: string) => holidays(Number(iso.slice(0, 4))).get(iso);

/* ---------- textos ---------- */
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => day(iso).toLocaleDateString("pt-PT", o);
export const weekdayShort = (iso: string) => fmt(iso, { weekday: "short" }).replace(".", "");
export const dayMonth = (iso: string) => fmt(iso, { day: "numeric", month: "short" }).replace(".", "");
export const longDay = (iso: string) => fmt(iso, { weekday: "long", day: "numeric", month: "long" });
export const monthTitle = (ym: string) => fmt(`${ym}-01`, { month: "long", year: "numeric" });

/** "10:00–11:30", "dia inteiro", "12 ago – 20 ago" */
export function whenLabel(o: Occurrence) {
  if (o.event && isBirthday(o.event)) return o.age ? `faz ${o.age} ${o.age === 1 ? "ano" : "anos"}` : "Aniversário";
  const multi = o.end > o.start;
  const time = o.startTime ? `${o.startTime}${o.endTime ? `–${o.endTime}` : ""}` : "";
  if (multi) return `${dayMonth(o.start)} – ${dayMonth(o.end)}${time ? ` · ${time}` : ""}`;
  return time || "Dia inteiro";
}

/** "hoje", "amanhã", "em 12 dias", "a decorrer" */
export function countdown(o: Occurrence, today = todayIso()) {
  if (o.start <= today && o.end >= today) return o.end > o.start ? `a decorrer · faltam ${diffDays(today, o.end) + 1} d` : "hoje";
  const n = diffDays(today, o.start);
  if (n === 1) return "amanhã";
  if (n < 7) return `em ${n} dias`;
  if (n < 14) return "daqui a 1 semana";
  if (n < 60) return `daqui a ${Math.round(n / 7)} semanas`;
  return `daqui a ${Math.round(n / 30)} meses`;
}

/** Grupo da lista "Próximos": Hoje, Amanhã, Esta semana, Próxima semana, depois por mês. */
export function bucket(iso: string, today = todayIso()) {
  const n = diffDays(today, iso);
  if (n <= 0) return "Hoje";
  if (n === 1) return "Amanhã";
  const dow = (day(today).getDay() + 6) % 7; // segunda = 0
  if (n < 7 - dow) return "Esta semana";
  if (n < 14 - dow) return "Próxima semana";
  const t = fmt(iso, { month: "long" });
  return iso.slice(0, 4) === today.slice(0, 4) ? t[0].toUpperCase() + t.slice(1) : `${t[0].toUpperCase() + t.slice(1)} ${iso.slice(0, 4)}`;
}
