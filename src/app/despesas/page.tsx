"use client";

import { useMoneyHidden } from "@/lib/privacy";
import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/db";
import { CATEGORIES } from "@/lib/categories";
import { currentMonth, dayHeading, money, monthKey } from "@/lib/format";
import type { Expense } from "@/lib/types";
import { JOINT } from "@/lib/users";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icons";
import { MonthSwitcher } from "@/components/MonthSwitcher";
import { ErrorCard, ListSkeleton } from "@/components/Skeleton";

export default function Despesas() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <DespesasInner />
    </Suspense>
  );
}

function DespesasInner() {
  useMoneyHidden(); // redesenha ao ligar/desligar o modo privado
  const sp = useSearchParams();
  const mes = sp.get("mes") ?? "";
  const ver = sp.get("ver");
  const filter: Filter = ver === "partilhadas" || ver === "conjunta" ? ver : "todas";
  const month = /^\d{4}-\d{2}$/.test(mes) ? mes : currentMonth();
  const { users: USERS } = useHousehold();
  const { data, error } = useAsync(() => db.expenses(), []);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-muted">Despesas</p>
        <h1 className="text-3xl font-bold tracking-tight">
          {data ? money(data.filter((e) => monthKey(e.date) === month && matches(e, filter)).reduce((s, e) => s + e.amount, 0)) : "…"}
        </h1>
      </div>
      <div className="flex items-center gap-2">
        <Link href="/despesas/fixas/" className="chip !py-1.5 hover:text-ink">
          <Icon name="repeat" className="h-3.5 w-3.5" /> Fixas
        </Link>
        <MonthSwitcher month={month} base="/despesas/" keep={filter === "todas" ? {} : { ver: filter }} />
      </div>
      <div className="seg w-full" role="group" aria-label="Filtrar despesas">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/despesas/?${new URLSearchParams({ ...(mes ? { mes } : {}), ...(f.key === "todas" ? {} : { ver: f.key }) })}`}
            aria-current={filter === f.key ? "page" : undefined}
            className={`rounded-[0.8rem] px-2 py-2 text-center text-sm font-semibold transition ${
              filter === f.key ? "bg-card text-ink shadow-[var(--shadow)]" : "text-muted"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>
    </div>
  );

  if (error) return <ErrorCard message={error} />;
  if (!data)
    return (
      <div className="space-y-5">
        {header}
        <ListSkeleton />
      </div>
    );

  const rows = data.filter((e) => monthKey(e.date) === month && matches(e, filter));
  const groups = new Map<string, Expense[]>();
  for (const e of rows) groups.set(e.date, [...(groups.get(e.date) ?? []), e]);

  return (
    <div className="space-y-5">
      {header}

      {rows.length === 0 ? (
        <div className="card p-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-soft text-2xl">🧾</div>
          <p className="font-semibold">
            {filter === "conjunta" ? "Sem despesas da conta conjunta" : filter === "partilhadas" ? "Sem despesas partilhadas" : "Sem despesas"} neste mês
          </p>
          <p className="mb-5 text-sm text-muted">Quando registarem alguma, aparece aqui.</p>
          <Link href="/despesas/nova/" className="btn">
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Nova despesa
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {[...groups.entries()].map(([date, list]) => (
            <section key={date}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 className="text-sm font-semibold text-muted first-letter:uppercase">{dayHeading(date)}</h2>
                <span className="tnum text-xs font-semibold text-muted">
                  {money(list.reduce((s, e) => s + e.amount, 0))}
                </span>
              </div>
              <ul className="card divide-y divide-line overflow-hidden">
                {list.map((e) => {
                  const c = CATEGORIES[e.category];
                  const joint = e.paidBy === "joint";
                  return (
                    <li key={e.id}>
                      <Link
                        href={`/despesas/editar/?id=${e.id}`}
                        className="flex items-center gap-3.5 p-4 pr-5 transition hover:bg-soft/60"
                      >
                        <span
                          className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-xl"
                          style={{ background: `color-mix(in srgb, ${c.color} 16%, transparent)` }}
                        >
                          {c.emoji}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{e.description}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
                            {joint ? (
                              <>
                                <span aria-hidden>{JOINT.emoji}</span>
                                {JOINT.name}
                              </>
                            ) : (
                              <>
                                <Avatar name={USERS[e.paidBy as "a" | "b"].name} color={USERS[e.paidBy as "a" | "b"].color} size="xs" />
                                {USERS[e.paidBy as "a" | "b"].name}
                                <span className="opacity-50">·</span>
                                {e.splitPct === 50
                              ? "a meias"
                              : e.splitPct === 100
                                ? "sem divisão"
                                : e.splitPct === 0
                                  ? `tudo por conta de ${USERS[e.paidBy === "a" ? "b" : "a"].name}`
                                  : `${e.splitPct}/${100 - e.splitPct}`}
                              </>
                            )}
                            {e.source === "fixa" && (
                              <>
                                <span className="opacity-50">·</span>
                                <Icon name="repeat" className="h-3.5 w-3.5" aria-label="Despesa fixa" />
                              </>
                            )}
                            {e.file && (
                              <>
                                <span className="opacity-50">·</span>
                                <Icon name="file" className="h-3.5 w-3.5" />
                              </>
                            )}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="tnum font-bold">{money(e.amount)}</p>
                          <p className="text-xs text-muted">{c.label}</p>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

type Filter = "todas" | "partilhadas" | "conjunta";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "partilhadas", label: "Entre nós" },
  { key: "conjunta", label: "Conta conjunta" },
];
const matches = (e: Expense, f: Filter) =>
  f === "todas" || (f === "conjunta" ? e.paidBy === "joint" : e.paidBy !== "joint");
