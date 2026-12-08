import { supabaseBrowser } from "./supabase/client";
import type { Activity, Category, Contract, Expense, FamilyEvent, HomeList, KidSlot, ListItem, Note, NoteColor, Recurrence, RecurringExpense, Settlement, UserId } from "./types";

/** Data em que um item concluído em `from` volta a "por fazer". */
export function nextReappear(r: Recurrence, from = new Date()): Date {
  const d = new Date(from);
  if (r.mode === "every") {
    if (r.unit === "day") d.setDate(d.getDate() + r.n);
    else if (r.unit === "week") d.setDate(d.getDate() + 7 * r.n);
    else d.setMonth(d.getMonth() + r.n);
  } else {
    d.setDate(d.getDate() + timesGapDays(r));
  }
  return d;
}

/** "N vezes por semana/mês": intervalo entre repetições, espaçadas por igual. */
export function timesGapDays(r: Recurrence): number {
  return Math.max(1, Math.round((r.unit === "week" ? 7 : 30) / r.n));
}

const UNIT_ONE = { day: "dia", week: "semana", month: "mês" } as const;
const UNIT_MANY = { day: "dias", week: "semanas", month: "meses" } as const;
const EVERY_ONE = { day: "Todos os dias", week: "Todas as semanas", month: "Todos os meses" } as const;

export function recurLabel(r: Recurrence): string {
  if (r.mode === "times") return `${r.n}× por ${UNIT_ONE[r.unit]}`;
  return r.n === 1 ? EVERY_ONE[r.unit] : `A cada ${r.n} ${UNIT_MANY[r.unit]}`;
}

/** Frase que explica quando o item volta. */
export function recurExplain(r: Recurrence): string {
  if (r.mode === "times") {
    const g = timesGapDays(r);
    return `${r.n}× por ${UNIT_ONE[r.unit]}: volta ${g === 1 ? "no dia seguinte" : `${g} dias depois`} de o concluíres.`;
  }
  return `Volta ${r.n === 1 ? `${r.unit === "week" ? "1 semana" : r.unit === "day" ? "1 dia" : "1 mês"}` : `${r.n} ${UNIT_MANY[r.unit]}`} depois de o concluíres.`;
}

/** Camada de dados (Supabase). As políticas RLS garantem que só os 2 membros acedem. */

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const toExpense = (r: any): Expense => ({
  id: r.id,
  description: r.description,
  category: r.category as Category,
  amount: Number(r.amount),
  date: r.date,
  paidBy: r.paid_by,
  splitPct: r.split_pct,
  file: r.file_path ?? undefined,
  supplierNif: r.supplier_nif ?? undefined,
  source: r.source,
  recurringId: r.recurring_id ?? undefined,
  createdAt: r.created_at,
});

const toRecurring = (r: any): RecurringExpense => ({
  id: r.id,
  description: r.description,
  category: r.category as Category,
  amount: Number(r.amount),
  paidBy: r.paid_by,
  splitPct: r.split_pct,
  startMonth: r.start_month.slice(0, 7),
  lastMonth: r.last_month?.slice(0, 7) ?? undefined,
  active: r.active,
});

type RecurringInput = Omit<RecurringExpense, "id" | "lastMonth">;
const recurringRow = (e: Partial<RecurringInput>) => {
  const row: Record<string, unknown> = {};
  if (e.description !== undefined) row.description = e.description;
  if (e.category !== undefined) row.category = e.category;
  if (e.amount !== undefined) row.amount = e.amount;
  if (e.paidBy !== undefined) row.paid_by = e.paidBy;
  if (e.splitPct !== undefined) row.split_pct = e.splitPct;
  if (e.startMonth !== undefined) row.start_month = `${e.startMonth}-01`;
  if (e.active !== undefined) row.active = e.active;
  return row;
};

const toContract = (r: any): Contract => ({
  id: r.id,
  provider: r.provider,
  category: r.category as Category,
  holder: r.holder,
  supplierNif: r.supplier_nif ?? undefined,
  monthlyPrice: r.monthly_price != null ? Number(r.monthly_price) : undefined,
  startDate: r.start_date ?? undefined,
  endDate: r.end_date ?? undefined,
  autoRenew: r.auto_renew,
  renewMonths: r.renew_months,
  noticeDays: r.notice_days,
  customerNumber: r.customer_number ?? undefined,
  notes: r.notes ?? undefined,
  file: r.file_path ?? undefined,
  recurringId: r.recurring_id ?? undefined,
  active: r.active,
});

