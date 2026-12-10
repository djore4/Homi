"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { addDays, dayMonth, diffDays, holiday, longDay, todayIso, weekdayShort } from "@/lib/agenda";
import { db } from "@/lib/db";
import {
  autoPlan,
  balanceHints,
  busyMap,
  EFFORT,
  isPantry,
  key,
  KIND,
  kindCount,
  lastCooked,
  mealLabel,
  meals,
  nextSlot,
  prevSlot,
  sameItem,
  shoppingList,
  SLOT_LABEL,
  SLOTS,
  STATUS,
  suggest,
  weekDays,
  weekStart,
  type Dish,
  type DishKind,
  type Effort,
  type LunchMode,
  type Meal,
  type MealInput,
  type MealStatus,
  type Slot,
} from "@/lib/meals";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { UserId } from "@/lib/types";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { ConfirmButton } from "@/components/DeleteButton";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const HISTORY_DAYS = 70; // para "há quanto tempo não comem" e as sugestões

export default function Refeicoes() {
  return (
    <Suspense>
      <RefeicoesInner />
    </Suspense>
  );
}

type Tab = "semana" | "pratos";

function RefeicoesInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab: Tab = sp.get("tab") === "pratos" ? "pratos" : "semana";
  const wk = sp.get("semana");
  const start = weekStart(wk && /^\d{4}-\d{2}-\d{2}$/.test(wk) ? wk : todayIso());
  const go = (t: Tab, s = start) => {
    const q = new URLSearchParams();
    if (t === "pratos") q.set("tab", "pratos");
    if (t === "semana" && s !== weekStart(todayIso())) q.set("semana", s);
    router.replace(`/refeicoes/${q.size ? `?${q}` : ""}`, { scroll: false });
  };

  const end = addDays(start, 6);
  const { data, error, reload } = useAsync(async () => {
    const [dishes, plan, events] = await Promise.all([
      meals.dishes(),
      meals.range(addDays(start, -HISTORY_DAYS), addDays(end, 1)),
      db.events().catch(() => []),
    ]);
    return { dishes, plan, events };
  }, [start]);

  // tempo real: o que a outra pessoa planeia aparece logo
  useEffect(() => {
    const s = supabaseBrowser();
    const ch = s
      .channel("casa-meals")
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_meals" }, () => reload())
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_dishes" }, () => reload())
      .subscribe();
    return () => {
      s.removeChannel(ch);
    };
  }, [reload]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">Refeições</p>
          <h1 className="text-3xl font-bold tracking-tight">{tab === "pratos" ? "Os nossos pratos" : "O que se come esta semana"}</h1>
        </div>
        <div className="seg w-full max-w-xs" role="group" aria-label="Semana ou pratos">
          <button type="button" aria-pressed={tab === "semana"} onClick={() => go("semana")}>
            🗓️ Semana
          </button>
          <button type="button" aria-pressed={tab === "pratos"} onClick={() => go("pratos")}>
            🍲 Pratos
          </button>
        </div>
      </div>

      {error ? (
        <ErrorCard message={/casa_(meals|dishes)/.test(error) ? "As Refeições ainda não estão ativas na base de dados (falta a migração casa_meals)." : error} />
      ) : !data ? (
        <Skeleton className="h-96" />
      ) : tab === "pratos" ? (
        <DishesView dishes={data.dishes} plan={data.plan} onChange={reload} />
      ) : (
        <WeekView start={start} dishes={data.dishes} plan={data.plan} events={data.events} onWeek={(s) => go("semana", s)} onChange={reload} />
      )}
    </div>
  );
}

/* ───────────────────────── semana ───────────────────────── */

type SlotRef = { day: string; slot: Slot };

