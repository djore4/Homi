import { CATEGORY_KEYS } from "./categories";
import type { InvoiceScan } from "./invoiceScan";
import { supabaseBrowser } from "./supabase/client";
import type { Category } from "./types";

/**
 * Leitura da fatura com IA (edge function casa-invoice). Devolve null quando a IA não está
 * configurada (sem ANTHROPIC_API_KEY), falha ou demora demais — a app usa então a leitura local.
 */
export async function readInvoiceAI(path: string): Promise<InvoiceScan | null> {
  try {
    const call = supabaseBrowser().functions.invoke("casa-invoice", { body: { path } });
    const timeout = new Promise<null>((res) => setTimeout(() => res(null), 30000));
    const r = await Promise.race([call, timeout]);
    const d = r && !r.error ? (r.data as Record<string, string> | null) : null;
    if (!d || !d.ai) return null;
    const n = Number(String(d.amount ?? "").replace(",", "."));
    const iso = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
    return {
      supplier: d.supplier?.trim() || undefined,
      supplierNif: /^\d{9}$/.test(d.supplier_nif ?? "") ? d.supplier_nif : undefined,
      amount: Number.isFinite(n) && n > 0 ? n.toFixed(2).replace(".", ",") : undefined,
      date: iso(d.date),
      category: CATEGORY_KEYS.includes(d.category as Category) ? (d.category as Category) : undefined,
    };
  } catch (e) {
    console.error("readInvoiceAI", e);
    return null;
  }
}

/** IA primeiro; o que faltar vem da leitura local. O NIF do QR fiscal prevalece (é o dado oficial). */
export function mergeScans(local: InvoiceScan | null, ai: InvoiceScan | null): InvoiceScan | null {
  if (!local && !ai) return null;
  const pick = <K extends keyof InvoiceScan>(k: K) => ai?.[k] ?? local?.[k];
  return {
    supplier: pick("supplier"),
    amount: pick("amount"),
    date: pick("date"),
    category: pick("category"),
    supplierNif: local?.supplierNif ?? ai?.supplierNif,
  };
}
