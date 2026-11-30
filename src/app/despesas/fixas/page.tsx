"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageSkeleton } from "@/components/Skeleton";

/** As despesas fixas passaram para o separador Contratos. */
export default function FixasRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/contratos/#fixas"), [router]);
  return <PageSkeleton />;
}