export type ContractInput = Omit<Contract, "id">;
const contractRow = (c: ContractInput) => ({
  provider: c.provider,
  category: c.category,
  holder: c.holder,
  supplier_nif: c.supplierNif || null,
  monthly_price: c.monthlyPrice ?? null,
  start_date: c.startDate || null,
  end_date: c.endDate || null,
  auto_renew: c.autoRenew,
  renew_months: c.renewMonths,
  notice_days: c.noticeDays,
  customer_number: c.customerNumber || null,
  notes: c.notes || null,
  file_path: c.file || null,
  recurring_id: c.recurringId || null,
  active: c.active,
});

/** Lança as despesas fixas em falta (uma vez por carregamento da app; o pg_cron faz o mesmo todos os dias). */
let launched: Promise<unknown> | null = null;
function launchOnce() {
  launched ??= Promise.resolve(supabaseBrowser().rpc("casa_launch_recurring")).catch((e) => console.error("despesas fixas", e));
  return launched;
}

const toSettlement = (r: any): Settlement => ({
  id: r.id,
  from: r.from_slot,
  to: r.to_slot,
  amount: Number(r.amount),
  date: r.date,
});

export const db = {
  /* ----- perfis ----- */
  async me(): Promise<{ slot: UserId; name: string; email: string } | null> {
    const s = supabaseBrowser();
    const { data: sess } = await s.auth.getSession();
    const email = sess.session?.user.email?.toLowerCase();
    if (!email) return null;
    const { data } = await s.from("casa_members").select("slot,name").eq("email", email).maybeSingle();
    return data ? { slot: data.slot as UserId, name: data.name, email } : null;
  },
  /** Só altera a linha do próprio utilizador (função casa_set_my_name). */
  async setMyName(name: string) {
    const s = supabaseBrowser();
    check(await s.rpc("casa_set_my_name", { p_name: name }), "setMyName");
  },
  async profiles(): Promise<{ slot: UserId; name: string; color: string | null }[]> {
    const s = supabaseBrowser();
    return check(await s.from("casa_members").select("slot,name,color"), "members") as any;
  },
  /** Filhos (nome e cor), para a agenda. Antes da migração casa_kids devolve []. */
  async kids(): Promise<{ slot: KidSlot; name: string; color: string }[]> {
    const s = supabaseBrowser();
    const { data, error } = await s.from("casa_kids").select("slot,name,color").order("slot");
    return error ? [] : (data as any);
  },
  /** Só altera a cor do próprio; a base de dados recusa se for a cor da outra pessoa. */
  async setMyColor(color: string) {
    const s = supabaseBrowser();
    check(await s.rpc("casa_set_my_color", { p_color: color }), "setMyColor");
  },

  /* ----- despesas ----- */
  async expenses(): Promise<Expense[]> {
    await launchOnce();
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_expenses").select("*").order("date", { ascending: false }), "expenses");
    return (rows as any[]).map(toExpense);
  },
  async expense(id: string): Promise<Expense | null> {
    const s = supabaseBrowser();
    const { data } = await s.from("casa_expenses").select("*").eq("id", id).maybeSingle();
    return data ? toExpense(data) : null;
  },
  async addExpense(e: Omit<Expense, "id" | "createdAt">): Promise<string> {
    const s = supabaseBrowser();
    const row = check(
      await s.from("casa_expenses").insert({
        description: e.description,
        category: e.category,
        amount: e.amount,
        date: e.date,
        paid_by: e.paidBy,
        split_pct: e.splitPct,
        file_path: e.file ?? null,
        supplier_nif: e.supplierNif ?? null,
        source: e.source,
      }).select("id").single(),
      "addExpense",
    );
    return (row as any).id;
  },
  /** Última despesa deste fornecedor (pelo NIF): serve para pré-preencher a próxima. */
  async lastBySupplierNif(nif: string): Promise<Expense | null> {
    const s = supabaseBrowser();
    const { data } = await s
      .from("casa_expenses")
      .select("*")
      .eq("supplier_nif", nif)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? toExpense(data) : null;
  },
  async updateExpense(id: string, e: Partial<Omit<Expense, "id" | "createdAt">>) {
    const s = supabaseBrowser();
    const patch: Record<string, unknown> = {};
    if (e.description !== undefined) patch.description = e.description;
    if (e.category !== undefined) patch.category = e.category;
    if (e.amount !== undefined) patch.amount = e.amount;
    if (e.date !== undefined) patch.date = e.date;
    if (e.paidBy !== undefined) patch.paid_by = e.paidBy;
    if (e.splitPct !== undefined) patch.split_pct = e.splitPct;
    check(await s.from("casa_expenses").update(patch).eq("id", id), "updateExpense");
  },
  async removeExpense(id: string) {
    const s = supabaseBrowser();
    const { data } = await s.from("casa_expenses").select("file_path").eq("id", id).maybeSingle();
    check(await s.from("casa_expenses").delete().eq("id", id), "removeExpense");
    if (data?.file_path) await s.storage.from("casa-invoices").remove([data.file_path]);
  },

  /* ----- despesas fixas ----- */
  async recurring(): Promise<RecurringExpense[]> {
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_recurring").select("*").order("created_at"), "recurring");
    return (rows as any[]).map(toRecurring);
  },
  async recurringOne(id: string): Promise<RecurringExpense | null> {
    const s = supabaseBrowser();
    const { data } = await s.from("casa_recurring").select("*").eq("id", id).maybeSingle();
    return data ? toRecurring(data) : null;
  },
  async addRecurring(e: RecurringInput): Promise<string> {
    const s = supabaseBrowser();
    const row = check(await s.from("casa_recurring").insert(recurringRow(e)).select("id").single(), "addRecurring");
    launched = null; // se começa este mês, lança já
    await launchOnce();
    return (row as any).id;
  },
  async updateRecurring(id: string, e: Partial<RecurringInput>) {
    const s = supabaseBrowser();
    check(await s.from("casa_recurring").update(recurringRow(e)).eq("id", id), "updateRecurring");
    launched = null;
    await launchOnce();
  },
  /**
   * Transforma uma despesa existente em fixa: cria o modelo com os mesmos dados, dá o mês dela
   * como já lançado e liga-a ao modelo. Os meses seguintes (até ao atual) são lançados logo.
   */
  async makeRecurringFrom(expenseId: string, e: Omit<RecurringInput, "startMonth" | "active"> & { date: string }) {
    const s = supabaseBrowser();
    const month = e.date.slice(0, 7);
    const row = check(
      await s
        .from("casa_recurring")
        .insert({ ...recurringRow({ ...e, startMonth: month, active: true }), last_month: `${month}-01` })
        .select("id")
        .single(),
      "makeRecurringFrom",
    );
    check(await s.from("casa_expenses").update({ recurring_id: (row as any).id }).eq("id", expenseId), "linkRecurring");
    launched = null;
    await launchOnce();
  },
  /** As despesas já lançadas ficam (perdem só a ligação ao modelo). */
  async removeRecurring(id: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_recurring").delete().eq("id", id), "removeRecurring");
  },

  /* ----- contratos ----- */
  async contracts(): Promise<Contract[]> {
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_contracts").select("*").order("created_at"), "contracts");
    return (rows as any[]).map(toContract);
  },
  async contract(id: string): Promise<Contract | null> {
    const s = supabaseBrowser();
    const { data } = await s.from("casa_contracts").select("*").eq("id", id).maybeSingle();
    return data ? toContract(data) : null;
  },
  async addContract(c: ContractInput) {
    const s = supabaseBrowser();
    check(await s.from("casa_contracts").insert(contractRow(c)), "addContract");
  },
  async updateContract(id: string, c: ContractInput) {
    const s = supabaseBrowser();
    check(await s.from("casa_contracts").update(contractRow(c)).eq("id", id), "updateContract");
  },
  /** Apaga o contrato e o PDF; a despesa fixa ligada (se houver) fica. */
  async removeContract(id: string) {
    const s = supabaseBrowser();
    const { data } = await s.from("casa_contracts").select("file_path").eq("id", id).maybeSingle();
    check(await s.from("casa_contracts").delete().eq("id", id), "removeContract");
    if (data?.file_path) await s.storage.from("casa-invoices").remove([data.file_path]);
  },

  /* ----- avisos ----- */
  async dismissedNotices(): Promise<Set<string>> {
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_notice_dismissed").select("key"), "dismissed") as any[];
    return new Set(rows.map((r) => r.key));
  },
  async dismissNotices(keys: string[]) {
    if (!keys.length) return;
    const s = supabaseBrowser();
    check(await s.from("casa_notice_dismissed").upsert(keys.map((key) => ({ key })), { onConflict: "email,key", ignoreDuplicates: true }), "dismiss");
  },

  /** O que a outra pessoa fez nos últimos 30 dias (a tabela é escrita só por triggers). */
  async activity(notBy: UserId): Promise<Activity[]> {
    const s = supabaseBrowser();
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const rows = check(
      await s.from("casa_activity").select("*").neq("actor", notBy).gte("updated_at", since).order("updated_at", { ascending: false }).limit(40),
      "activity",
    ) as any[];
    return rows.map((r) => ({
      id: r.id,
      actor: r.actor,
      kind: r.kind,
      emoji: r.emoji,
      title: r.title,
      body: r.body,
      href: r.href,
      n: r.n,
      updatedAt: r.updated_at,
    }));
  },

  /* ----- acertos de contas ----- */
  async settlements(): Promise<Settlement[]> {
    const s = supabaseBrowser();
    return (check(await s.from("casa_settlements").select("*"), "settlements") as any[]).map(toSettlement);
  },
  async addSettlement(x: { from: UserId; to: UserId; amount: number }) {
    const s = supabaseBrowser();
    check(
      await s.from("casa_settlements").insert({ from_slot: x.from, to_slot: x.to, amount: x.amount }),
      "addSettlement",
    );
  },

  /* ----- listas ----- */
  /** Itens recorrentes feitos cujo prazo passou voltam a "por fazer". */
  async reviveDue() {
    const s = supabaseBrowser();
    await s
      .from("casa_list_items")
      .update({ done: false, reappear_at: null })
      .eq("done", true)
      .not("recur_n", "is", null)
      .lte("reappear_at", new Date().toISOString());
  },
  async lists(): Promise<HomeList[]> {
    await db.reviveDue();
    const s = supabaseBrowser();
    const rows = check(
      await s
        .from("casa_lists")
        .select("id,name,emoji,created_at,casa_list_items(id,text,done,created_at,recur_mode,recur_unit,recur_n,reappear_at)")
        .order("created_at"),
      "lists",
    ) as any[];
    return rows.map(toList);
  },
  async list(id: string): Promise<HomeList | null> {
    await db.reviveDue();
    const s = supabaseBrowser();
    const { data } = await s
      .from("casa_lists")
      .select("id,name,emoji,created_at,casa_list_items(id,text,done,created_at,recur_mode,recur_unit,recur_n,reappear_at)")
      .eq("id", id)
      .maybeSingle();
    return data ? toList(data) : null;
  },
  async addList(name: string, emoji: string): Promise<string> {
    const s = supabaseBrowser();
    const row = check(await s.from("casa_lists").insert({ name, emoji }).select("id").single(), "addList");
    return (row as any).id;
  },
  async updateList(id: string, patch: { name: string; emoji: string }) {
    const s = supabaseBrowser();
    check(await s.from("casa_lists").update(patch).eq("id", id), "updateList");
  },
  async removeList(id: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_lists").delete().eq("id", id), "removeList");
  },
  async addItems(listId: string, texts: string[], recur?: Recurrence | null) {
    const s = supabaseBrowser();
    check(
      await s
        .from("casa_list_items")
        .insert(texts.map((text) => ({ list_id: listId, text, recur_mode: recur?.mode ?? null, recur_unit: recur?.unit ?? null, recur_n: recur?.n ?? null }))),
      "addItems",
    );
  },
  async updateItem(itemId: string, patch: { text?: string; done?: boolean; recur?: Recurrence | null }) {
    const s = supabaseBrowser();
    const row: Record<string, unknown> = {};
    if (patch.text !== undefined) row.text = patch.text;
    if (patch.done !== undefined) row.done = patch.done;
    if (patch.recur !== undefined) {
      row.recur_mode = patch.recur?.mode ?? null;
      row.recur_unit = patch.recur?.unit ?? null;
      row.recur_n = patch.recur?.n ?? null;
      if (!patch.recur) row.reappear_at = null;
    }
    check(await s.from("casa_list_items").update(row).eq("id", itemId), "updateItem");
  },
  /** Marca/desmarca. Se for recorrente, ao concluir agenda o regresso a "por fazer". */
  async toggleItem(item: ListItem, done: boolean) {
    const s = supabaseBrowser();
    const reappear =
      done && item.recur ? nextReappear(item.recur).toISOString() : null;
    check(await s.from("casa_list_items").update({ done, reappear_at: reappear }).eq("id", item.id), "toggleItem");
  },
  async removeItem(itemId: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_list_items").delete().eq("id", itemId), "removeItem");
  },
  async clearDone(listId: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_list_items").delete().eq("list_id", listId).eq("done", true), "clearDone");
  },

  /* ----- notas ----- */
  /** Notas da parede (fixadas primeiro, depois as mais recentes). Apaga as que já passaram do prazo. */
  async notes(): Promise<Note[]> {
    const s = supabaseBrowser();
    await s.from("casa_notes").delete().lt("expires_at", new Date().toISOString());
    const rows = check(
      await s.from("casa_notes").select("*").order("pinned", { ascending: false }).order("updated_at", { ascending: false }),
      "notes",
    ) as any[];
    return rows.map(
      (r): Note => ({
        id: r.id,
        body: r.body,
        color: r.color,
        pinned: r.pinned,
        author: r.author ?? undefined,
        expiresAt: r.expires_at ?? undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }),
    );
  },
  async addNote(n: { body: string; color: NoteColor; pinned?: boolean; expiresAt?: string | null }) {
    const s = supabaseBrowser();
    check(
      await s.from("casa_notes").insert({ body: n.body, color: n.color, pinned: n.pinned ?? false, expires_at: n.expiresAt ?? null }),
      "addNote",
    );
  },
  async updateNote(id: string, patch: { body?: string; color?: NoteColor; pinned?: boolean; expiresAt?: string | null }) {
    const s = supabaseBrowser();
    const row: Record<string, unknown> = {};
    if (patch.body !== undefined) row.body = patch.body;
    if (patch.color !== undefined) row.color = patch.color;
    if (patch.pinned !== undefined) row.pinned = patch.pinned;
    if (patch.expiresAt !== undefined) row.expires_at = patch.expiresAt;
    // fixar/desafixar não conta como "mexer" na nota (não a salta para o topo)
    if (patch.body !== undefined || patch.color !== undefined) row.updated_at = new Date().toISOString();
    check(await s.from("casa_notes").update(row).eq("id", id), "updateNote");
  },
  async removeNote(id: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_notes").delete().eq("id", id), "removeNote");
  },

  /* ----- agenda ----- */
  async events(): Promise<FamilyEvent[]> {
    const s = supabaseBrowser();
    const rows = check(await s.from("casa_events").select("*").order("start_date"), "events") as any[];
    return rows.map(
      (r): FamilyEvent => ({
        id: r.id,
        title: r.title,
        kind: r.kind,
        who: r.who,
        start: r.start_date,
        end: r.end_date,
        startTime: r.start_time?.slice(0, 5) ?? undefined,
        endTime: r.end_time?.slice(0, 5) ?? undefined,
        repeat: r.repeat,
        location: r.location ?? undefined,
        notes: r.notes ?? undefined,
        author: r.author ?? undefined,
      }),
    );
  },
  async saveEvent(e: Omit<FamilyEvent, "id" | "author">, id?: string) {
    const s = supabaseBrowser();
    const row = {
      title: e.title,
      kind: e.kind,
      who: e.who,
      start_date: e.start,
      end_date: e.end < e.start ? e.start : e.end,
      start_time: e.startTime || null,
      end_time: e.startTime && e.endTime ? e.endTime : null,
      repeat: e.repeat,
      location: e.location || null,
      notes: e.notes || null,
    };
    if (id) check(await s.from("casa_events").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id), "saveEvent");
    else check(await s.from("casa_events").insert(row), "saveEvent");
  },
  async removeEvent(id: string) {
    const s = supabaseBrowser();
    check(await s.from("casa_events").delete().eq("id", id), "removeEvent");
  },
};

function toList(r: any): HomeList {
  const items: ListItem[] = [...r.casa_list_items]
    .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
    .map(
      (i: any): ListItem => ({
        id: i.id,
        text: i.text,
        done: i.done,
        recur: i.recur_n ? { mode: i.recur_mode, unit: i.recur_unit, n: i.recur_n } : undefined,
        reappearAt: i.reappear_at ?? undefined,
      }),
    );
  return { id: r.id, name: r.name, emoji: r.emoji, items, createdAt: r.created_at };
}
