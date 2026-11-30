"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageSkeleton } from "@/components/Skeleton";

/** A lista de despesas passou para o separador Despesas (página inicial). Mantém links antigos a funcionar. */
export default function DespesasRedirect() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Go />
    </Suspense>
  );
}

function Go() {
  const router = useRouter();
  const q = useSearchParams().toString();
  useEffect(() => router.replace(`/?${q}#despesas`), [router, q]);
  return <PageSkeleton />;
}
