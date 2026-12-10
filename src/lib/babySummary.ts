import { COLIC_HELPS, durationS, fmtDur, type BabyLog } from "./baby";

/** Resumo do bebé num dia, numa semana (segunda a domingo) ou num mês. */
export type PeriodKind = "dia" | "semana" | "mes";

export interface Period {
  kind: PeriodKind;
  /** início (incl.) e fim (excl.), à meia-noite local */
  from: Date;
  to: Date;
  /** chave estável: AAAA-MM-DD (o dia ou a segunda-feira) ou AAAA-MM */
  key: string;
  label: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAY = 864e5;

/** o período (dia, semana ou mês) que contém `d` */
export function periodOf(kind: PeriodKind, d = new Date()): Period {
  if (kind === "dia") {
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const label = from.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
    return { kind, from, to, key: ymd(from), label };
  }
  if (kind === "semana") {
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    from.setDate(from.getDate() - ((from.getDay() + 6) % 7)); // segunda-feira
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    const last = new Date(to.getTime() - DAY);
    const f = (x: Date, m: boolean) => x.toLocaleDateString("pt-PT", m ? { day: "numeric", month: "short" } : { day: "numeric" });
    const sameMonth = from.getMonth() === last.getMonth();
    return { kind, from, to, key: ymd(from), label: `${f(from, !sameMonth)} a ${f(last, true)}` };
  }
  const from = new Date(d.getFullYear(), d.getMonth(), 1);
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const label = from.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
  return { kind, from, to, key: `${from.getFullYear()}-${pad(from.getMonth() + 1)}`, label };
}

/** o período a partir da chave do URL (AAAA-MM-DD ou AAAA-MM) */
export function periodFromKey(kind: PeriodKind, key: string | null): Period {
  if (key && /^\d{4}-\d{2}(-\d{2})?$/.test(key)) {
    const [y, m, dd] = key.split("-").map(Number);
    return periodOf(kind, new Date(y, m - 1, dd || 1));
  }
  return periodOf(kind);
}

export const shiftPeriod = (p: Period, n: number): Period =>
  p.kind === "dia"
    ? periodOf("dia", new Date(p.from.getFullYear(), p.from.getMonth(), p.from.getDate() + n))
    : p.kind === "semana"
      ? periodOf("semana", new Date(p.from.getTime() + n * 7 * DAY + DAY / 2))
      : periodOf("mes", new Date(p.from.getFullYear(), p.from.getMonth() + n, 1));

/** o último período já fechado (o que o sino oferece) */
export const lastClosed = (kind: PeriodKind, now = new Date()) => shiftPeriod(periodOf(kind, now), -1);

export interface Summary {
  /** dias contados (num período em curso, só até hoje) */
  days: number;
  feeds: number;
  breast: number;
  breastS: number;
  bottles: number;
  ml: number;
  pumpMl: number;
  wet: number;
  dirty: number;
  sleepS: number;
  longestSleepS: number;
  colics: number;
  colicS: number;
  colicDays: number;
  /** dias com ≥ 3 h de choro (a "regra dos 3") */
  colicDays3h: number;
  colicForte: number;
  helped: { k: string; label: string; n: number }[];
  baths: number;
  hairWash: number;
  painAvg: number | null;
  painMax: number | null;
  signs: string[];
  tempMax: number | null;
  fevers: number;
  meds: { name: string; n: number }[];
  /** ganho entre a pesagem anterior ao período e a última do período; `at` = data da última */
  weight: { from: number; to: number; days: number; at: string } | null;
  /** maior intervalo entre o início de duas alimentações seguidas (mama ou biberão), em segundos */
  maxFeedGapS: number;
  /** primeira e última alimentação do período */
  firstFeedAt: string | null;
  lastFeedAt: string | null;
  notes: { at: string; text: string }[];
}

/** parte de [a, b) que cai dentro de [from, to), em segundos */
const overlapS = (a: number, b: number, from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from)) / 1000;

