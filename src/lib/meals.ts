import { supabaseBrowser } from "./supabase/client";
import { addDays, day, diffDays, occurrences, todayIso } from "./agenda";
import type { FamilyEvent, UserId } from "./types";

/* ───────────────────────── tipos ───────────────────────── */

export type Slot = "almoco" | "jantar";
export type MealStatus = "casa" | "sobras" | "fora" | "takeaway";
export type DishKind = "peixe" | "carne" | "vegetariano" | "outro";
export type Effort = "rapido" | "medio" | "demorado";

export interface Dish {
  id: string;
  name: string;
  emoji: string;
  kind: DishKind;
  effort: Effort;
  /** refeições que rende: 2 = sobra para a seguinte */
  serves: number;
  /** precisa de preparação na véspera (descongelar, demolhar, marinar) */
  prepAhead: boolean;
  ingredients: string[];
  notes: string | null;
  favorite: boolean;
}

export interface Meal {
  id: string;
  /** AAAA-MM-DD */
  day: string;
  slot: Slot;
  status: MealStatus;
  dishId: string | null;
  title: string | null;
  cook: UserId | null;
  note: string | null;
}

export type MealInput = Omit<Meal, "id">;

export const SLOTS: Slot[] = ["almoco", "jantar"];
export const SLOT_LABEL: Record<Slot, string> = { almoco: "Almoço", jantar: "Jantar" };
export const KIND: Record<DishKind, { label: string; emoji: string; color: string }> = {
  peixe: { label: "Peixe", emoji: "🐟", color: "#3f9bd8" },
  carne: { label: "Carne", emoji: "🥩", color: "#d0645a" },
  vegetariano: { label: "Vegetariano", emoji: "🥦", color: "#4f9a5b" },
  outro: { label: "Outro", emoji: "🍽️", color: "#8a8f98" },
};
export const EFFORT: Record<Effort, { label: string; hint: string }> = {
  rapido: { label: "Rápido", hint: "até 20 min" },
  medio: { label: "Médio", hint: "30–45 min" },
  demorado: { label: "Demorado", hint: "1 h ou mais" },
};
export const STATUS: Record<MealStatus, { label: string; emoji: string }> = {
  casa: { label: "Em casa", emoji: "🍳" },
  sobras: { label: "Sobras", emoji: "♻️" },
  fora: { label: "Fora", emoji: "🍽️" },
  takeaway: { label: "Takeaway", emoji: "🥡" },
};

