"use client";

import Link from "next/link";
import { db } from "@/lib/db";
import { CATEGORIES } from "@/lib/categories";
import { money, monthLabel } from "@/lib/format";
import { useMoneyHidden } from "@/lib/privacy";
import { JOINT } from "@/lib/users";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Icon } from "@/components/Icons";
import { ErrorCard, ListSkeleton } from "@/components/Skeleton";

export default function Fixas() {
  useMoneyHidden();
  const { users } = useHousehold();
  const { data, error } = useAsync(() => db.recurring(), []);

  if (error) return <ErrorCard message={error} />;
  const active = data?.filter((r) => r.active) ?? [];
  const total = active.reduce((s, r) => s + r.amount, 0);
  const joint = active.filter((r) => r.paidBy === "joint").reduce((s, r) => s + r.amount, 0);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/despesas/" label="Despesas" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">Despesas fixas · por mês</p>
          <h1 className="tnum text-3xl font-bold tracking-tight">{data ? money(total) : "…"}</h1>
          {joint > 0 && (
            <p className="tnum mt-1 text-sm text-muted">
              {JOINT.emoji} {money(joint)} da conta conjunta · {money(total - joint)} entre nós
            </p>
          )}
        </div>
        <Link href="/despesas/fixas/nova/" className="btn">
          <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Nova
        </Link>
      </div>

      <p className="text-sm text-muted">
        São lançadas automaticamente no dia 1 de cada mês. Servem para valores certos (renda, internet, ginásio); contas que
        variam, como luz e água, é melhor registar com a fatura.
      </p>

      {!data ? (
        <ListSkeleton />
      ) : data.length === 0 ? (
        <div className="card p-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-soft text-2xl">🔁</div>
          <p className="font-semibold">Ainda não há despesas fixas</p>
          <p className="mb-5 text-sm text-muted">Renda, internet, seguros… regista uma vez e ficam lançadas todos os meses.</p>
          <Link href="/despesas/fixas/nova/" className="btn">
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Nova despesa fixa
          </Link>
        </div>
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {data.map((r) => {
            const c = CATEGORIES[r.category] ?? CATEGORIES.outros;
            const who = r.paidBy === "joint" ? null : users[r.paidBy];
            return (
              <li key={r.id}>
                <Link
                  href={`/despesas/fixas/editar/?id=${r.id}`}
                  className={`flex items-center gap-3.5 p-4 pr-5 transition hover:bg-soft/60 ${r.active ? "" : "opacity-55"}`}
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-xl"
                    style={{ background: `color-mix(in srgb, ${c.color} 16%, transparent)` }}
                  >
                    {c.emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{r.description}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
                      {who ? (
                        <>
                          <Avatar name={who.name} color={who.color} size="xs" />
                          {who.name}
                          <span className="opacity-50">·</span>
                          {r.splitPct === 50 ? "a meias" : `${r.splitPct}/${100 - r.splitPct}`}
                        </>
                      ) : (
                        <>
                          <span aria-hidden>{JOINT.emoji}</span> {JOINT.name}
                        </>
                      )}
                      <span className="opacity-50">·</span>
                      {!r.active
                        ? "em pausa"
                        : r.lastMonth
                          ? `última: ${monthLabel(r.lastMonth, false)}`
                          : `começa em ${monthLabel(r.startMonth, false)}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tnum font-bold">{money(r.amount)}</p>
                    <p className="text-xs text-muted">{c.label}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