function WeekView({
  start,
  dishes,
  plan,
  events,
  onWeek,
  onChange,
}: {
  start: string;
  dishes: Dish[];
  plan: Meal[];
  events: Parameters<typeof busyMap>[0];
  onWeek: (s: string) => void;
  onChange: () => void;
}) {
  const { users } = useHousehold();
  const today = todayIso();
  const days = weekDays(start);
  const end = days[6];
  const byId = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes]);
  const at = (d: string, s: Slot) => plan.find((m) => m.day === d && m.slot === s);
  const week = plan.filter((m) => m.day >= start && m.day <= end);
  const busy = useMemo(() => busyMap(events, start, addDays(end, 1)), [events, start, end]);
  const [edit, setEdit] = useState<SlotRef | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const kinds = kindCount(week, byId);
  const cooked = week.filter((m) => m.status === "casa").length;
  const hints = balanceHints(kinds, cooked);
  const isThisWeek = start === weekStart(today);
  const tomorrow = addDays(today, 1);
  const prepTomorrow = SLOTS.map((s) => at(tomorrow, s)).filter((m): m is Meal => !!m && m.status === "casa" && !!m.dishId && !!byId.get(m.dishId)?.prepAhead);
  const empty = days.flatMap((d) => SLOTS.map((s) => [d, s] as const)).filter(([d, s]) => d >= today && !at(d, s)).length;

  return (
    <div className="space-y-4">
      {/* semana */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" className="icon-btn" aria-label="Semana anterior" onClick={() => onWeek(addDays(start, -7))}>
            ‹
          </button>
          <p className="min-w-[9.5rem] text-center font-semibold">
            {dayMonth(start)} – {dayMonth(end)}
          </p>
          <button type="button" className="icon-btn" aria-label="Semana seguinte" onClick={() => onWeek(addDays(start, 7))}>
            ›
          </button>
          {!isThisWeek && (
            <button type="button" className="chip hover:text-ink" onClick={() => onWeek(weekStart(today))}>
              Esta semana
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost !px-3 !py-2 text-sm" onClick={() => setShopOpen(true)}>
            🛒 Compras
          </button>
          <button type="button" className="btn !px-3 !py-2 text-sm" disabled={end < today} onClick={() => setPlanOpen(true)}>
            ✨ Planear por mim
          </button>
        </div>
      </div>

      {/* hoje e amanhã */}
      {isThisWeek && (
        <section className="card p-5">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Hoje</p>
          <div className="grid grid-cols-2 gap-3">
            {SLOTS.map((s) => {
              const l = mealLabel(at(today, s), byId);
              return (
                <button key={s} type="button" onClick={() => setEdit({ day: today, slot: s })} className="rounded-2xl bg-soft/70 p-3 text-left transition hover:bg-soft">
                  <span className="block text-xs font-semibold text-muted">{SLOT_LABEL[s]}</span>
                  <span className="mt-0.5 block font-bold leading-snug">{l ? `${l.emoji} ${l.text}` : <span className="text-muted">Por decidir</span>}</span>
                </button>
              );
            })}
          </div>
          {prepTomorrow.map((m) => (
            <p key={m.id} className="mt-3 rounded-2xl bg-[#e5a23a]/15 p-3 text-sm text-[#b5741a]">
              🧊 Amanhã ao {SLOT_LABEL[m.slot].toLowerCase()} há <b>{byId.get(m.dishId!)!.name}</b>: tirar do congelador ou preparar hoje.
            </p>
          ))}
        </section>
      )}

      {/* equilíbrio */}
      {cooked > 0 && (
        <section className="card p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted">Esta semana</span>
            {(Object.keys(KIND) as DishKind[])
              .filter((k) => kinds[k] || k !== "outro")
              .map((k) => (
                <span key={k} className="chip" style={{ background: `color-mix(in srgb, ${KIND[k].color} 14%, transparent)`, color: "var(--ink)" }}>
                  {KIND[k].emoji} {KIND[k].label} <b className="tnum">{kinds[k]}</b>
                </span>
              ))}
            <span className="chip">
              ♻️ Sobras <b className="tnum">{week.filter((m) => m.status === "sobras").length}</b>
            </span>
          </div>
          {hints.map((h) => (
            <p key={h} className="mt-2 text-sm text-muted">
              {h}
            </p>
          ))}
        </section>
      )}

      {/* dias */}
      <div className="space-y-2.5">
        {isThisWeek && days[0] < today && (
          <button type="button" className="w-full rounded-2xl border border-dashed border-line py-2 text-sm font-semibold text-muted hover:text-ink" onClick={() => setShowPast(!showPast)}>
            {showPast ? "Esconder os dias que já passaram" : `Ver os dias que já passaram (${diffDays(days[0], today)})`}
          </button>
        )}
        {days.filter((d) => !isThisWeek || showPast || d >= today).map((d) => {
          const past = d < today;
          const hol = holiday(d);
          return (
            <section key={d} className={`card p-3 ${d === today ? "ring-2 ring-accent/40" : ""} ${past ? "opacity-60" : ""}`}>
              <div className="mb-2 flex items-baseline gap-2 px-1">
                <p className="font-bold capitalize">{weekdayShort(d)}</p>
                <p className="text-sm text-muted">{dayMonth(d)}</p>
                {d === today && <span className="chip !bg-accent-soft !py-0.5 !text-accent">hoje</span>}
                {hol && <span className="truncate text-xs text-muted">🎉 {hol}</span>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SLOTS.map((s) => (
                  <SlotTile key={s} meal={at(d, s)} byId={byId} busy={busy.get(key(d, s))} slot={s} users={users} onClick={() => setEdit({ day: d, slot: s })} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {empty > 0 && end >= today && (
        <p className="px-1 text-center text-xs text-muted">
          {empty} {empty === 1 ? "refeição por planear" : "refeições por planear"} até domingo. O <b>✨ Planear por mim</b> preenche-as e não mexe no que já está decidido.
        </p>
      )}

      {edit && (
        <SlotModal
          key={key(edit.day, edit.slot)}
          at={edit}
          dishes={dishes}
          plan={plan}
          busy={busy.get(key(edit.day, edit.slot))}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            onChange();
          }}
        />
      )}
      {planOpen && (
        <PlanModal
          days={days}
          dishes={dishes}
          plan={plan}
          busy={busy}
          onClose={() => setPlanOpen(false)}
          onSaved={() => {
            setPlanOpen(false);
            onChange();
          }}
        />
      )}
      {shopOpen && <ShopModal from={start < today ? today : start} to={end} dishes={dishes} plan={plan} onClose={() => setShopOpen(false)} />}
    </div>
  );
}

function SlotTile({
  meal,
  byId,
  busy,
  slot,
  users,
  onClick,
}: {
  meal?: Meal;
  byId: Map<string, Dish>;
  busy?: string;
  slot: Slot;
  users: ReturnType<typeof useHousehold>["users"];
  onClick: () => void;
}) {
  const l = mealLabel(meal, byId);
  const dish = meal?.dishId ? byId.get(meal.dishId) : undefined;
  if (!l)
    return (
      <button type="button" onClick={onClick} className="flex min-h-[4.25rem] flex-col justify-center rounded-2xl border border-dashed border-line px-3 py-2 text-left text-sm text-muted transition hover:border-accent/50 hover:text-ink">
        <span className="font-semibold">+ {SLOT_LABEL[slot]}</span>
        {busy && <span className="truncate text-[11px]">⏰ {busy}</span>}
      </button>
    );
  const color = meal?.status === "casa" && dish ? KIND[dish.kind].color : "var(--muted)";
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[4.25rem] flex-col justify-between rounded-2xl border border-line px-3 py-2 text-left transition hover:bg-soft/60"
      style={{ borderLeft: `4px solid ${color}` }}
    >
      <span className="text-[11px] font-semibold text-muted">{SLOT_LABEL[slot]}</span>
      <span className="line-clamp-2 text-sm font-semibold leading-snug">
        {l.emoji} {l.text}
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
        {meal?.status === "casa" && dish?.effort === "rapido" && <span>⚡ rápido</span>}
        {meal?.status === "casa" && dish?.prepAhead && <span>🧊 véspera</span>}
        {meal?.status === "casa" && dish && dish.serves >= 2 && <span>×{dish.serves}</span>}
        {busy && <span className="truncate">⏰</span>}
        {meal?.cook && (
          <span className="ml-auto">
            <Avatar name={users[meal.cook].name} color={users[meal.cook].color} size="xs" />
          </span>
        )}
      </span>
    </button>
  );
}

/* ───────────────────────── refeição ───────────────────────── */

function SlotModal({
  at,
  dishes,
  plan,
  busy,
  onClose,
  onSaved,
}: {
  at: SlotRef;
  dishes: Dish[];
  plan: Meal[];
  busy?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { users } = useHousehold();
  // pratos criados aqui aparecem logo, antes de o recarregar os trazer
  const [created, setCreated] = useState<Dish[]>([]);
  const all = useMemo(() => [...dishes, ...created.filter((c) => !dishes.some((d) => d.id === c.id))], [dishes, created]);
  const byId = useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);
  const cur = plan.find((m) => m.day === at.day && m.slot === at.slot);
  const [status, setStatus] = useState<MealStatus>(cur?.status ?? "casa");
  const [dishId, setDishId] = useState<string | null>(cur?.dishId ?? null);
  const [title, setTitle] = useState(cur?.title ?? "");
  const [cook, setCook] = useState<UserId | null>(cur?.cook ?? null);
  const [note, setNote] = useState(cur?.note ?? "");
  const [q, setQ] = useState("");
  const [busyBtn, setBusyBtn] = useState(false);
  const [newKind, setNewKind] = useState<DishKind>("carne");
  const [newEffort, setNewEffort] = useState<Effort>("medio");
  const [newServes, setNewServes] = useState(1);

  const [nd, ns] = nextSlot(at.day, at.slot);
  const nextTaken = plan.some((m) => m.day === nd && m.slot === ns && !(cur && m.id === cur.id));
  const dish = dishId ? byId.get(dishId) : undefined;
  const [leftovers, setLeftovers] = useState(true);
  const offerLeftovers = status === "casa" && !!dish && dish.serves >= 2 && !nextTaken;

  const sugg = useMemo(
    () => suggest({ dishes, day: at.day, slot: at.slot, plan, history: plan, busy }).slice(0, 6),
    [dishes, at.day, at.slot, plan, busy],
  );
  const last = useMemo(() => lastCooked(plan, at.day), [plan, at.day]);
  const found = q.trim() ? all.filter((d) => d.name.toLowerCase().includes(q.trim().toLowerCase())) : [];
  const exact = all.some((d) => d.name.trim().toLowerCase() === q.trim().toLowerCase());

  // sobras: os pratos cozinhados nas refeições anteriores (até 3 dias)
  const leftoverOptions = useMemo(() => {
    const out: { dish: Dish; when: string }[] = [];
    let [d, s] = prevSlot(at.day, at.slot);
    for (let i = 0; i < 6; i++) {
      const m = plan.find((x) => x.day === d && x.slot === s && x.status === "casa" && x.dishId);
      if (m && byId.get(m.dishId!) && !out.some((o) => o.dish.id === m.dishId)) out.push({ dish: byId.get(m.dishId!)!, when: `${SLOT_LABEL[s].toLowerCase()} de ${d === at.day ? "hoje" : weekdayShort(d)}` });
      [d, s] = prevSlot(d, s);
    }
    return out;
  }, [plan, at.day, at.slot, byId]);

  async function createDish() {
    setBusyBtn(true);
    try {
      const d = await meals.addDish({ name: q.trim(), emoji: KIND[newKind].emoji, kind: newKind, effort: newEffort, serves: newServes, prepAhead: false, ingredients: [], notes: null, favorite: false });
      setCreated((c) => [...c, d]);
      setDishId(d.id);
      setQ("");
      toast(`«${d.name}» guardado nos pratos. Os ingredientes acrescentam-se em Pratos.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusyBtn(false);
    }
  }

  async function save() {
    if (status === "casa" && !dishId && !title.trim()) return toast("Escolhe um prato", "err");
    if (status === "sobras" && !dishId && !title.trim()) return toast("Sobras de quê?", "err");
    setBusyBtn(true);
    try {
      const m: MealInput = {
        day: at.day,
        slot: at.slot,
        status,
        dishId: status === "casa" || status === "sobras" ? dishId : null,
        title: status === "casa" && dishId ? null : title,
        cook: status === "casa" ? cook : null,
        note,
      };
      const list = [m];
      if (offerLeftovers && leftovers) list.push({ day: nd, slot: ns, status: "sobras", dishId, title: null, cook: null, note: null });
      await meals.setMany(list);
      if (list.length > 1) toast(`♻️ Sobras para o ${SLOT_LABEL[ns].toLowerCase()} de ${nd === at.day ? "hoje" : weekdayShort(nd)}`);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusyBtn(false);
    }
  }

  const pick = (id: string) => {
    setDishId(id);
    setQ("");
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${SLOT_LABEL[at.slot]} · ${at.day === todayIso() ? "hoje" : `${weekdayShort(at.day)}, ${dayMonth(at.day)}`}`}
      footer={
        <div className={`grid gap-2.5 ${cur ? "grid-cols-2" : ""}`}>
          {cur && (
            <ConfirmButton
              className="btn btn-ghost-danger"
              title="Limpar esta refeição?"
              message="Fica por planear."
              confirmLabel="Limpar"
              action={async () => {
                await meals.clear(at.day, at.slot);
                onSaved();
              }}
            >
              Limpar
            </ConfirmButton>
          )}
          <button type="button" className="btn" disabled={busyBtn} onClick={save}>
            {busyBtn ? "Um momento…" : "Guardar"}
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <div className="seg w-full text-sm">
          {(Object.keys(STATUS) as MealStatus[]).map((k) => (
            <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)} className="!flex-col !gap-0.5 !px-1 !py-2 !text-xs">
              <span className="text-lg leading-none">{STATUS[k].emoji}</span>
              {STATUS[k].label}
            </button>
          ))}
        </div>
        {busy && <p className="rounded-2xl bg-soft p-3 text-sm">⏰ Na agenda: <b>{busy}</b>. As sugestões dão prioridade a pratos rápidos.</p>}

        {status === "casa" && (
          <>
            {dish && (
              <div className="flex items-center gap-3 rounded-2xl border border-accent bg-accent-soft p-3">
                <span className="text-2xl">{dish.emoji}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{dish.name}</p>
                  <p className="text-xs text-muted">
                    {KIND[dish.kind].label} · {EFFORT[dish.effort].label.toLowerCase()} ({EFFORT[dish.effort].hint})
                    {dish.serves >= 2 ? ` · rende ${dish.serves} refeições` : ""}
                  </p>
                </div>
                <button type="button" className="icon-btn" aria-label="Trocar de prato" onClick={() => setDishId(null)}>
                  ✕
                </button>
              </div>
            )}
            {dish?.prepAhead && (
              <p className="rounded-2xl bg-[#e5a23a]/15 p-3 text-sm text-[#b5741a]">
                🧊 Precisa de preparação na véspera{at.day <= todayIso() ? ": já é tarde para hoje, a não ser que já esteja tratado." : ". O sino lembra no dia anterior."}
              </p>
            )}
            {offerLeftovers && (
              <label className="flex items-center gap-3 rounded-2xl border border-line p-3 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={leftovers} onChange={(e) => setLeftovers(e.target.checked)} />
                <span>
                  ♻️ Guardar sobras para o <b>{SLOT_LABEL[ns].toLowerCase()}</b> de {nd === at.day ? "hoje" : weekdayShort(nd)}
                </span>
              </label>
            )}

            {!dish && (
              <>
                <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar ou escrever um prato novo…" />
                {q.trim() ? (
                  <div className="space-y-1.5">
                    {found.slice(0, 8).map((d) => (
                      <DishOption key={d.id} d={d} sub={lastLabel(last.get(d.id), at.day)} onClick={() => pick(d.id)} />
                    ))}
                    {!exact && (
                      <div className="space-y-2.5 rounded-2xl border border-dashed border-line p-3">
                        <p className="text-sm">
                          Novo prato: <b>{q.trim()}</b>
                        </p>
                        <div className="seg text-xs">
                          {(["carne", "peixe", "vegetariano", "outro"] as DishKind[]).map((k) => (
                            <button key={k} type="button" aria-pressed={newKind === k} onClick={() => setNewKind(k)} className="!px-1">
                              {KIND[k].emoji} {KIND[k].label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="seg text-xs">
                            {(Object.keys(EFFORT) as Effort[]).map((k) => (
                              <button key={k} type="button" aria-pressed={newEffort === k} onClick={() => setNewEffort(k)} className="!px-1">
                                {EFFORT[k].label}
                              </button>
                            ))}
                          </div>
                          <div className="seg text-xs">
                            {[1, 2].map((n) => (
                              <button key={n} type="button" aria-pressed={newServes === n} onClick={() => setNewServes(n)} className="!px-1">
                                {n === 1 ? "1 refeição" : "Dá sobras"}
                              </button>
                            ))}
                          </div>
                        </div>
                        <button type="button" className="btn btn-ghost w-full !py-2 text-sm" disabled={busyBtn} onClick={createDish}>
                          + Criar e escolher
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <p className="label">Sugestões</p>
                    <div className="space-y-1.5">
                      {sugg.map((s) => (
                        <DishOption
                          key={s.dish.id}
                          d={s.dish}
                          sub={[s.reasons[0], lastLabel(last.get(s.dish.id), at.day)].filter(Boolean).join(" · ")}
                          onClick={() => pick(s.dish.id)}
                        />
                      ))}
                      {!dishes.length && <p className="text-sm text-muted">Ainda não há pratos: escreve o nome de um em cima.</p>}
                    </div>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="label">Quem cozinha</label>
              <div className="seg w-full text-sm">
                {(["a", "b"] as UserId[]).map((u) => (
                  <button key={u} type="button" aria-pressed={cook === u} onClick={() => setCook(cook === u ? null : u)}>
                    <Avatar name={users[u].name} color={users[u].color} size="xs" /> {users[u].name}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {status === "sobras" && (
          <div>
            <label className="label">Sobras de</label>
            {leftoverOptions.length ? (
              <div className="space-y-1.5">
                {leftoverOptions.map((o) => (
                  <DishOption key={o.dish.id} d={o.dish} sub={o.when} selected={dishId === o.dish.id} onClick={() => setDishId(dishId === o.dish.id ? null : o.dish.id)} />
                ))}
              </div>
            ) : (
              <p className="mb-2 text-sm text-muted">Não há nada cozinhado nas refeições anteriores.</p>
            )}
            {!dishId && <input className="input mt-2" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ou escreve (ex.: sopa do congelador)" />}
          </div>
        )}

        {(status === "fora" || status === "takeaway") && (
          <div>
            <label className="label">{status === "fora" ? "Onde" : "O quê"}</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={status === "fora" ? "Casa dos avós, restaurante…" : "Sushi, pizza…"} />
          </div>
        )}

        <div>
          <label className="label">Notas (opcional)</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex.: fazer a dobrar, sem picante para os miúdos" />
        </div>
      </div>
    </Modal>
  );
}

const lastLabel = (lastDay: string | undefined, ref: string) => {
  if (!lastDay) return "nunca registado";
  const n = diffDays(lastDay, ref);
  return n <= 0 ? "hoje" : n === 1 ? "ontem" : n < 14 ? `há ${n} dias` : `há ${Math.round(n / 7)} semanas`;
};

function DishOption({ d, sub, onClick, selected }: { d: Dish; sub?: string; onClick: () => void; selected?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition hover:bg-soft/60 ${selected ? "border-accent bg-accent-soft" : "border-line"}`}
    >
      <span className="text-xl">{d.emoji}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {d.name}
          {d.favorite && " ⭐"}
        </span>
        {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
      </span>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: KIND[d.kind].color }} title={KIND[d.kind].label} />
    </button>
  );
}

/* ───────────────────────── planear por mim ───────────────────────── */

const LUNCH_KEY = "homi-meals-lunches";

function PlanModal({
  days,
  dishes,
  plan,
  busy,
  onClose,
  onSaved,
}: {
  days: string[];
  dishes: Dish[];
  plan: Meal[];
  busy: Map<string, string>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const byId = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes]);
  const [lunches, setLunches] = useState<LunchMode>(() => {
    try {
      return (localStorage.getItem(LUNCH_KEY) as LunchMode) || "fimdesemana";
    } catch {
      return "fimdesemana";
    }
  });
  const [dinners, setDinners] = useState(true);
  const [seed, setSeed] = useState(0);
  const [saving, setSaving] = useState(false);
  const proposal = useMemo(
    () => autoPlan({ dishes, days, existing: plan, history: plan, busy, lunches, dinners }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dishes, days, plan, busy, lunches, dinners, seed],
  );
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const chosen = proposal.filter((m) => !skip.has(key(m.day, m.slot)));

  async function apply() {
    setSaving(true);
    try {
      localStorage.setItem(LUNCH_KEY, lunches);
      // uma sobra cuja refeição de origem foi tirada também sai
      const keep = chosen.filter((m) => m.status !== "sobras" || chosen.some((o) => o.status === "casa" && o.dishId === m.dishId && key(...nextSlot(o.day, o.slot)) === key(m.day, m.slot)));
      await meals.setMany(keep);
      toast(`✨ ${keep.length} ${keep.length === 1 ? "refeição planeada" : "refeições planeadas"}`);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="✨ Planear por mim"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setSkip(new Set());
              setSeed(seed + 1);
            }}
          >
            🔀 Outra proposta
          </button>
          <button type="button" className="btn" disabled={saving || !chosen.length} onClick={apply}>
            {saving ? "Um momento…" : `Aplicar (${chosen.length})`}
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <p className="text-sm text-muted">
          Preenche as refeições vazias a partir de hoje e não mexe nas que já estão decididas. Evita repetir pratos da semana e das últimas semanas, procura ter peixe 2 a 3 vezes, alterna a proteína, põe pratos rápidos nos dias com compromissos na agenda e deixa os demorados para o fim de semana. Pratos que rendem 2 deixam sobras na refeição seguinte.
        </p>
        <div>
          <label className="label">Almoços</label>
          <div className="seg w-full text-sm">
            {(
              [
                ["todos", "Todos os dias"],
                ["fimdesemana", "Só fim de semana"],
                ["nenhum", "Não"],
              ] as [LunchMode, string][]
            ).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={lunches === k} onClick={() => setLunches(k)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">Jantares</label>
          <div className="seg w-full text-sm">
            <button type="button" aria-pressed={dinners} onClick={() => setDinners(true)}>
              Todos os dias
            </button>
            <button type="button" aria-pressed={!dinners} onClick={() => setDinners(false)}>
              Não
            </button>
          </div>
        </div>

        {!dishes.length ? (
          <p className="rounded-2xl bg-soft p-4 text-sm text-muted">Primeiro é preciso ter pratos (separador Pratos).</p>
        ) : !proposal.length ? (
          <p className="rounded-2xl bg-soft p-4 text-sm text-muted">Não há refeições vazias para planear com estas opções. 🎉</p>
        ) : (
          <div>
            <p className="label">Proposta · toca para tirar</p>
            <ul className="space-y-1.5">
              {proposal.map((m) => {
                const k = key(m.day, m.slot);
                const off = skip.has(k);
                const d = byId.get(m.dishId!)!;
                const b = busy.get(k);
                return (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => {
                        const n = new Set(skip);
                        if (off) n.delete(k);
                        else n.add(k);
                        setSkip(n);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl border border-line px-3 py-2 text-left transition ${off ? "opacity-40 line-through" : "hover:bg-soft/60"}`}
                    >
                      <span className="w-14 shrink-0 text-xs font-semibold leading-tight text-muted">
                        <span className="block capitalize">{weekdayShort(m.day)}</span>
                        {SLOT_LABEL[m.slot].toLowerCase()}
                      </span>
                      <span className="text-lg">{m.status === "sobras" ? "♻️" : d.emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{m.status === "sobras" ? `Sobras: ${d.name}` : d.name}</span>
                        {b && m.status === "casa" && <span className="block truncate text-[11px] text-muted">⏰ {b}</span>}
                      </span>
                      {m.status === "casa" && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: KIND[d.kind].color }} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ───────────────────────── lista de compras ───────────────────────── */

function ShopModal({ from, to, dishes, plan, onClose }: { from: string; to: string; dishes: Dish[]; plan: Meal[]; onClose: () => void }) {
  const toast = useToast();
  const items = useMemo(() => shoppingList(plan, dishes, from, to), [plan, dishes, from, to]);
  const listsQ = useAsync(() => db.lists(), []);
  const lists = listsQ.data ?? [];
  const defaultList = lists.find((l) => /compr|supermerc|mercearia/i.test(l.name));
  const [target, setTarget] = useState<string | null>(null);
  const listId = target ?? defaultList?.id ?? "novo";
  const current = lists.find((l) => l.id === listId);
  const already = (t: string) => !!current?.items.some((i) => !i.done && sameItem(i.text, t));
  const [off, setOff] = useState<Set<string>>(() => new Set(items.filter((i) => isPantry(i.text)).map((i) => i.text)));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const toAdd = items.filter((i) => !off.has(i.text) && !already(i.text));
  const noDishIngredients = plan.some((m) => m.status === "casa" && m.dishId && m.day >= from && m.day <= to && !dishes.find((d) => d.id === m.dishId)?.ingredients.length);

  async function add() {
    setSaving(true);
    try {
      const id = listId === "novo" ? await db.addList("Compras da semana", "🛒") : listId;
      await db.addItems(
        id,
        toAdd.map((i) => i.text),
      );
      toast(`🛒 ${toAdd.length} ${toAdd.length === 1 ? "item" : "itens"} na lista`);
      setDone(id);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="🛒 Compras para as refeições"
      footer={
        done ? (
          <Link href={`/listas/ver/?id=${done}`} className="btn w-full">
            Abrir a lista
          </Link>
        ) : (
          <button type="button" className="btn w-full" disabled={saving || !toAdd.length || listsQ.data === undefined} onClick={add}>
            {saving ? "Um momento…" : `Acrescentar ${toAdd.length} à lista`}
          </button>
        )
      }
    >
      <div className="space-y-4 pb-2">
        <p className="text-sm text-muted">
          Ingredientes dos pratos planeados de {longDay(from)} a {longDay(to)} (sem as sobras). Tira o que já há em casa.
        </p>
        {!done && (
          <div>
            <label className="label">Lista</label>
            <select className="input" value={listId} onChange={(e) => setTarget(e.target.value)}>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.emoji} {l.name}
                </option>
              ))}
              <option value="novo">🛒 Nova: Compras da semana</option>
            </select>
          </div>
        )}
        {!items.length ? (
          <p className="rounded-2xl bg-soft p-4 text-sm text-muted">Não há ingredientes: planeia refeições em casa ou acrescenta ingredientes aos pratos.</p>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {items.map((i) => {
              const inList = already(i.text);
              const on = !off.has(i.text) && !inList;
              return (
                <li key={i.text}>
                  <label className={`flex items-center gap-3 px-3 py-2.5 ${inList ? "opacity-50" : ""}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      disabled={inList || !!done}
                      checked={on}
                      onChange={() => {
                        const n = new Set(off);
                        if (n.has(i.text)) n.delete(i.text);
                        else n.add(i.text);
                        setOff(n);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold first-letter:uppercase">{i.text}</span>
                      <span className="block truncate text-[11px] text-muted">{inList ? "já está na lista" : `${isPantry(i.text) ? "costuma haver em casa · " : ""}${i.for.join(", ")}`}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {noDishIngredients && <p className="text-xs text-muted">Há pratos planeados sem ingredientes: acrescenta-os em Pratos para entrarem aqui.</p>}
      </div>
    </Modal>
  );
}

/* ───────────────────────── pratos ───────────────────────── */

function DishesView({ dishes, plan, onChange }: { dishes: Dish[]; plan: Meal[]; onChange: () => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<DishKind | "fav" | null>(null);
  const [edit, setEdit] = useState<Dish | "novo" | null>(null);
  const today = todayIso();
  const last = useMemo(() => lastCooked(plan, addDays(today, 1)), [plan, today]);
  const times = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of plan) if (x.status === "casa" && x.dishId && x.day <= today) m.set(x.dishId, (m.get(x.dishId) ?? 0) + 1);
    return m;
  }, [plan, today]);
  const shown = dishes
    .filter((d) => !q.trim() || d.name.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((d) => !kind || (kind === "fav" ? d.favorite : d.kind === kind));

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className="input flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar prato…" />
        <button type="button" className="btn shrink-0" onClick={() => setEdit("novo")}>
          <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Prato
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {([["fav", "⭐ Favoritos"], ...(["peixe", "carne", "vegetariano", "outro"] as DishKind[]).map((k) => [k, `${KIND[k].emoji} ${KIND[k].label}`])] as [DishKind | "fav", string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)} className={`chip ${kind === k ? "!border-accent !bg-accent-soft !text-accent" : ""}`}>
            {l}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="card p-5 text-sm text-muted">Nenhum prato{q || kind ? " com este filtro" : ""}.</p>
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {shown.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => setEdit(d)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-soft/60">
                <span className="text-2xl">{d.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {d.name}
                    {d.favorite && " ⭐"}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {[
                      KIND[d.kind].label,
                      EFFORT[d.effort].label.toLowerCase(),
                      d.serves >= 2 ? "dá sobras" : null,
                      d.prepAhead ? "🧊 véspera" : null,
                      d.ingredients.length ? `${d.ingredients.length} ingredientes` : "sem ingredientes",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {last.get(d.id) && (
                  <span className="shrink-0 text-right text-[11px] text-muted">
                    {lastLabel(last.get(d.id), today)}
                    {times.get(d.id) ? <span className="block">{times.get(d.id)}× em 10 sem.</span> : null}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <DishModal
          dish={edit === "novo" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            onChange();
          }}
        />
      )}
    </div>
  );
}

function DishModal({ dish, onClose, onSaved }: { dish: Dish | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(dish?.name ?? "");
  const [emoji, setEmoji] = useState(dish?.emoji ?? "🍽️");
  const [kind, setKind] = useState<DishKind>(dish?.kind ?? "carne");
  const [effort, setEffort] = useState<Effort>(dish?.effort ?? "medio");
  const [serves, setServes] = useState(dish?.serves ?? 1);
  const [prepAhead, setPrepAhead] = useState(dish?.prepAhead ?? false);
  const [ingredients, setIngredients] = useState((dish?.ingredients ?? []).join("\n"));
  const [notes, setNotes] = useState(dish?.notes ?? "");
  const [favorite, setFavorite] = useState(dish?.favorite ?? false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim()) return toast("Dá um nome ao prato", "err");
    setBusy(true);
    const d = { name, emoji, kind, effort, serves, prepAhead, ingredients: ingredients.split(/\n|,/), notes, favorite };
    try {
      if (dish) await meals.updateDish(dish.id, d);
      else await meals.addDish(d);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={dish ? "Editar prato" : "Novo prato"}
      footer={
        <div className={`grid gap-2.5 ${dish ? "grid-cols-2" : ""}`}>
          {dish && (
            <ConfirmButton
              className="btn btn-ghost-danger"
              message="As refeições já planeadas com este prato ficam com o nome, mas sem ingredientes nem sugestões."
              action={async () => {
                await meals.removeDish(dish);
                onSaved();
              }}
            >
              Apagar
            </ConfirmButton>
          )}
          <button type="button" className="btn" disabled={busy} onClick={save}>
            {busy ? "Um momento…" : "Guardar"}
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <div className="grid grid-cols-[4rem_1fr] gap-2.5">
          <div>
            <label className="label">Ícone</label>
            <input className="input text-center text-xl" value={emoji} maxLength={4} onChange={(e) => setEmoji(e.target.value)} />
          </div>
          <div>
            <label className="label">Nome</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Arroz de pato" />
          </div>
        </div>
        <div>
          <label className="label">Proteína</label>
          <div className="seg w-full text-sm">
            {(["carne", "peixe", "vegetariano", "outro"] as DishKind[]).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className="!px-1">
                {KIND[k].emoji} {KIND[k].label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label">Tempo</label>
            <div className="seg w-full text-xs">
              {(Object.keys(EFFORT) as Effort[]).map((k) => (
                <button key={k} type="button" aria-pressed={effort === k} onClick={() => setEffort(k)} className="!px-1" title={EFFORT[k].hint}>
                  {EFFORT[k].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="label">Rende</label>
            <div className="seg w-full text-xs">
              {[1, 2, 3].map((n) => (
                <button key={n} type="button" aria-pressed={serves === n} onClick={() => setServes(n)} className="!px-1">
                  {n} {n === 1 ? "refeição" : "ref."}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="flex items-center gap-3 rounded-2xl border border-line p-3 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={prepAhead} onChange={(e) => setPrepAhead(e.target.checked)} />
          <span>
            🧊 Precisa de véspera <span className="text-muted">(descongelar, demolhar, marinar): o sino lembra no dia anterior</span>
          </span>
        </label>
        <label className="flex items-center gap-3 rounded-2xl border border-line p-3 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
          <span>⭐ Favorito <span className="text-muted">(aparece mais nas sugestões)</span></span>
        </label>
        <div>
          <label className="label">Ingredientes para comprar</label>
          <textarea className="input min-h-[7rem]" value={ingredients} onChange={(e) => setIngredients(e.target.value)} placeholder={"um por linha\nfrango\nbatatas\nlimão"} />
          <p className="mt-1 text-[11px] text-muted">Só o que se compra para este prato (o sal e o azeite não precisam). Vão para a lista de compras.</p>
        </div>
        <div>
          <label className="label">Notas</label>
          <textarea className="input min-h-[4rem]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Receita, link, truques…" />
        </div>
      </div>
    </Modal>
  );
}
