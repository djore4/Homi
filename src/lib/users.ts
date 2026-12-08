import { db } from "./db";
import type { KidSlot, UserId } from "./types";

export const USER_COLORS: Record<UserId, string> = { a: "#e8603f", b: "#1f9a80" };

/** Cores à escolha: todas legíveis com a inicial a branco e distintas entre si (e do cinza da conta conjunta). */
export const COLOR_CHOICES = [
  "#e8603f", // coral
  "#1f9a80", // menta
  "#3f6fd8", // azul
  "#7a5af8", // violeta
  "#d6457a", // rosa
  "#c98a12", // âmbar
  "#0e8fa3", // azul-petróleo
  "#4c9a2a", // verde
  "#b5482f", // tijolo
  "#2b2f77", // navy
];

export const other = (u: UserId): UserId => (u === "a" ? "b" : "a");

export interface Household {
  me: UserId;
  users: Record<UserId, { name: string; color: string }>;
  /** filhos, para a agenda (pode estar vazio) */
  kids: { slot: KidSlot; name: string; color: string }[];
}

/** Quem está autenticado e os nomes dos dois membros. */
export async function household(): Promise<Household> {
  const [me, profiles, kids] = await Promise.all([db.me(), db.profiles(), db.kids()]);
  const name = (slot: UserId, fallback: string) =>
    profiles.find((p) => p.slot === slot)?.name ?? fallback;
  const color = (slot: UserId) => profiles.find((p) => p.slot === slot)?.color || USER_COLORS[slot];
  return {
    me: me?.slot ?? "a",
    kids,
    users: {
      a: { name: name("a", "Pessoa A"), color: color("a") },
      b: { name: name("b", "Pessoa B"), color: color("b") },
    },
  };
}

/** Conta conjunta: aparece como "pagador" mas não entra na conta corrente. */
export const JOINT = { name: "Conta conjunta", color: "#5b7083", emoji: "🏦" } as const;
