"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/db";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { ContractForm } from "@/components/ContractForm";
import { ErrorCard, Skeleton } from "@/components/Skeleton";

export default function EditarContrato() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const id = useSearchParams().get("id") ?? "";
  const { slot, users } = useHousehold();
  const { data: c, loading, error } = useAsync(() => db.contract(id), [id]);
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/contratos/" label="Contratos" />
      <h1 className="text-3xl font-bold tracking-tight">Editar contrato</h1>
      {error ? (
        <ErrorCard message={error} />
      ) : loading ? (
        <div className="space-y-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-48" />
        </div>
      ) : !c ? (
        <div className="card p-8 text-center text-muted">Este contrato já não existe.</div>
      ) : (
        <ContractForm c={c} users={users} holder={slot} />
      )}
    </div>
  );
}
