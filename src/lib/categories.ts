"use client";

import { useEffect, useSyncExternalStore } from "react";
import { supabaseBrowser } from "./supabase/client";
import type { Category } from "./types";

/** Categorias de despesa: vivem na tabela casa_categories e qualquer membro pode criar mais. */
export interface CategoryInfo {
  id: Category;
  label: string;
  emoji: string;
  color: string;
  sort: number;
}

export const OTHER: Category = "outros";

/** As de base (iguais às da migração): servem enquanto a lista não chega da base de dados. */
const DEFAULTS: CategoryInfo[] = [
  { id: "casa", label: "Casa", emoji: "🏠", color: "#2f9e8f", sort: 10 },
  { id: "contas", label: "Contas", emoji: "💡", color: "#f5b82e", sort: 20 },
  { id: "supermercado", label: "Supermercado", emoji: "🛒", color: "#4caf50", sort: 30 },
  { id: "restaurantes", label: "Restaurantes", emoji: "🍽️", color: "#e8863a", sort: 40 },
  { id: "transportes", label: "Transportes", emoji: "🚗", color: "#3f7cac", sort: 50 },
  { id: "saude", label: "Saúde", emoji: "💊", color: "#e0567f", sort: 60 },
  { id: "compras", label: "Compras", emoji: "🛍️", color: "#7e57c2", sort: 70 },
  { id: "lazer", label: "Lazer", emoji: "🎉", color: "#ab47bc", sort: 80 },
  { id: OTHER, label: "Outros", emoji: "📦", color: "#9aa5b1", sort: 999 },
];

/** Cores para as categorias novas (a seguinte ainda não usada, por ordem). */
const PALETTE = ["#e8603f", "#1f9a80", "#3f6fd8", "#d6457a", "#c98a12", "#0e8fa3", "#4c9a2a", "#b5482f", "#2b2f77", "#8d6e63", "#00897b", "#039be5"];

/** Emojis sugeridos no seletor (pode colar-se qualquer outro). */
export const EMOJI_CHOICES = [
  "🏠", "💡", "🔥", "💧", "📡", "📱", "🛒", "🍽️", "☕", "🛵", "🚗", "⛽",
  "🚌", "✈️", "💊", "🏋️", "💇", "👕", "🛍️", "💻", "📺", "🎉", "🎬", "🎮",
  "📚", "🎓", "🧸", "🐾", "🎁", "🤝", "🏦", "🧾", "🛡️", "🔧", "🧽", "🌱",
  "🍷", "🎵", "⚽", "🏖️", "💍", "👶", "🚲", "🧳", "💼", "📦",
];

/* ---------- store partilhado (todas as páginas veem a mesma lista) ---------- */
let list: CategoryInfo[] = DEFAULTS;
let byId = new Map(list.map((c) => [c.id, c]));
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();

function set(next: CategoryInfo[]) {
  list = [...next].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, "pt"));
  byId = new Map(list.map((c) => [c.id, c]));
  subs.forEach((f) => f());
}

const fromRow = (r: { id: string; label: string; emoji: string; color: string; sort: number }): CategoryInfo => ({
  id: r.id,
  label: r.label,
  emoji: r.emoji,
  color: r.color,
  sort: r.sort,
});

export async function loadCategories(force = false) {
  if (loading && !force) return loading;
  loading = (async () => {
    const { data, error } = await supabaseBrowser().from("casa_categories").select("id,label,emoji,color,sort");
    if (error) throw new Error(`categorias: ${error.message}`);
    if (data?.length) set(data.map(fromRow));
  })().catch((e) => {
    console.error(e);
    loading = null;
  });
  return loading;
}

let channelOn = false;
function listen() {
  if (channelOn) return;
  channelOn = true;
  supabaseBrowser()
    .channel("casa-categories")
    .on("postgres_changes", { event: "*", schema: "public", table: "casa_categories" }, () => void loadCategories(true))
    .subscribe();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** Lista de categorias, ordenada ("Outros" no fim). Carrega da base de dados na primeira utilização. */
export function useCategories(): CategoryInfo[] {
  useEffect(() => {
    void loadCategories();
    listen();
  }, []);
  return useSyncExternalStore(subscribe, () => list, () => DEFAULTS);
}

/** Dados de uma categoria; chaves desconhecidas (ou apagadas) aparecem como "Outros". */
export function category(id: Category | undefined): CategoryInfo {
  return (id && byId.get(id)) || byId.get(OTHER) || DEFAULTS[DEFAULTS.length - 1];
}

export const isCategory = (id: unknown): id is Category => typeof id === "string" && byId.has(id);

/** Já veio a lista da base de dados (antes disso só se conhecem as de base). */
export const categoriesLoaded = () => list !== DEFAULTS;

/* ---------- escrita ---------- */
export async function addCategory(label: string, emoji: string): Promise<CategoryInfo> {
  const used = new Set(list.map((c) => c.color));
  const color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[list.length % PALETTE.length];
  const sort = Math.max(0, ...list.filter((c) => c.id !== OTHER).map((c) => c.sort)) + 10;
  const { data, error } = await supabaseBrowser()
    .from("casa_categories")
    .insert({ label: label.trim(), emoji: emoji.trim(), color, sort })
    .select("id,label,emoji,color,sort")
    .single();
  if (error) throw new Error(error.code === "23505" ? "Já existe uma categoria com esse nome." : error.message);
  const c = fromRow(data);
  set([...list, c]);
  return c;
}

export async function updateCategory(id: Category, patch: { label?: string; emoji?: string }) {
  const row: Record<string, string> = {};
  if (patch.label !== undefined) row.label = patch.label.trim();
  if (patch.emoji !== undefined) row.emoji = patch.emoji.trim();
  const { error } = await supabaseBrowser().from("casa_categories").update(row).eq("id", id);
  if (error) throw new Error(error.code === "23505" ? "Já existe uma categoria com esse nome." : error.message);
  set(list.map((c) => (c.id === id ? { ...c, ...row } : c)));
}

/** As despesas que lá estavam passam para "Outros" (trigger na base de dados). */
export async function removeCategory(id: Category) {
  if (id === OTHER) throw new Error("A categoria Outros não pode ser apagada.");
  const { error } = await supabaseBrowser().from("casa_categories").delete().eq("id", id);
  if (error) throw new Error(error.message);
  set(list.filter((c) => c.id !== id));
}

/** Primeiro "grafema" do texto (um emoji pode ter vários code points). */
export function firstEmoji(s: string): string {
  const t = s.trim();
  if (!t) return "";
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) for (const g of new Seg(undefined, { granularity: "grapheme" }).segment(t)) return g.segment;
  return Array.from(t)[0];
}