/* ───────────────────────── base de dados ───────────────────────── */

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toDish = (r: any): Dish => ({
  id: r.id,
  name: r.name,
  emoji: r.emoji,
  kind: r.kind,
  effort: r.effort,
  serves: r.serves,
  prepAhead: r.prep_ahead,
  ingredients: r.ingredients ?? [],
  notes: r.notes,
  favorite: r.favorite,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toMeal = (r: any): Meal => ({
  id: r.id,
  day: r.day,
  slot: r.slot,
  status: r.status,
  dishId: r.dish_id,
  title: r.title,
  cook: r.cook,
  note: r.note,
});
const mealRow = (m: Partial<MealInput>) => {
  const r: Record<string, unknown> = {};
  if (m.day !== undefined) r.day = m.day;
  if (m.slot !== undefined) r.slot = m.slot;
  if (m.status !== undefined) r.status = m.status;
  if (m.dishId !== undefined) r.dish_id = m.dishId;
  if (m.title !== undefined) r.title = m.title?.trim() || null;
  if (m.cook !== undefined) r.cook = m.cook;
  if (m.note !== undefined) r.note = m.note?.trim() || null;
  return r;
};
const dishRow = (d: Partial<Omit<Dish, "id">>) => {
  const r: Record<string, unknown> = {};
  if (d.name !== undefined) r.name = d.name.trim();
  if (d.emoji !== undefined) r.emoji = d.emoji || "🍽️";
  if (d.kind !== undefined) r.kind = d.kind;
  if (d.effort !== undefined) r.effort = d.effort;
  if (d.serves !== undefined) r.serves = d.serves;
  if (d.prepAhead !== undefined) r.prep_ahead = d.prepAhead;
  if (d.ingredients !== undefined) r.ingredients = d.ingredients.map((x) => x.trim()).filter(Boolean);
  if (d.notes !== undefined) r.notes = d.notes?.trim() || null;
  if (d.favorite !== undefined) r.favorite = d.favorite;
  return r;
};

export const meals = {
  async dishes(): Promise<Dish[]> {
    const rows = check(await supabaseBrowser().from("casa_dishes").select("*").order("name"), "Pratos");
    return (rows as unknown[]).map(toDish);
  },
  /** refeições entre duas datas (inclusive) */
  async range(from: string, to: string): Promise<Meal[]> {
    const rows = check(await supabaseBrowser().from("casa_meals").select("*").gte("day", from).lte("day", to).order("day"), "Refeições");
    return (rows as unknown[]).map(toMeal);
  },
  /** grava a refeição desse dia e refeição (substitui a que lá estiver) */
  async set(m: MealInput) {
    check(await supabaseBrowser().from("casa_meals").upsert(mealRow(m), { onConflict: "day,slot" }), "Guardar refeição");
  },
  async setMany(list: MealInput[]) {
    if (!list.length) return;
    check(await supabaseBrowser().from("casa_meals").upsert(list.map(mealRow), { onConflict: "day,slot" }), "Guardar plano");
  },
  async clear(dayIso: string, slot: Slot) {
    check(await supabaseBrowser().from("casa_meals").delete().eq("day", dayIso).eq("slot", slot), "Limpar");
  },
  async clearMany(ids: string[]) {
    if (!ids.length) return;
    check(await supabaseBrowser().from("casa_meals").delete().in("id", ids), "Limpar");
  },
  async addDish(d: Omit<Dish, "id">): Promise<Dish> {
    const row = check(await supabaseBrowser().from("casa_dishes").insert(dishRow(d)).select().single(), "Novo prato");
    return toDish(row);
  },
  async updateDish(id: string, d: Partial<Omit<Dish, "id">>) {
    check(await supabaseBrowser().from("casa_dishes").update(dishRow(d)).eq("id", id), "Guardar prato");
  },
  /** apaga o prato; as refeições que o usavam ficam com o nome em texto */
  async removeDish(d: Dish) {
    const s = supabaseBrowser();
    check(await s.from("casa_meals").update({ title: d.name }).eq("dish_id", d.id).is("title", null), "Apagar prato");
    check(await s.from("casa_dishes").delete().eq("id", d.id), "Apagar prato");
  },
};

/* ───────────────────────── datas ───────────────────────── */

/** segunda-feira da semana de `iso` */
export const weekStart = (iso: string) => addDays(iso, -((day(iso).getDay() + 6) % 7));
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
export const isWeekend = (iso: string) => [0, 6].includes(day(iso).getDay());
const slotIndex = (d: string, s: Slot) => diffDays("2000-01-03", d) * 2 + (s === "jantar" ? 1 : 0);
/** a refeição a seguir (almoço → jantar do mesmo dia → almoço do dia seguinte) */
export const nextSlot = (d: string, s: Slot): [string, Slot] => (s === "almoco" ? [d, "jantar"] : [addDays(d, 1), "almoco"]);
export const prevSlot = (d: string, s: Slot): [string, Slot] => (s === "jantar" ? [d, "almoco"] : [addDays(d, -1), "jantar"]);
export const key = (d: string, s: Slot) => `${d}:${s}`;

/* ───────────────────────── dias apertados (agenda) ───────────────────────── */

/**
 * Compromissos da agenda que apertam uma refeição: algo com hora entre as 11h30 e as 14h30
 * (almoço) ou entre as 17h e as 21h30 (jantar). Devolve o título do primeiro, para explicar a sugestão.
 */
export function busyMap(events: FamilyEvent[], from: string, to: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const o of occurrences(events, [], from, to)) {
    const t = o.startTime;
    if (!t) continue;
    for (let d = o.start; d <= o.end && d <= to; d = addDays(d, 1)) {
      if (t >= "11:30" && t <= "14:30" && !out.has(key(d, "almoco"))) out.set(key(d, "almoco"), o.title);
      if (t >= "17:00" && t <= "21:30" && !out.has(key(d, "jantar"))) out.set(key(d, "jantar"), o.title);
    }
  }
  return out;
}

/* ───────────────────────── sugestões ───────────────────────── */

export interface Suggestion {
  dish: Dish;
  score: number;
  reasons: string[];
}

/** última vez que cada prato foi cozinhado (só "em casa", antes de `before`) */
export function lastCooked(history: Meal[], before: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of history) if (x.status === "casa" && x.dishId && x.day < before && (m.get(x.dishId) ?? "") < x.day) m.set(x.dishId, x.day);
  return m;
}

