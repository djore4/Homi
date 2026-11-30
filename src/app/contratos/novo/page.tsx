"use client";

import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { ContractForm } from "@/components/ContractForm";

export default function NovoContrato() {
  const { slot, users } = useHousehold();
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/contratos/" label="Contratos" />
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Novo contrato</h1>
        <p className="text-sm text-muted">O importante é a data de fim e o pré-aviso: é daí que saem os avisos.</p>
      </div>
      <ContractForm users={users} holder={slot} />
    </div>
  );
}