export function summarize(logs: BabyLog[], p: Period, before: BabyLog | null, now = Date.now(), birth?: string | null): Summary {
  // as médias contam só os dias desde o nascimento (num mês em que nasceu, não divide pelo mês todo)
  const born = birth ? new Date(birth + "T00:00:00").getTime() : -Infinity;
  const from = Math.max(p.from.getTime(), Math.min(born, p.to.getTime() - DAY));
  const to = Math.min(p.to.getTime(), now);
  const days = Math.max(1, Math.ceil((to - from) / DAY));
  const inP = logs.filter((l) => {
    const t = Date.parse(l.at);
    return t >= from && t < p.to.getTime();
  });
  const of = (k: BabyLog["kind"]) => inP.filter((l) => l.kind === k);
  const feeds = of("feed");
  const bottles = of("bottle");
  const diapers = of("diaper");
  const sleeps = of("sleep");
  const colics = of("colic");
  const baths = of("bath");
  const temps = of("temp");
  const pains = feeds.map((l) => l.data?.pain).filter((x): x is number => typeof x === "number");

  // cólicas por dia (para a regra dos 3 e os dias com cólicas)
  const colicByDay = new Map<string, number>();
  for (const l of colics) {
    const k = ymd(new Date(l.at));
    colicByDay.set(k, (colicByDay.get(k) ?? 0) + durationS(l, now));
  }
  const helpedCount = new Map<string, number>();
  for (const l of colics) for (const h of (l.data?.helped as string[]) ?? []) helpedCount.set(h, (helpedCount.get(h) ?? 0) + 1);

  const medCount = new Map<string, number>();
  for (const l of of("med")) {
    const n = String(l.data?.name ?? "").trim() || "Medicamento";
    medCount.set(n, (medCount.get(n) ?? 0) + 1);
  }

  const growth = [...(before ? [before] : []), ...of("growth")].filter((l) => l.data?.weight_g).sort((a, b) => a.at.localeCompare(b.at));
  const g0 = growth[0];
  const g1 = growth.at(-1);
  const weight =
    g0 && g1 && g0 !== g1 ? { from: Number(g0.data.weight_g), to: Number(g1.data.weight_g), days: (Date.parse(g1.at) - Date.parse(g0.at)) / DAY, at: g1.at } : null;

  // intervalos entre alimentações: conta a partir da última do período anterior (os logs trazem-no)
  const feedTimes = logs
    .filter((l) => l.kind === "feed" || l.kind === "bottle")
    .map((l) => Date.parse(l.at))
    .filter((t) => t < p.to.getTime())
    .sort((a, b) => a - b);
  let maxFeedGapS = 0;
  for (let i = 1; i < feedTimes.length; i++) if (feedTimes[i] >= from) maxFeedGapS = Math.max(maxFeedGapS, (feedTimes[i] - feedTimes[i - 1]) / 1000);
  const feedsIn = [...feeds, ...bottles].map((l) => l.at).sort();

  const tempsC = temps.map((l) => Number(l.data?.c)).filter((c) => Number.isFinite(c));

  return {
    days,
    feeds: feeds.length + bottles.length,
    breast: feeds.length,
    breastS: feeds.reduce((s, l) => s + durationS(l, now), 0),
    bottles: bottles.length,
    ml: bottles.reduce((s, l) => s + (Number(l.data?.ml) || 0), 0),
    pumpMl: of("pump").reduce((s, l) => s + (Number(l.data?.ml_l) || 0) + (Number(l.data?.ml_r) || 0), 0),
    wet: diapers.filter((l) => l.data?.pee).length,
    dirty: diapers.filter((l) => l.data?.poo).length,
    sleepS: logs
      .filter((l) => l.kind === "sleep")
      .reduce((s, l) => s + overlapS(Date.parse(l.at), l.endAt ? Date.parse(l.endAt) : now, from, to), 0),
    longestSleepS: Math.max(0, ...sleeps.filter((l) => l.endAt).map((l) => durationS(l, now))),
    colics: colics.length,
    colicS: colics.reduce((s, l) => s + durationS(l, now), 0),
    colicDays: colicByDay.size,
    colicDays3h: [...colicByDay.values()].filter((s) => s >= 3 * 3600).length,
    colicForte: colics.filter((l) => l.data?.intensity === "forte").length,
    helped: [...helpedCount.entries()]
      .filter(([k]) => k !== "nada")
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => ({ k, n, label: COLIC_HELPS.find((x) => x.k === k)?.label ?? k })),
    baths: baths.length,
    hairWash: baths.filter((l) => l.data?.hair).length,
    painAvg: pains.length ? pains.reduce((a, b) => a + b, 0) / pains.length : null,
    painMax: pains.length ? Math.max(...pains) : null,
    signs: [...new Set(feeds.flatMap((l) => (l.data?.breast as string[]) ?? []))],
    tempMax: tempsC.length ? Math.max(...tempsC) : null,
    fevers: tempsC.filter((c) => c >= 38).length,
    meds: [...medCount.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    weight,
    maxFeedGapS,
    firstFeedAt: feedsIn[0] ?? null,
    lastFeedAt: feedsIn.at(-1) ?? null,
    notes: inP
      .filter((l) => l.kind === "note" && l.note)
      .map((l) => ({ at: l.at, text: l.note! })),
  };
}

