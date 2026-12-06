"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCategories } from "@/lib/categories";
import { contractStatus, inDays, longDate, RENEW_OPTIONS } from "@/lib/contracts";
import { db } from "@/lib/db";
import { currentMonth, monthLabel, shiftMonth } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Category, Contract, Payer, UserId } from "@/lib/types";
import { JOINT, type Household } from "@/lib/users";
import { Avatar } from "./Avatar";
import { ConfirmButton } from "./DeleteButton";
import { Icon } from "./Icons";
import { InvoiceLink } from "./InvoiceLink";
import { useToast } from "./Toast";

const parseAmount = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

export function ContractForm({ c, users, holder }: { c?: Contract; users: Household["users"]; holder: UserId }) {
  const router = useRouter();
  const toast = useToast();
  const [provider, setProvider] = useState(c?.provider ?? "");
  const [nif, setNif] = useState(c?.supplierNif ?? "");
  const [category, setCategory] = useState<Category>(c?.category ?? "contas");
  const cats = useCategories();
  const [who, setWho] = useState<Payer>(c?.holder ?? holder);
  const [price, setPrice] = useState(c?.monthlyPrice != null ? String(c.monthlyPrice).replace(".", ",") : "");
  const [startDate, setStartDate] = useState(c?.startDate ?? "");
  const [endDate, setEndDate] = useState(c?.endDate ?? "");
  const [autoRenew, setAutoRenew] = useState(c?.autoRenew ?? true);
  const [renewMonths, setRenewMonths] = useState(c?.renewMonths ?? 12);
  const [noticeDays, setNoticeDays] = useState(String(c?.noticeDays ?? 30));
  const [customerNumber, setCustomerNumber] = useState(c?.customerNumber ?? "");
  const [notes, setNotes] = useState(c?.notes ?? "");
  const [file, setFile] = useState(c?.file);
  const [active, setActive] = useState(c?.active ?? true);
  const [makeFixed, setMakeFixed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [erro, setErro] = useState("");

  const value = parseAmount(price);
  const notice = Math.max(0, Math.min(365, Math.round(Number(noticeDays) || 0)));
  const draft: Contract = {
    id: c?.id ?? "novo",
    provider,
    category,
    holder: who,
    monthlyPrice: value > 0 ? Math.round(value * 100) / 100 : undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    autoRenew,
    renewMonths,
    noticeDays: notice,
    active,
  };
  const st = contractStatus(draft);

  async function upload(f: File) {
    const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
    if (!isPdf && !f.type.startsWith("image/")) return setErro("Usa um PDF ou uma imagem.");
    setUploading(true);
    setErro("");
    const name = `contrato-${crypto.randomUUID()}.${isPdf ? "pdf" : f.type.split("/")[1] || "jpg"}`;
    const { error } = await supabaseBrowser().storage.from("casa-invoices").upload(name, f, { contentType: f.type || "application/pdf" });
    setUploading(false);
    if (error) return setErro("Não foi possível carregar o ficheiro.");
    if (file && file !== c?.file) await supabaseBrowser().storage.from("casa-invoices").remove([file]);
    setFile(name);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!provider.trim()) return setErro("Indica o fornecedor.");
    if (price && !(value >= 0)) return setErro("O preço não é válido.");
    if (nif && !/^\d{9}$/.test(nif)) return setErro("O NIF tem 9 dígitos.");
    setBusy(true);
    setErro("");
    try {
      let recurringId = c?.recurringId;
      if (makeFixed && !recurringId && draft.monthlyPrice) {
        recurringId = await db.addRecurring({
          description: provider.trim(),
          category,
          amount: draft.monthlyPrice,
          paidBy: who,
          splitPct: 50,
          startMonth: shiftMonth(currentMonth(), 1),
          active: true,
        });
      }
      const data = {
        ...draft,
        provider: provider.trim(),
        supplierNif: nif || undefined,
        customerNumber: customerNumber.trim() || undefined,
        notes: notes.trim() || undefined,
        file,
        recurringId,
      };
      const { id: _id, ...input } = data;
      void _id;
      if (c) await db.updateContract(c.id, input);
      else await db.addContract(input);
      toast(c ? "Contrato atualizado" : "Contrato criado");
      router.push("/contratos/");
    } catch (err) {
      console.error(err);
      setErro("Não foi possível guardar. Tenta de novo.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="provider">Fornecedor</label>
          <input id="provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="Ex.: MEO, Fidelidade, Fitness Hut…" autoComplete="off" />
        </div>
        <div>
          <label className="label" htmlFor="category">Tipo</label>
          <select id="category" className="input" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {!cats.some((k) => k.id === category) && <option value={category}>📦 Outros</option>}
            {cats.map((k) => (
              <option key={k.id} value={k.id}>
                {k.emoji} {k.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="price">Preço por mês (€)</label>
          <input id="price" className="input tnum" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0,00" />
        </div>
        <div className="sm:col-span-2">
          <p className="label">Titular</p>
          <div className="seg">
            {(["a", "b"] as UserId[]).map((u) => (
              <button key={u} type="button" aria-pressed={who === u} onClick={() => setWho(u)} className="min-w-0 !py-2.5">
                <Avatar name={users[u].name} color={users[u].color} size="xs" />
                <span className="truncate">{users[u].name}</span>
              </button>
            ))}
            <button type="button" aria-pressed={who === "joint"} onClick={() => setWho("joint")} className="min-w-0 !py-2.5">
              <span aria-hidden>{JOINT.emoji}</span>
              <span className="truncate">Conjunta</span>
            </button>
          </div>
          <p className="mt-1.5 text-xs text-muted">Quem tem de ligar para cancelar ou negociar.</p>
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-bold">
          <Icon name="calendar" className="h-4 w-4" /> Prazos
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="start">Início</label>
            <input id="start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="end">{autoRenew ? "Próxima renovação" : "Fim da fidelização"}</label>
            <input id="end" type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-soft p-3 text-sm font-semibold">
          <span>
            Renova automaticamente
            <span className="block text-xs font-medium text-muted">Seguros e ginásios costumam renovar; fidelizações de telecomunicações acabam.</span>
          </span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {autoRenew && (
            <div>
              <label className="label" htmlFor="renew">Renova</label>
              <select id="renew" className="input" value={renewMonths} onChange={(e) => setRenewMonths(Number(e.target.value))}>
                {RENEW_OPTIONS.map((o) => (
                  <option key={o.months} value={o.months}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label" htmlFor="notice">Pré-aviso para cancelar (dias)</label>
            <input id="notice" className="input tnum" inputMode="numeric" value={noticeDays} onChange={(e) => setNoticeDays(e.target.value.replace(/\D/g, ""))} />
          </div>
        </div>
        <p className="flex items-start gap-2 rounded-2xl bg-accent-soft p-3 text-sm">
          <Icon name="bell" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <span>
            {st.kind === "none"
              ? "Sem data de fim: não há prazos a vigiar."
              : st.kind === "free"
                ? `A fidelização terminou a ${longDate(st.end!)}: podem mudar ou negociar sem penalização.`
                : st.daysToDeadline! < 0
                  ? `O prazo para cancelar passou (${longDate(st.deadline!)}). ${autoRenew ? "Renova" : "Acaba"} a ${longDate(st.end!)}.`
                  : `Para cancelar ou negociar, avisar até ${longDate(st.deadline!)} (${inDays(st.daysToDeadline!)}). Avisamos 30 e 7 dias antes.`}
          </span>
        </p>
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="nif">NIF do fornecedor</label>
          <input id="nif" className="input tnum" inputMode="numeric" maxLength={9} value={nif} onChange={(e) => setNif(e.target.value.replace(/\D/g, ""))} placeholder="Opcional" />
          <p className="mt-1.5 text-xs text-muted">Liga às faturas lidas pelo QR para comparar preços.</p>
        </div>
        <div>
          <label className="label" htmlFor="cust">Nº de cliente / apólice</label>
          <input id="cust" className="input" value={customerNumber} onChange={(e) => setCustomerNumber(e.target.value)} placeholder="Opcional" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="notes">Notas</label>
          <textarea id="notes" rows={3} className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Condições, contacto para cancelar, o que foi negociado…" />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <label className="chip cursor-pointer hover:text-ink">
            <Icon name="upload" className="h-3.5 w-3.5" /> {uploading ? "A carregar…" : file ? "Substituir contrato" : "Anexar contrato (PDF)"}
            <input type="file" accept="application/pdf,image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
          {file && <InvoiceLink file={file}><Icon name="file" className="h-3.5 w-3.5" /> Ver contrato</InvoiceLink>}
        </div>
      </section>

      {c?.recurringId ? (
        <section className="card flex items-center gap-3 p-4 text-sm">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Icon name="repeat" className="h-4 w-4" />
          </span>
          <span className="flex-1 text-muted">Ligado a uma <b className="text-ink">despesa fixa</b> lançada todos os meses.</span>
          <Link href={`/contratos/fixas/editar/?id=${c.recurringId}`} className="chip hover:text-ink">Gerir</Link>
        </section>
      ) : (
        <label className={`card flex items-center gap-3 p-4 ${draft.monthlyPrice ? "cursor-pointer" : "opacity-60"}`}>
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${makeFixed ? "bg-accent-soft text-accent" : "bg-soft text-muted"}`}>
            <Icon name="repeat" className="h-4 w-4" />
          </span>
          <span className="flex-1 text-sm font-semibold">
            Lançar como despesa fixa
            <span className="block text-xs font-medium text-muted">
              {draft.monthlyPrice
                ? `No dia 1 de cada mês, a partir de ${monthLabel(shiftMonth(currentMonth(), 1))}, a meias (ajustável nas fixas).`
                : "Indica o preço por mês para poder lançar."}
            </span>
          </span>
          <input type="checkbox" role="switch" className="h-5 w-5 accent-[var(--accent)]" disabled={!draft.monthlyPrice} checked={makeFixed} onChange={(e) => setMakeFixed(e.target.checked)} />
        </label>
      )}

      {c && (
        <label className="card flex cursor-pointer items-center justify-between gap-3 p-4 text-sm font-semibold">
          <span>
            Contrato ativo
            <span className="block text-xs font-medium text-muted">Desliga quando o cancelarem: fica no histórico, sem avisos.</span>
          </span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={active} onChange={(e) => setActive(e.target.checked)} />
        </label>
      )}

      {erro && <p className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">{erro}</p>}

      <button className="btn w-full !py-3.5 text-base" disabled={busy || uploading}>
        {busy ? "A guardar…" : c ? "Guardar alterações" : "Criar contrato"}
      </button>

      {c && (
        <ConfirmButton
          title="Apagar contrato?"
          message={`"${provider || "Este contrato"}" vai ser apagado${c.file ? ", com o PDF anexado" : ""}. A despesa fixa ligada, se houver, mantém-se.`}
          action={async () => {
            await db.removeContract(c.id);
            toast("Contrato apagado");
            router.push("/contratos/");
          }}
          className="btn btn-ghost-danger w-full"
        >
          <Icon name="trash" className="h-4 w-4" /> Apagar contrato
        </ConfirmButton>
      )}
    </form>
  );
}
