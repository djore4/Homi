"use client";

import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { ExpenseForm } from "@/components/ExpenseForm";

export default function NovaFixa() {
  const { slot, users } = useHousehold();
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/despesas/fixas/" label="Despesas fixas" />
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Nova despesa fixa</h1>
        <p className="text-sm text-muted">Regista uma vez; é lançada no dia 1 de cada mês.</p>
      </div>
      <ExpenseForm fixed users={users} submitLabel="Criar despesa fixa" d={{ paidBy: slot }} />
    </div>
  );
}