const f1 = (x: number) => x.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
export const perDay = (x: number, s: Summary) => x / s.days;

/** variação vs. período anterior, em texto curto ("+1,2", "−30 min") ou null se não há base */
export function delta(cur: number, prev: number | null | undefined, fmt: (x: number) => string = f1): string | null {
  if (prev == null || !Number.isFinite(prev) || (prev === 0 && cur === 0)) return null;
  const d = cur - prev;
  if (Math.abs(d) < 1e-9) return "=";
  return `${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}`;
}

const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });

/** o mesmo texto, para um só dia: totais em vez de médias */
function dayText(L: string[], s: Summary, p: Period): string {
  L.push(
    `🤱 Alimentação: ${s.feeds} (${s.breast} ${s.breast === 1 ? "mamada" : "mamadas"}${s.breast ? `, ${fmtDur(s.breastS)} ao todo` : ""}${s.bottles ? `; ${s.bottles} ${s.bottles === 1 ? "biberão" : "biberões"}, ${s.ml} ml` : ""})`,
  );
  if (s.firstFeedAt) L.push(`   primeira às ${hm(s.firstFeedAt)}, última às ${hm(s.lastFeedAt!)}${s.maxFeedGapS ? ` · maior intervalo ${fmtDur(s.maxFeedGapS)}` : ""}`);
  L.push(`🧷 Fraldas: ${s.wet} ${s.wet === 1 ? "molhada" : "molhadas"}, ${s.dirty} ${s.dirty === 1 ? "cocó" : "cocós"}`);
  if (s.sleepS) L.push(`😴 Sono registado: ${fmtDur(s.sleepS)} · período mais longo ${fmtDur(s.longestSleepS)}`);
  if (s.colics)
    L.push(
      `😣 Cólicas: ${s.colics} ${s.colics === 1 ? "episódio" : "episódios"}, ${fmtDur(s.colicS)}${s.helped.length ? ` · ajudou: ${s.helped.slice(0, 3).map((h) => h.label.toLowerCase()).join(", ")}` : ""}`,
    );
  if (s.baths) L.push(`🛁 Banho${s.hairWash ? " (com cabeça)" : ""}`);
  if (s.weight && Date.parse(s.weight.at) >= p.from.getTime()) {
    const g = s.weight.to - s.weight.from;
    L.push(`⚖️ Peso: ${(s.weight.to / 1000).toFixed(3).replace(".", ",")} kg (${g >= 0 ? "+" : "−"}${Math.abs(Math.round(g))} g desde a pesagem anterior)`);
  }
  if (s.tempMax != null) L.push(`🌡️ Temperatura máxima: ${f1(s.tempMax)} °C${s.fevers ? " · febre" : ""}`);
  if (s.meds.length) L.push(`💊 Medicamentos: ${s.meds.map((m) => `${m.name}${m.n > 1 ? ` ×${m.n}` : ""}`).join(", ")}`);
  if (s.painAvg != null) L.push(`Dor a amamentar: média ${f1(s.painAvg)}/10, máx. ${s.painMax}/10`);
  if (s.notes.length) {
    L.push("");
    L.push("📝 Notas:");
    for (const n of s.notes) L.push(`- ${hm(n.at)}: ${n.text}`);
  }
  return L.join("\n");
}

