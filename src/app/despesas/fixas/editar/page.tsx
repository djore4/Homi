"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/db";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { ExpenseForm } from "@/components/ExpenseForm";
import { ErrorCard, Skeleton } from "@/components/Skeleton";

export default function EditarFixa() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const id = useSearchParams().get("id") ?? "";
  const { users } = useHousehold();
  const { data: r, loading, error } = useAsync(() => db.recurringOne(id), [id]);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/despesas/fixas/" label="Despesas fixas" />
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Editar despesa fixa</h1>
        <p className="text-sm text-muted">As alterações valem para os próximos meses; as já lançadas não mudam.</p>
      </div>
      {error ? (
        <ErrorCard message={error} />
      ) : loading ? (
        <div className="space-y-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-48" />
        </div>
      ) : !r ? (
        <div className="card p-8 text-center text-muted">Esta despesa fixa já não existe.</div>
      ) : (
        <ExpenseForm
          fixed
          users={users}
          submitLabel="Guardar alterações"
          d={{
            id: r.id,
            description: r.description,
            amount: String(r.amount).replace(".", ","),
            date: r.startMonth,
            category: r.category,
            paidBy: r.paidBy,
            splitPct: r.splitPct,
            active: r.active,
          }}
        />
      )}
    </div>
  );
}
