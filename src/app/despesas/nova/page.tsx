"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useHousehold } from "@/components/AppShell";
import { BackButton } from "@/components/BackButton";
import { ExpenseForm } from "@/components/ExpenseForm";
import { InvoiceUploader } from "@/components/InvoiceUploader";

export default function Nova() {
  return (
    <Suspense>
      <NovaInner />
    </Suspense>
  );
}

function NovaInner() {
  const sp = useSearchParams();
  const file = sp.get("file") ?? undefined;
  const amount = sp.get("amount") ?? undefined;
  const date = sp.get("date") ?? undefined;
  const nif = sp.get("nif") ?? undefined;
  const description = sp.get("description") ?? undefined;
  const category = sp.get("category") ?? undefined;
  const scan = sp.get("scan");
  const read = scan === "1" || scan === "known";
  const pb = sp.get("paidBy");
  const split = sp.get("split");
  const { slot, users } = useHousehold();

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackButton href="/despesas/" label="Despesas" />
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Nova despesa</h1>
        <p className="text-sm text-muted">{file
            ? read
              ? scan === "known"
                ? "Fatura lida e fornecedor reconhecido. Confirma e guarda."
                : `Fatura lida: confirma os dados${description ? "" : " e indica o fornecedor"}${nif ? ` (NIF ${nif})` : ""}.`
              : "Fatura anexada, mas não consegui ler o QR. Preenche os dados à mão."
            : "Regista o que pagaram e como dividir."}</p>
      </div>
      {!file && <InvoiceUploader />}
      <ExpenseForm key={file ?? "sem-ficheiro"} users={users} submitLabel="Guardar despesa" d={{
          file,
          nif,
          amount,
          date,
          description,
          category,
          paidBy: pb === "a" || pb === "b" || pb === "joint" ? pb : slot,
          splitPct: split ? Number(split) : undefined,
        }} />
    </div>
  );
}
