"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { db } from "@/lib/db";
import { activityNotices, ago, babySummaryNotices, buildNotices, eventNotices, mealNotices, type Notice } from "@/lib/notices";
import { MASK, moneyHidden, useMoneyHidden } from "@/lib/privacy";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "./AppShell";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";
import { useToast } from "./Toast";

/** Valores em € dentro do texto da atividade respeitam o modo privado. */
const maskMoney = (t: string) => (moneyHidden() ? t.replace(/\d[\d.,]*\s?€/g, `${MASK} €`) : t);

const TONE = {
  danger: "bg-danger/12 text-danger",
  warn: "bg-[#e5a23a]/15 text-[#b5741a]",
  info: "bg-accent-soft text-accent",
} as const;

/** Central de avisos: prazos de contratos, aumentos de preço, despesas fixas e o que a outra pessoa fez. */
export function NoticeBell() {
  useMoneyHidden();
  const { slot, users } = useHousehold();
  const path = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // volta a calcular ao mudar de página (ex.: depois de editar um contrato)
  const { data, reload } = useAsync(async () => {
    const [contracts, expenses, dismissed, activity, events, babySummaries, mealN] = await Promise.all([
      db.contracts(),
      db.expenses(),
      db.dismissedNotices(),
      db.activity(slot).catch((e) => (console.error(e), [])),
      db.events().catch(() => []),
      babySummaryNotices().catch(() => []),
      mealNotices().catch(() => []),
    ]);
    return {
      notices: [...eventNotices(events, slot), ...buildNotices(contracts, expenses), ...mealN, ...babySummaries, ...activityNotices(activity)],
      dismissed,
    };
  }, [path, slot]);
  const notices = data?.notices ?? [];
  const unread = notices.filter((n) => !data?.dismissed.has(n.key));

  // ao abrir a app: um aviso se houver novidades (uma vez por sessão)
  useEffect(() => {
    if (!unread.length) return;
    try {
      if (sessionStorage.getItem("homi-notices-toast")) return;
      sessionStorage.setItem("homi-notices-toast", "1");
    } catch {
      return;
    }
    toast(`🔔 ${unread.length} ${unread.length === 1 ? "aviso novo" : "avisos novos"}`);
  }, [unread.length, toast]);

  // tempo real: o que a outra pessoa faz aparece logo no sino (e num toast), sem recarregar
  useEffect(() => {
    const s = supabaseBrowser();
    const ch = s
      .channel("casa-activity")
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_activity" }, (p) => {
        const row = p.new as { actor?: string; title?: string } | undefined;
        if (!row?.actor || row.actor === slot) return;
        reload();
        const who = users[row.actor as keyof typeof users]?.name;
        if (row.title) toast(`🔔 ${who ? `${who}: ` : ""}${row.title}`);
      })
      .subscribe();
    return () => {
      s.removeChannel(ch);
    };
  }, [slot, users, reload, toast]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function go(n: Notice) {
    setOpen(false);
    if (!data?.dismissed.has(n.key)) await db.dismissNotices([n.key]).catch(console.error);
    reload();
    router.push(n.href);
  }

  async function markAll() {
    await db.dismissNotices(unread.map((n) => n.key)).catch(console.error);
    reload();
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={unread.length ? `Avisos: ${unread.length} por ver` : "Avisos"}
        aria-expanded={open}
        className="relative grid h-10 w-10 place-items-center rounded-full border border-line bg-card shadow-[var(--shadow)] transition hover:border-accent/40 active:scale-[0.97]"
      >
        <Icon name="bell" className="h-5 w-5" />
        {unread.length > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ring-2 ring-bg">
            {unread.length}
          </span>
        )}
      </button>

      {open && (
        <div className="anim-pop fixed inset-x-4 top-[4.6rem] z-40 overflow-hidden rounded-3xl border border-line bg-card shadow-[var(--shadow-lg)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+0.6rem)] sm:w-[22rem]">
          <div className="flex items-center justify-between border-b border-line bg-soft/60 px-4 py-3">
            <p className="font-bold">Avisos</p>
            {unread.length > 0 && (
              <button type="button" onClick={markAll} className="chip hover:text-ink">
                Marcar como vistos
              </button>
            )}
          </div>
          {notices.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">
              <p className="mb-1 text-2xl">✨</p>
              Nada a tratar. Aqui aparecem os prazos dos contratos e o que {users[slot === "a" ? "b" : "a"].name} lançar na app.
            </div>
          ) : (
            <ul className="max-h-[min(70vh,calc(100dvh-12rem))] divide-y divide-line overflow-y-auto">
              {notices.map((n) => {
                const isNew = !data?.dismissed.has(n.key);
                return (
                  <li key={n.key}>
                    <button type="button" onClick={() => go(n)} className={`flex w-full items-start gap-3 p-4 text-left transition hover:bg-soft ${isNew ? "" : "opacity-60"}`}>
                      <span className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-xl text-lg ${TONE[n.tone]}`}>
                        {n.emoji}
                        {n.who && (
                          <span className="absolute -bottom-1 -right-1">
                            <Avatar name={users[n.who].name} color={users[n.who].color} size="xs" ring />
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-semibold">
                          {n.title}
                          {isNew && <span className="h-2 w-2 shrink-0 rounded-full bg-danger" aria-label="novo" />}
                        </span>
                        {n.body && <span className="mt-0.5 block text-xs leading-relaxed text-muted">{n.who ? maskMoney(n.body) : n.body}</span>}
                        {n.who && n.at && (
                          <span className="mt-1 block text-[11px] text-muted">
                            {users[n.who].name} · {ago(n.at)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