export function kindCount(week: Meal[], dishes: Map<string, Dish>) {
  const c: Record<DishKind, number> = { peixe: 0, carne: 0, vegetariano: 0, outro: 0 };
  for (const m of week) if (m.status === "casa" && m.dishId && dishes.get(m.dishId)) c[dishes.get(m.dishId)!.kind]++;
  return c;
}

/** metas da semana: peixe pelo menos 2×, carne no máximo 4×, um prato vegetariano */
export function balanceHints(c: Record<DishKind, number>, planned: number): string[] {
  if (planned < 4) return [];
  const h: string[] = [];
  if (c.peixe < 2) h.push(c.peixe ? "Só 1 refeição de peixe: o habitual recomendado é 2 a 3 por semana." : "Nenhuma refeição de peixe esta semana.");
  if (c.carne > 4) h.push(`${c.carne} refeições de carne: talvez trocar uma por peixe ou leguminosas.`);
  if (!c.vegetariano && planned >= 6) h.push("Nenhum prato vegetariano esta semana.");
  return h;
}

/**
 * Pontua os pratos para uma refeição. Critérios, por esta ordem de peso:
 * não repetir na mesma semana; há quanto tempo não se come; o que falta para equilibrar a semana
 * (peixe/carne/vegetariano); não repetir a proteína da refeição anterior; esforço vs. agenda do dia;
 * favoritos; pratos que precisam de véspera não servem para hoje.
 */