/** texto simples para partilhar (pediatra, a outra pessoa, notas) */
export function summaryText(name: string, p: Period, s: Summary, ageLabel: string | null): string {
  const L: string[] = [];
  L.push(`${name} · resumo ${p.kind === "dia" ? "do dia" : p.kind === "semana" ? "da semana" : "do mês"} (${p.label})${ageLabel ? ` · ${ageLabel}` : ""}`);
  L.push("");
  if (p.kind === "dia") return dayText(L, s, p);
  L.push(
    `🤱 Alimentação: ${f1(perDay(s.feeds, s))} por dia (${s.breast} ${s.breast === 1 ? "mamada" : "mamadas"}${s.breast ? `, ${fmtDur(s.breastS / Math.max(1, s.breast))} em média` : ""}${s.bottles ? `; ${s.bottles} biberões, ${s.ml} ml` : ""})`,
  );
  L.push(`🧷 Fraldas: ${f1(perDay(s.wet, s))} molhadas e ${f1(perDay(s.dirty, s))} cocós por dia`);
  if (s.sleepS) L.push(`😴 Sono registado: ${fmtDur(perDay(s.sleepS, s))} por dia · período mais longo ${fmtDur(s.longestSleepS)}`);
  if (s.colics)
    L.push(
      `😣 Cólicas: ${s.colics} ${s.colics === 1 ? "episódio" : "episódios"}, ${fmtDur(s.colicS)} no total, em ${s.colicDays} de ${s.days} dias${s.colicDays3h ? ` (${s.colicDays3h} ${s.colicDays3h === 1 ? "dia" : "dias"} com 3 h ou mais)` : ""}${s.helped.length ? ` · ajudou: ${s.helped.slice(0, 3).map((h) => h.label.toLowerCase()).join(", ")}` : ""}`,
    );
  if (s.baths) L.push(`🛁 Banhos: ${s.baths}`);
  if (s.weight) {
    const g = s.weight.to - s.weight.from;
    L.push(`⚖️ Peso: ${(s.weight.to / 1000).toFixed(3).replace(".", ",")} kg (${g >= 0 ? "+" : "−"}${Math.abs(Math.round(g))} g em ${Math.round(s.weight.days)} dias, ${Math.round((g / Math.max(1, s.weight.days)) * 7)} g/semana)`);
  }
  if (s.tempMax != null) L.push(`🌡️ Temperatura máxima: ${f1(s.tempMax)} °C${s.fevers ? ` · ${s.fevers} registos com febre` : ""}`);
  if (s.meds.length) L.push(`💊 Medicamentos: ${s.meds.map((m) => `${m.name} ×${m.n}`).join(", ")}`);
  if (s.painAvg != null) L.push(`Dor a amamentar: média ${f1(s.painAvg)}/10, máx. ${s.painMax}/10`);
  if (s.notes.length) {
    L.push("");
    L.push("📝 Notas:");
    for (const n of s.notes) L.push(`- ${new Date(n.at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}: ${n.text}`);
  }
  return L.join("\n");
}
