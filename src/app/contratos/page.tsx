"use client";

import Link from "next/link";
import { db } from "@/lib/db";
import { category, useCategories } from "@/lib/categories";
import { contractStatus, inDays, longDate, priceInfo, type ContractStatus } from "@/lib/contracts";
import { money, monthLabel } from "@/lib/format";
import { useMoneyHidden } from "@/lib/privacy";
import type { Contract, Expense, Payer, RecurringExpense } from "@/lib/types";
import { JOINT } from "@/lib/users";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icons";
import { ErrorCard, ListSkeleton } from "@/components/Skeleton";
import { ExpensesTabs } from "@/components/ExpensesTabs";

export default function Contratos() {
  useCategories();
  useMoneyHidden();
  const { data, error } = useAsync(async () => {
    const [contracts, recurring, expenses] = await Promise.all([db.contracts(), db.recurring(), db.expenses()]);
    return { contracts, recurring, expenses };
  }, []);

  if (error) return <ErrorCard message={error} />;

  const contracts = data?.contracts ?? [];
  const recurring = data?.recurring ?? [];
  const activeContracts = contracts.filter((c) => c.active);
  const linked = new Set(activeContracts.map((c) => c.recurringId).filter(Boolean));
  // compromissos mensais: contratos + fixas que não estão ligadas a um contrato (para não contar duas vezes)
  const monthly =
    activeContracts.reduce((s, c) => s + (c.monthlyPrice ?? 0), 0) +
    recurring.filter((r) => r.active && !linked.has(r.id)).reduce((s, r) => s + r.amount, 0);

  const withStatus = contracts.map((c) => ({ c, st: contractStatus(c) }));
  const upcoming = withStatus
    .filter(({ c, st }) => c.active && (st.kind === "free" || (st.kind === "deadline" && st.level !== "ok")))
    .sort((a, b) => (a.st.daysToDeadline ?? -999) - (b.st.daysToDeadline ?? -999));

  return (
    <div className="space-y-6">
      <ExpensesTabs active="contratos" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">Contratos e despesas fixas</p>
          <h1 className="tnum text-3xl font-bold tracking-tight">
            {data ? money(monthly) : "…"} <span className="text-base font-semibold text-muted">/mês</span>
          </h1>
          {data && monthly > 0 && <p className="tnum text-sm text-muted">≈ {money(monthly * 12)} por ano em compromissos</p>}
        </div>
        <Link href="/contratos/novo/" className="btn">
          <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Contrato
        </Link>
      </div>

      {!data ? (
        <ListSkeleton />
      ) : (
        <>
          {upcoming.length > 0 && (
            <section>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-muted">
                <Icon name="bell" className="h-4 w-4" /> Próximos prazos
              </h2>
              <ul className="space-y-2">
                {upcoming.map(({ c, st }) => (
                  <li key={c.id}>
                    <Link href={`/contratos/editar/?id=${c.id}`} className={`card flex items-center gap-3 border-l-4 p-4 transition hover:bg-soft/60 ${LEVEL[st.kind === "free" ? "free" : st.level].border}`}>
                      <span className="text-xl">{category(c.category).emoji}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{c.provider}</p>
                        <p className="text-sm text-muted">{deadlineText(c, st)}</p>
                      </div>
                      <span className={`chip shrink-0 ${LEVEL[st.kind === "free" ? "free" : st.level].chip}`}>{badge(st)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-muted">Contratos e fidelizações</h2>
              <Link href="/contratos/novo/" className="chip hover:text-ink">
                <Icon name="plus" className="h-3.5 w-3.5" /> Novo
              </Link>
            </div>
            {contracts.length === 0 ? (
              <div className="card p-8 text-center">
                <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-soft text-2xl">📄</div>
                <p className="font-semibold">Ainda não há contratos</p>
                <p className="mb-5 text-sm text-muted">Internet, telemóveis, seguros, ginásio… regista a data de fim e o pré-aviso e avisamos a tempo.</p>
                <Link href="/contratos/novo/" className="btn">
                  <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Novo contrato
                </Link>
              </div>
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {withStatus.map(({ c, st }) => (
                  <ContractRow key={c.id} c={c} st={st} expenses={data.expenses} />
                ))}
              </ul>
            )}
          </section>

          <FixedSection recurring={recurring} contracts={contracts} />
        </>
      )}
    </div>
  );
}

const LEVEL = {
  late: { border: "border-l-danger", chip: "!bg-danger/12 !text-danger" },
  urgent: { border: "border-l-danger", chip: "!bg-danger/12 !text-danger" },
  soon: { border: "border-l-[#e5a23a]", chip: "!bg-[#e5a23a]/15 !text-[#b5741a]" },
  upcoming: { border: "border-l-accent", chip: "!bg-accent-soft !text-accent" },
  ok: { border: "border-l-line", chip: "" },
  free: { border: "border-l-success", chip: "!bg-success/12 !text-success" },
} as const;

function badge(st: ContractStatus) {
  if (st.kind === "free") return "Livre";
  if (st.daysToDeadline! < 0) return "Prazo passou";
  return inDays(st.daysToDeadline!);
}

function deadlineText(c: Contract, st: ContractStatus) {
  if (st.kind === "none") return "Sem fidelização";
  if (st.kind === "free") return `Fidelização terminou a ${longDate(st.end!)} · livre para mudar`;
  const what = c.autoRenew ? `Renova a ${longDate(st.end!)}` : `Fidelização até ${longDate(st.end!)}`;
  return st.daysToDeadline! < 0 ? what : `${what} · decidir até ${longDate(st.deadline!)}`;
}

function holderLabel(h: Payer, users: ReturnType<typeof useHousehold>["users"]) {
  return h === "joint" ? (
    <>
      <span aria-hidden>{JOINT.emoji}</span> {JOINT.name}
    </>
  ) : (
    <>
      <Avatar name={users[h].name} color={users[h].color} size="xs" /> {users[h].name}
    </>
  );
}

function ContractRow({ c, st, expenses }: { c: Contract; st: ContractStatus; expenses: Expense[] }) {
  useCategories();
  const { users } = useHousehold();
  const cat = category(c.category);
  const p = priceInfo(c, expenses);
  return (
    <li>
      <Link href={`/contratos/editar/?id=${c.id}`} className={`flex items-center gap-3.5 p-4 pr-5 transition hover:bg-soft/60 ${c.active ? "" : "opacity-55"}`}>
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-xl" style={{ background: `color-mix(in srgb, ${cat.color} 16%, transparent)` }}>
          {cat.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate font-semibold">
            {c.provider}
            {c.recurringId && <Icon name="repeat" className="h-3.5 w-3.5 text-muted" />}
            {c.file && <Icon name="file" className="h-3.5 w-3.5 text-muted" />}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
            {holderLabel(c.holder, users)}
            <span className="opacity-50">·</span>
            {c.active ? deadlineText(c, st) : "cancelado"}
          </p>
          {p && (
            <p className="mt-0.5 truncate text-xs text-muted">
              Última fatura <b className="tnum text-ink">{money(p.last.amount)}</b>
              {p.vsContract != null && Math.abs(p.vsContract) >= 1 && (
                <span className={p.vsContract > 0 ? "text-danger" : "text-success"}> ({p.vsContract > 0 ? "+" : ""}{Math.round(p.vsContract)}% vs. contrato)</span>
              )}
              {p.vsYearAgo != null && Math.abs(p.vsYearAgo) >= 1 && <span> · {p.vsYearAgo > 0 ? "+" : ""}{Math.round(p.vsYearAgo)}% num ano</span>}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="tnum font-bold">{c.monthlyPrice != null ? money(c.monthlyPrice) : "—"}</p>
          <p className="text-xs text-muted">/mês</p>
        </div>
      </Link>
    </li>
  );
}

function FixedSection({ recurring, contracts }: { recurring: RecurringExpense[]; contracts: Contract[] }) {
  useCategories();
  const { users } = useHousehold();
  const fromContract = new Map(contracts.filter((c) => c.recurringId).map((c) => [c.recurringId!, c.provider]));
  const active = recurring.filter((r) => r.active);
  const total = active.reduce((s, r) => s + r.amount, 0);
  return (
    <section id="fixas" className="scroll-mt-20">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-muted">
          Despesas fixas <span className="tnum">· {money(total)}/mês</span>
        </h2>
        <Link href="/contratos/fixas/nova/" className="chip hover:text-ink">
          <Icon name="plus" className="h-3.5 w-3.5" /> Nova
        </Link>
      </div>
      {recurring.length === 0 ? (
        <div className="card p-6 text-center text-sm text-muted">
          <p className="mb-1 text-2xl">🔁</p>
          Lançadas sozinhas no dia 1 de cada mês. Cria aqui, a partir de um contrato, ou com <b className="text-ink">Repetir todos os meses</b> numa despesa.
        </div>
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {recurring.map((r) => {
            const c = category(r.category);
            return (
              <li key={r.id}>
                <Link href={`/contratos/fixas/editar/?id=${r.id}`} className={`flex items-center gap-3.5 p-4 pr-5 transition hover:bg-soft/60 ${r.active ? "" : "opacity-55"}`}>
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-xl" style={{ background: `color-mix(in srgb, ${c.color} 16%, transparent)` }}>
                    {c.emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{r.description}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
                      {holderLabel(r.paidBy, users)}
                      {r.paidBy !== "joint" && (
                        <>
                          <span className="opacity-50">·</span>
                          {r.splitPct === 50 ? "a meias" : `${r.splitPct}/${100 - r.splitPct}`}
                        </>
                      )}
                      <span className="opacity-50">·</span>
                      {!r.active ? "em pausa" : r.lastMonth ? `última: ${monthLabel(r.lastMonth, false)}` : `começa em ${monthLabel(r.startMonth, false)}`}
                      {fromContract.has(r.id) && (
                        <>
                          <span className="opacity-50">·</span>
                          <Icon name="contract" className="h-3.5 w-3.5" /> contrato
                        </>
                      )}
                    </p>
                  </div>
                  <p className="tnum font-bold">{money(r.amount)}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 px-1 text-xs text-muted">Para valores certos. Luz, água e gás variam: registem-se com a fatura.</p>
    </section>
  );
}