export function suggest(opts: {
  dishes: Dish[];
  day: string;
  slot: Slot;
  /** refeições já planeadas na semana (e à volta), para variedade e equilíbrio */
  plan: Meal[];
  history: Meal[];
  busy?: string;
  today?: string;
  /** 0 = determinístico; > 0 acrescenta variação (planear outra vez dá outro plano) */
  jitter?: number;
}): Suggestion[] {
  const { dishes, day: d, slot, plan, history, busy } = opts;
  const today = opts.today ?? todayIso();
  const byId = new Map(dishes.map((x) => [x.id, x]));
  const ws = weekStart(d);
  const week = plan.filter((m) => m.day >= ws && m.day <= addDays(ws, 6));
  const usedThisWeek = new Set(week.filter((m) => m.dishId && !(m.day === d && m.slot === slot)).map((m) => m.dishId));
  const kinds = kindCount(week.filter((m) => !(m.day === d && m.slot === slot)), byId);
  const [pd, ps] = prevSlot(d, slot);
  const prev = plan.find((m) => m.day === pd && m.slot === ps);
  const prevKind = prev?.dishId ? byId.get(prev.dishId)?.kind : undefined;
  const last = lastCooked([...history, ...plan], d);
  const weekend = isWeekend(d);

  return dishes
    .map((dish) => {
      const reasons: string[] = [];
      let s = 0;
      if (usedThisWeek.has(dish.id)) s -= 60;
      const lastDay = last.get(dish.id);
      const ago = lastDay ? diffDays(lastDay, d) : null;
      if (ago == null) {
        s += 14;
      } else {
        s += Math.min(ago, 30) * 0.8;
        if (ago >= 21) reasons.push(`não comem há ${ago >= 60 ? "mais de 2 meses" : `${Math.round(ago / 7)} semanas`}`);
        if (ago <= 6) s -= 20;
      }
      if (dish.kind === "peixe" && kinds.peixe < 2) {
        s += 10;
        reasons.push("falta peixe esta semana");
      }
      if (dish.kind === "vegetariano" && !kinds.vegetariano) {
        s += 5;
        reasons.push("ainda nada vegetariano");
      }
      if (dish.kind === "carne" && kinds.carne >= 4) s -= 10;
      if (prevKind && dish.kind === prevKind && dish.kind !== "outro") s -= 6;
      if (busy) {
        if (dish.effort === "rapido") {
          s += 10;
          reasons.push(`rápido: ${busy}`);
        } else if (dish.effort === "demorado") s -= 14;
      } else if (weekend && dish.effort === "demorado") {
        s += 4;
        reasons.push("fim de semana, dá tempo");
      } else if (!weekend && slot === "jantar" && dish.effort === "demorado") s -= 6;
      if (dish.favorite) {
        s += 6;
        reasons.push("favorito");
      }
      if (dish.prepAhead && d <= today) s -= 40; // já não dá para preparar na véspera
      if (opts.jitter) s += Math.random() * opts.jitter;
      return { dish, score: s, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

/* ───────────────────────── planear por mim ───────────────────────── */

export type LunchMode = "todos" | "fimdesemana" | "nenhum";

/**
 * Preenche as refeições vazias da semana (a partir de hoje), refeição a refeição, com a melhor sugestão.
 * Um prato que rende 2 deixa sobras na refeição seguinte, se essa estiver vazia e for para planear.
 */
export function autoPlan(opts: {
  dishes: Dish[];
  days: string[];
  existing: Meal[];
  history: Meal[];
  busy: Map<string, string>;
  lunches: LunchMode;
  dinners: boolean;
  today?: string;
}): MealInput[] {
  const today = opts.today ?? todayIso();
  const wanted = (d: string, s: Slot) =>
    d >= today && (s === "jantar" ? opts.dinners : opts.lunches === "todos" || (opts.lunches === "fimdesemana" && isWeekend(d)));
  const plan: Meal[] = [...opts.existing];
  const has = (d: string, s: Slot) => plan.some((m) => m.day === d && m.slot === s);
  const out: MealInput[] = [];
  const slots = opts.days.flatMap((d) => SLOTS.map((s) => [d, s] as [string, Slot])).sort((a, b) => slotIndex(...a) - slotIndex(...b));
  for (const [d, s] of slots) {
    if (!wanted(d, s) || has(d, s)) continue;
    const best = suggest({ dishes: opts.dishes, day: d, slot: s, plan, history: opts.history, busy: opts.busy.get(key(d, s)), today, jitter: 6 })[0];
    if (!best || best.score < -30) continue;
    const m: MealInput = { day: d, slot: s, status: "casa", dishId: best.dish.id, title: null, cook: null, note: null };
    out.push(m);
    plan.push({ ...m, id: `novo:${key(d, s)}` });
    if (best.dish.serves >= 2) {
      const [nd, ns] = nextSlot(d, s);
      if (opts.days.includes(nd) && wanted(nd, ns) && !has(nd, ns)) {
        const l: MealInput = { day: nd, slot: ns, status: "sobras", dishId: best.dish.id, title: null, cook: null, note: null };
        out.push(l);
        plan.push({ ...l, id: `novo:${key(nd, ns)}` });
      }
    }
  }
  return out;
}

/* ───────────────────────── lista de compras ───────────────────────── */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

/**
 * Ingredientes dos pratos cozinhados em casa entre `from` e `to`, sem repetidos.
 * Cada um diz para que pratos é. As sobras não contam (o prato já foi comprado).
 */
export function shoppingList(plan: Meal[], dishes: Dish[], from: string, to: string): { text: string; for: string[] }[] {
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const map = new Map<string, { text: string; for: string[] }>();
  for (const m of plan) {
    if (m.status !== "casa" || !m.dishId || m.day < from || m.day > to) continue;
    const dish = byId.get(m.dishId);
    if (!dish) continue;
    for (const ing of dish.ingredients) {
      const k = norm(ing);
      if (!k) continue;
      const cur = map.get(k) ?? { text: ing.trim(), for: [] };
      if (!cur.for.includes(dish.name)) cur.for.push(dish.name);
      map.set(k, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.text.localeCompare(b.text, "pt"));
}

/** o que normalmente já há em casa: entra na lista desmarcado */
const PANTRY = /^(sal|pimenta|azeite|oleo|vinagre|alho(?! frances)|acucar|farinha|oregaos|louro|caldo|ervas|especiarias|caril|colorau|piment[aã]o doce|manteiga)\b/;
export const isPantry = (s: string) => PANTRY.test(norm(s));

export const sameItem = (a: string, b: string) => norm(a) === norm(b);

/** o nome a mostrar numa refeição */
export function mealLabel(m: Meal | undefined, byId: Map<string, Dish>): { emoji: string; text: string } | null {
  if (!m) return null;
  const dish = m.dishId ? byId.get(m.dishId) : undefined;
  if (m.status === "fora") return { emoji: STATUS.fora.emoji, text: m.title || "Fora" };
  if (m.status === "takeaway") return { emoji: STATUS.takeaway.emoji, text: m.title || "Takeaway" };
  if (m.status === "sobras") return { emoji: STATUS.sobras.emoji, text: `Sobras${dish || m.title ? `: ${dish?.name ?? m.title}` : ""}` };
  return { emoji: dish?.emoji ?? "🍽️", text: dish?.name ?? m.title ?? "Refeição" };
}
