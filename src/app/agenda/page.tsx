"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { db } from "@/lib/db";
import { useAsync } from "@/lib/useAsync";
import { supabaseBrowser } from "@/lib/supabase/client";
import { shiftMonth } from "@/lib/format";
import {
  BIRTHDAY,
  DEADLINE,
  KINDS,
  KIND_ORDER,
  REPEATS,
  addDays,
  bucket,
  countdown,
  day,
  dayMonth,
  diffDays,
  holiday,
  isBirthday,
  longDay,
  monthTitle,
  occurrences,
  onDay,
  todayIso,
  weekdayShort,
  whenLabel,
  type Occurrence,
} from "@/lib/agenda";
import { isKid, type EventKind, type EventRepeat, type EventWho, type FamilyEvent } from "@/lib/types";
import { useHousehold } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { ConfirmButton } from "@/components/DeleteButton";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const WEEKDAYS = ["S", "T", "Q", "Q", "S", "S", "D"];
const UPCOMING_DAYS = 90;
const REPEAT_LABEL = { none: "", weekly: "todas as semanas", monthly: "todos os meses", yearly: "todos os anos" } as const;

export default function AgendaPage() {
  return (
    <Suspense>
      <Agenda />
    </Suspense>
  );
}

function Agenda() {
  const router = useRouter();
  const params = useSearchParams();
  const today = todayIso();
  const sel = /^\d{4}-\d{2}-\d{2}$/.test(params.get("dia") ?? "") ? params.get("dia")! : today;
  const month = /^\d{4}-\d{2}$/.test(params.get("mes") ?? "") ? params.get("mes")! : sel.slice(0, 7);
  const [who, setWho] = useState<EventWho | "all">("all");
  const [editing, setEditing] = useState<FamilyEvent | null>(null);
  const [newDay, setNewDay] = useState<string | null>(null);

  const { data, error, reload } = useAsync(async () => {
    const [events, contracts] = await Promise.all([db.events(), db.contracts().catch(() => [])]);
    return { events, contracts };
  }, []);

  // tempo real: o que a outra pessoa marca aparece logo
  useEffect(() => {
    const s = supabaseBrowser();
    const ch = s
      .channel("casa-events")
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_events" }, () => reload())
      .subscribe();
    return () => {
      s.removeChannel(ch);
    };
  }, [reload]);

  const go = (q: { dia?: string; mes?: string }) => {
    const p = new URLSearchParams();
    if (q.dia) p.set("dia", q.dia);
    if (q.mes && q.mes !== (q.dia ?? today).slice(0, 7)) p.set("mes", q.mes);
    const s = p.toString();
    router.replace(s ? `/agenda/?${s}` : "/agenda/", { scroll: false });
  };

  const open = (o: Occurrence) => {
    if (o.href) router.push(o.href);
    else if (o.event) setEditing(o.event);
  };

  if (error)
    return (
      <ErrorCard
        message={/casa_events/.test(error) ? "A agenda ainda não está ativa na base de dados (falta a migração casa_events)." : error}
      />
    );

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">Agenda da família</p>
          <h1 className="text-3xl font-bold tracking-tight">O que vem aí</h1>
        </div>
        <button type="button" className="btn shrink-0" onClick={() => setNewDay(sel)}>
          <Icon name="plus" className="h-4 w-4" strokeWidth={2.6} /> Marcar
        </button>
      </div>

      <WhoFilter value={who} onChange={setWho} />

      {!data ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <Skeleton className="h-[26rem] lg:col-span-3" />
          <Skeleton className="h-[26rem] lg:col-span-2" />
        </div>
      ) : (
        <AgendaBody
          events={data.events}
          contracts={data.contracts}
          who={who}
          month={month}
          sel={sel}
          today={today}
          go={go}
          open={open}
          onAdd={setNewDay}
        />
      )}

      <EventModal
        event={editing}
        newDay={newDay}
        onClose={() => {
          setEditing(null);
          setNewDay(null);
        }}
        onSaved={reload}
      />
    </div>
  );
}

function AgendaBody({
  events,
  contracts,
  who,
  month,
  sel,
  today,
  go,
  open,
  onAdd,
}: {
  events: FamilyEvent[];
  contracts: Parameters<typeof occurrences>[1];
  who: EventWho | "all";
  month: string;
  sel: string;
  today: string;
  go: (q: { dia?: string; mes?: string }) => void;
  open: (o: Occurrence) => void;
  onAdd: (d: string) => void;
}) {
  // grelha de segunda a domingo, 6 semanas
  const first = `${month}-01`;
  const gridStart = addDays(first, -((day(first).getDay() + 6) % 7));
  const gridEnd = addDays(gridStart, 41);
  const monthOcc = useMemo(() => occurrences(events, contracts, gridStart, gridEnd, who), [events, contracts, gridStart, gridEnd, who]);
  const upcoming = useMemo(
    () => occurrences(events, contracts, today, addDays(today, UPCOMING_DAYS), who),
    [events, contracts, today, who],
  );
  const year = month.slice(0, 4);
  const yearOcc = useMemo(() => occurrences(events, contracts, `${year}-01-01`, `${year}-12-31`, who), [events, contracts, year, who]);
  const selOcc = sel >= gridStart && sel <= gridEnd ? onDay(monthOcc, sel) : occurrences(events, contracts, sel, sel, who);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <section className="card p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2 px-1">
            <h2 className="text-lg font-bold tracking-tight first-letter:uppercase">{monthTitle(month)}</h2>
            <div className="flex items-center gap-1.5">
              {month !== today.slice(0, 7) && (
                <button type="button" className="chip !py-1.5 hover:text-ink" onClick={() => go({ dia: today })}>
                  Hoje
                </button>
              )}
              <div className="inline-flex items-center gap-0.5 rounded-full border border-line bg-card p-1">
                <button type="button" className="icon-btn !h-8 !w-8" aria-label="Mês anterior" onClick={() => go({ dia: sel, mes: shiftMonth(month, -1) })}>
                  <Icon name="chevronLeft" className="h-4 w-4" strokeWidth={2.4} />
                </button>
                <button type="button" className="icon-btn !h-8 !w-8" aria-label="Mês seguinte" onClick={() => go({ dia: sel, mes: shiftMonth(month, 1) })}>
                  <Icon name="chevronRight" className="h-4 w-4" strokeWidth={2.4} />
                </button>
              </div>
            </div>
          </div>
          <MonthGrid occ={monthOcc} month={month} gridStart={gridStart} sel={sel} today={today} onPick={(d) => go({ dia: d, mes: month })} />
          <Legend occ={monthOcc} />
        </section>

        <DayPanel iso={sel} occ={selOcc} today={today} open={open} onAdd={onAdd} />
        <YearStrip year={year} occ={yearOcc} month={month} onPick={(m) => go({ dia: sel, mes: m })} />
      </div>

      <Upcoming occ={upcoming} today={today} open={open} onPick={(d) => go({ dia: d })} />
    </div>
  );
}

/* ---------- filtro "para quem" ---------- */
function WhoFilter({ value, onChange }: { value: EventWho | "all"; onChange: (w: EventWho | "all") => void }) {
  const { users, kids } = useHousehold();
  const opts: [EventWho | "all", string][] = [
    ["all", "Tudo"],
    ["a", users.a.name],
    ["b", users.b.name],
    ...(kids.length ? kids.map((k): [EventWho, string] => [k.slot, k.name]) : [["filhos", "Filhos"] as [EventWho, string]]),
  ];
  return (
    <div className="seg max-w-xl" role="group" aria-label="Mostrar a agenda de">
      {opts.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- calendário do mês ---------- */
function MonthGrid({
  occ,
  month,
  gridStart,
  sel,
  today,
  onPick,
}: {
  occ: Occurrence[];
  month: string;
  gridStart: string;
  sel: string;
  today: string;
  onPick: (d: string) => void;
}) {
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  // a última semana só aparece se tiver dias do mês
  const shown = days.slice(35, 42).some((d) => d.startsWith(month)) ? days : days.slice(0, 35);
  return (
    <div>
      <div className="mb-1 grid grid-cols-7 text-center text-[0.7rem] font-semibold uppercase tracking-wide text-muted">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className={i >= 5 ? "opacity-70" : ""}>
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-line bg-line">
        {shown.map((d, i) => {
          const list = onDay(occ, d);
          const inMonth = d.startsWith(month);
          const hol = holiday(d);
          const weekend = i % 7 >= 5;
          const n = list.length;
          const tint = n ? list[0].color : null;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              aria-label={`${longDay(d)}${n ? `, ${n} ${n === 1 ? "evento" : "eventos"}` : ""}${hol ? `, feriado: ${hol}` : ""}`}
              aria-pressed={d === sel}
              className={`relative flex min-h-[3.6rem] flex-col items-stretch gap-0.5 p-1 text-left transition sm:min-h-[5.6rem] sm:p-1.5 ${
                inMonth ? "" : "opacity-45"
              } ${d === sel ? "z-10 outline outline-2 -outline-offset-2 outline-ink" : "hover:brightness-[0.97]"}`}
              style={{
                background: tint
                  ? `color-mix(in srgb, ${tint} ${Math.min(8 + n * 5, 24)}%, var(--card))`
                  : weekend
                    ? "color-mix(in srgb, var(--soft) 60%, var(--card))"
                    : "var(--card)",
              }}
            >
              <span className="flex items-center justify-between gap-1">
                <span
                  className={`tnum grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs font-bold ${
                    d === today ? "bg-accent text-white" : hol ? "text-danger" : ""
                  }`}
                >
                  {Number(d.slice(8))}
                </span>
                {hol && <span className="hidden truncate text-[0.6rem] font-semibold text-danger sm:block">{hol}</span>}
              </span>
              <span className="flex flex-col gap-[3px]">
                {list.slice(0, 3).map((o) => {
                  const startsHere = o.start === d || i % 7 === 0;
                  const endsHere = o.end === d || i % 7 === 6;
                  return (
                    <span
                      key={o.key}
                      className={`block h-1.5 truncate text-[0.62rem] font-semibold leading-none text-white sm:h-auto sm:px-1 sm:py-[3px] ${
                        startsHere ? "rounded-l-full sm:rounded-l-md" : "-ml-1 sm:-ml-1.5"
                      } ${endsHere ? "rounded-r-full sm:rounded-r-md" : "-mr-1 sm:-mr-1.5"}`}
                      style={{ background: o.color }}
                      title={o.title}
                    >
                      <span className="hidden sm:inline">{startsHere ? `${o.startTime ? `${o.startTime} ` : ""}${o.title}` : " "}</span>
                    </span>
                  );
                })}
                {n > 3 && <span className="text-[0.6rem] font-bold text-muted">+{n - 3}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Legend({ occ }: { occ: Occurrence[] }) {
  const used = new Set(occ.map((o) => o.color));
  const hasBday = occ.some((o) => o.event && isBirthday(o.event));
  const items = [...KIND_ORDER.map((k) => (k === "festa" && hasBday ? { ...KINDS[k], label: "Festas e aniversários" } : KINDS[k])), DEADLINE].filter((k) =>
    used.has(k.color),
  );
  if (!items.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 px-1">
      {items.map((k) => (
        <span key={k.label} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: k.color }} />
          {k.label}
        </span>
      ))}
    </div>
  );
}

/* ---------- dia escolhido ---------- */
function DayPanel({
  iso,
  occ,
  today,
  open,
  onAdd,
}: {
  iso: string;
  occ: Occurrence[];
  today: string;
  open: (o: Occurrence) => void;
  onAdd: (d: string) => void;
}) {
  const hol = holiday(iso);
  const rel = iso === today ? "Hoje" : iso === addDays(today, 1) ? "Amanhã" : iso === addDays(today, -1) ? "Ontem" : null;
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{rel ?? weekdayShort(iso)}</p>
          <h2 className="truncate text-lg font-bold first-letter:uppercase">{longDay(iso)}</h2>
          {hol && <p className="text-sm font-semibold text-danger">🇵🇹 Feriado: {hol}</p>}
        </div>
        <button type="button" onClick={() => onAdd(iso)} className="btn btn-ghost shrink-0 !px-3 !py-2 text-sm">
          <Icon name="plus" className="h-4 w-4" strokeWidth={2.4} /> Neste dia
        </button>
      </div>
      {occ.length === 0 ? (
        <p className="rounded-2xl bg-soft px-4 py-3 text-sm text-muted">Dia livre.</p>
      ) : (
        <div className="space-y-2">
          {occ.map((o) => (
            <OccRow key={o.key} o={o} onClick={() => open(o)} />
          ))}
        </div>
      )}
    </section>
  );
}

function WhoBadge({ who }: { who?: EventWho }) {
  const { users, kids } = useHousehold();
  if (!who) return null;
  if (who === "a" || who === "b") return <Avatar name={users[who].name} color={users[who].color} size="xs" />;
  if (isKid(who)) {
    const k = kids.find((x) => x.slot === who);
    return k ? (
      <span title={k.name}>
        <Avatar name={k.name} color={k.color} size="xs" />
      </span>
    ) : null;
  }
  return (
    <span className="text-sm" title={who === "filhos" ? "Filhos" : "Família"} aria-label={who === "filhos" ? "Filhos" : "Família"}>
      {who === "filhos" ? "🧒" : "👨‍👩‍👧"}
    </span>
  );
}

function OccRow({ o, onClick, meta }: { o: Occurrence; onClick: () => void; meta?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl border border-line p-3 text-left transition hover:-translate-y-0.5 hover:border-accent/40"
      style={{ background: `color-mix(in srgb, ${o.color} 7%, var(--card))` }}
    >
      <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: o.color }} />
      <span className="text-lg">{o.emoji}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{o.title}</span>
        <span className="block truncate text-xs text-muted">
          {whenLabel(o)}
          {o.location ? ` · ${o.location}` : ""}
          {meta ? ` · ${meta}` : ""}
        </span>
      </span>
      <WhoBadge who={o.who} />
    </button>
  );
}

/* ---------- próximos ---------- */
function Upcoming({
  occ,
  today,
  open,
  onPick,
}: {
  occ: Occurrence[];
  today: string;
  open: (o: Occurrence) => void;
  onPick: (d: string) => void;
}) {
  // ordena pelo dia em que "conta" (os que já estão a decorrer contam como hoje)
  // eventos que se repetem (natação, aulas…) só aparecem na próxima vez
  const seen = new Set<string>();
  const list = [...occ]
    .filter((o) => {
      if (!o.event || o.event.repeat === "none") return true;
      if (seen.has(o.event.id)) return false;
      seen.add(o.event.id);
      return true;
    })
    .sort((a, b) => (a.start < today ? today : a.start).localeCompare(b.start < today ? today : b.start) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  // feriados nos próximos dias, para planear pontes e férias
  const hols: { iso: string; name: string }[] = [];
  for (let i = 0; i <= UPCOMING_DAYS; i++) {
    const d = addDays(today, i);
    const h = holiday(d);
    if (h) hols.push({ iso: d, name: h });
  }
  const groups = new Map<string, { o?: Occurrence; hol?: { iso: string; name: string } }[]>();
  const rows = [
    ...list.map((o) => ({ at: o.start < today ? today : o.start, o })),
    ...hols.map((h) => ({ at: h.iso, hol: h })),
  ].sort((a, b) => a.at.localeCompare(b.at) || ("hol" in a ? -1 : 1));
  for (const r of rows) {
    const k = bucket(r.at, today);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }

  return (
    <section className="space-y-3 lg:sticky lg:top-20 lg:col-span-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-lg font-bold tracking-tight">Próximos</h2>
        <span className="text-xs text-muted">próximos {UPCOMING_DAYS} dias</span>
      </div>
      {list.length === 0 && (
        <div className="card p-6 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-2xl">🗓️</div>
          <p className="font-bold">Nada marcado</p>
          <p className="text-sm text-muted">Férias, consultas, festas da escola, aniversários… marca e aparece aqui para os dois.</p>
        </div>
      )}
      {[...groups.entries()].map(([g, items]) => (
        <div key={g} className="space-y-2">
          <p className="label px-1 !mb-0">{g}</p>
          {items.map((r) =>
            r.hol ? (
              <button
                key={`h:${r.hol.iso}`}
                type="button"
                onClick={() => onPick(r.hol!.iso)}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-xs font-semibold text-danger hover:bg-soft"
              >
                🇵🇹 {weekdayShort(r.hol.iso)}, {dayMonth(r.hol.iso)} · {r.hol.name}
                {bridge(r.hol.iso) && <span className="chip !py-0.5 !text-[0.65rem]">{bridge(r.hol.iso)}</span>}
              </button>
            ) : (
              <UpRow key={r.o!.key} o={r.o!} today={today} onClick={() => open(r.o!)} />
            ),
          )}
        </div>
      ))}
    </section>
  );
}

/** Feriado à terça ou quinta: dá ponte. */
function bridge(iso: string) {
  const dow = day(iso).getDay();
  if (dow === 2) return "ponte à segunda";
  if (dow === 4) return "ponte à sexta";
  if (dow === 0 || dow === 6) return null;
  return dow === 1 || dow === 5 ? "fim de semana longo" : null;
}

function UpRow({ o, today, onClick }: { o: Occurrence; today: string; onClick: () => void }) {
  const at = o.start < today ? today : o.start;
  const soon = diffDays(today, o.start) <= 1;
  return (
    <button
      type="button"
      onClick={onClick}
      className="card flex w-full items-center gap-3 p-3 text-left transition hover:-translate-y-0.5 hover:border-accent/40"
    >
      <span
        className="grid w-12 shrink-0 place-items-center rounded-xl py-1.5 text-white"
        style={{ background: `linear-gradient(150deg, ${o.color}, color-mix(in srgb, ${o.color} 70%, #000))` }}
      >
        <span className="text-[0.6rem] font-bold uppercase leading-none opacity-85">{weekdayShort(at)}</span>
        <span className="tnum text-lg font-extrabold leading-tight">{Number(at.slice(8))}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {o.emoji} {o.title}
        </span>
        <span className="block truncate text-xs text-muted">
          {whenLabel(o)}
          {o.event && o.event.repeat !== "none" && !isBirthday(o.event) ? ` · ${REPEAT_LABEL[o.event.repeat]}` : ""}
          {o.location ? ` · ${o.location}` : ""}
        </span>
        <span className={`mt-0.5 block text-[0.7rem] font-semibold ${soon ? "text-accent" : "text-muted"}`}>{countdown(o, today)}</span>
      </span>
      <WhoBadge who={o.who} />
    </button>
  );
}

/* ---------- o ano em vista ---------- */
function YearStrip({ year, occ, month, onPick }: { year: string; occ: Occurrence[]; month: string; onPick: (m: string) => void }) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const stats = months.map((m) => {
    const first = `${m}-01`;
    const nDays = new Date(Number(year), Number(m.slice(5)), 0).getDate();
    const byColor = new Map<string, number>();
    let busy = 0;
    for (let i = 0; i < nDays; i++) {
      const list = onDay(occ, addDays(first, i));
      if (list.length) busy++;
      for (const o of list) byColor.set(o.color, (byColor.get(o.color) ?? 0) + 1);
    }
    return { m, busy, nDays, byColor };
  });
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-bold">{year} em vista</h2>
        <span className="text-xs text-muted">dias ocupados por mês</span>
      </div>
      <div className="grid grid-cols-12 items-end gap-1.5">
        {stats.map((s) => {
          const total = [...s.byColor.values()].reduce((a, b) => a + b, 0);
          const h = Math.max(6, Math.round((s.busy / s.nDays) * 100));
          return (
            <button
              key={s.m}
              type="button"
              onClick={() => onPick(s.m)}
              className="group flex flex-col items-center gap-1"
              aria-label={`${monthTitle(s.m)}: ${s.busy} dias com eventos`}
            >
              <span className="flex h-20 w-full flex-col justify-end">
                <span
                  className={`flex w-full flex-col-reverse overflow-hidden rounded-md transition group-hover:opacity-80 ${s.busy ? "" : "bg-soft"}`}
                  style={{ height: `${h}%` }}
                >
                  {[...s.byColor.entries()].map(([c, n]) => (
                    <span key={c} style={{ background: c, height: `${(n / total) * 100}%` }} />
                  ))}
                </span>
              </span>
              <span className={`text-[0.65rem] font-bold uppercase ${s.m === month ? "text-accent" : "text-muted"}`}>
                {day(`${s.m}-01`).toLocaleDateString("pt-PT", { month: "narrow" })}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- marcar / editar ---------- */
/** Tipo no formulário: os tipos da base de dados + "aniversário" (festa anual, um só dia). */
type FormKind = EventKind | "aniversario";
const FORM_KINDS: FormKind[] = ["ferias", "saude", "escola", "aniversario", "festa", "trabalho", "casa", "outro"];
const formKindMeta = (k: FormKind) => (k === "aniversario" ? { ...BIRTHDAY, label: "Aniversário" } : KINDS[k]);

const PLACEHOLDER: Record<FormKind, string> = {
  ferias: "Ex.: Férias no Algarve",
  saude: "Ex.: Consulta pediatra, dentista…",
  escola: "Ex.: Festa de Natal da escola, reunião de pais…",
  aniversario: "De quem? Ex.: Avó Lurdes",
  festa: "Ex.: Jantar de anos do Rui, casamento…",
  trabalho: "Ex.: Viagem a Madrid",
  casa: "Ex.: Técnico da caldeira",
  outro: "O quê?",
};

/** Data por extenso, para não depender do formato do telemóvel (12/08 vs 08/12). */
function DateHint({ iso }: { iso: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const hol = holiday(iso);
  return (
    <span className="mt-1 block px-1 text-xs text-muted first-letter:uppercase">
      {longDay(iso)}
      {iso.slice(0, 4) !== todayIso().slice(0, 4) ? ` de ${iso.slice(0, 4)}` : ""}
      {hol ? <span className="text-danger"> · feriado</span> : null}
    </span>
  );
}

function EventModal({
  event,
  newDay,
  onClose,
  onSaved,
}: {
  event: FamilyEvent | null;
  newDay: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { users, kids } = useHousehold();
  const open = !!event || !!newDay;
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<FormKind>("outro");
  const [who, setWho] = useState<EventWho>("todos");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [multi, setMulti] = useState(false);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [repeat, setRepeat] = useState<EventRepeat>("none");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const d = event?.start ?? newDay ?? todayIso();
    setTitle(event?.title ?? "");
    setKind(event ? (isBirthday(event) ? "aniversario" : event.kind) : "outro");
    setWho(event?.who ?? "todos");
    setStart(d);
    setEnd(event?.end ?? d);
    setMulti(!!event && event.end > event.start);
    setAllDay(!event?.startTime);
    setStartTime(event?.startTime ?? "09:00");
    setEndTime(event?.endTime ?? "");
    setRepeat(event && !isBirthday(event) ? event.repeat : "none");
    setLocation(event?.location ?? "");
    setNotes(event?.notes ?? "");
  }, [open, event, newDay]);

  // o que cada tipo precisa: aniversário = um dia, o dia todo, todos os anos; férias = vários dias, o dia todo
  const bday = kind === "aniversario";
  const isTrip = kind === "ferias";
  const showMultiToggle = !bday && !isTrip;
  const showEnd = isTrip || (multi && !bday);
  const showTime = !bday && !isTrip;
  const timed = showTime && !allDay;
  const showRepeat = !bday && !isTrip;
  const endOk = !showEnd || (end !== "" && end >= start);
  const timeOk = !timed || !endTime || endTime > startTime;

  function pickKind(k: FormKind) {
    setKind(k);
    if (k === "ferias" && end <= start) setEnd(addDays(start, 6)); // uma semana, para ajustar
  }

  async function save() {
    if (!title.trim() || !start || !endOk || !timeOk || busy) return;
    setBusy(true);
    try {
      await db.saveEvent(
        {
          title: title.trim(),
          kind: bday ? "festa" : kind,
          who,
          start,
          end: showEnd ? end : start,
          startTime: timed ? startTime || undefined : undefined,
          endTime: timed ? endTime || undefined : undefined,
          repeat: bday ? "yearly" : showRepeat ? repeat : "none",
          location: location.trim() || undefined,
          notes: notes.trim() || undefined,
        },
        event?.id,
      );
      toast(event ? "Evento guardado" : "Marcado na agenda 🗓️");
      onSaved();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Não foi possível guardar", "err");
    } finally {
      setBusy(false);
    }
  }

  const whoOpts: [EventWho, string, string?][] = [
    ["todos", "👨‍👩‍👧 Família"],
    ["a", users.a.name, users.a.color],
    ["b", users.b.name, users.b.color],
    ...kids.map((k): [EventWho, string, string] => [k.slot, k.name, k.color]),
    ["filhos", kids.length ? `🧒 ${kids.map((k) => k.name).join(" e ")}` : "🧒 Filhos"],
  ];

  return (
    <Modal open={open} onClose={onClose} title={event ? "Editar evento" : "Marcar na agenda"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="space-y-4"
      >
        <div>
          <p className="label">Tipo</p>
          <div className="flex flex-wrap gap-1.5">
            {FORM_KINDS.map((k) => {
              const m = formKindMeta(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => pickKind(k)}
                  className="chip !px-3 !py-1.5 !text-sm transition"
                  style={
                    kind === k
                      ? { background: m.color, color: "#fff" }
                      : { background: `color-mix(in srgb, ${m.color} 12%, var(--card))`, color: "var(--ink)" }
                  }
                >
                  {m.emoji} {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="input"
          placeholder={PLACEHOLDER[kind]}
          aria-label={bday ? "De quem é o aniversário" : "O quê"}
        />

        <div>
          <p className="label">{bday ? "De quem" : "Para quem"}</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Para quem">
            {whoOpts.map(([k, l, c]) => (
              <button
                key={k}
                type="button"
                aria-pressed={who === k}
                onClick={() => setWho(k)}
                className={`chip !px-3 !py-1.5 !text-sm transition ${who === k ? "!bg-ink !text-bg" : "hover:text-ink"}`}
              >
                {c && <span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />}
                {l}
              </button>
            ))}
          </div>
          {bday && <p className="mt-1.5 px-1 text-xs text-muted">Para alguém de fora (avós, amigos), deixa em Família.</p>}
        </div>

        <div className={`grid gap-2.5 ${showEnd ? "grid-cols-2" : "grid-cols-1"}`}>
          <label className="min-w-0">
            <span className="label">{bday ? "Data de nascimento" : showEnd ? "De" : "Dia"}</span>
            <input
              type="date"
              value={start}
              onChange={(e) => {
                const v = e.target.value;
                // mantém a duração ao mudar o início
                if (showEnd && start && end && v) setEnd(addDays(v, Math.max(0, diffDays(start, end))));
                setStart(v);
              }}
              className="input"
              required
            />
            <DateHint iso={start} />
          </label>
          {showEnd && (
            <label className="min-w-0">
              <span className="label">Até</span>
              <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="input" required />
              <DateHint iso={end} />
            </label>
          )}
        </div>
        {bday && <p className="-mt-2 px-1 text-xs text-muted">Com o ano em que nasceu, a agenda mostra a idade que faz. Se não souberes, põe o deste ano.</p>}
        {showEnd && endOk && <p className="-mt-2 px-1 text-xs text-muted">{diffDays(start, end) + 1} dias</p>}
        {!endOk && <p className="-mt-2 px-1 text-xs font-semibold text-danger">O fim não pode ser antes do início.</p>}

        {(showMultiToggle || showTime) && (
          <div className="overflow-hidden rounded-2xl bg-soft">
            {showMultiToggle && (
              <label className="flex cursor-pointer items-center justify-between px-4 py-3">
                <span className="text-sm font-semibold">Vários dias</span>
                <input
                  type="checkbox"
                  checked={multi}
                  onChange={(e) => {
                    setMulti(e.target.checked);
                    if (e.target.checked && end <= start) setEnd(addDays(start, 1));
                  }}
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </label>
            )}
            {showTime && (
              <label className="flex cursor-pointer items-center justify-between border-t border-line/60 px-4 py-3 first:border-t-0">
                <span className="text-sm font-semibold">Tem hora marcada</span>
                <input type="checkbox" checked={!allDay} onChange={(e) => setAllDay(!e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
              </label>
            )}
          </div>
        )}
        {timed && (
          <div className="grid grid-cols-2 gap-2.5">
            <label>
              <span className="label">Às</span>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="input" required />
            </label>
            <label>
              <span className="label">Até (opcional)</span>
              <input type="time" value={endTime} min={startTime} onChange={(e) => setEndTime(e.target.value)} className="input" />
            </label>
          </div>
        )}
        {!timeOk && <p className="-mt-2 px-1 text-xs font-semibold text-danger">A hora de fim tem de ser depois da de início.</p>}

        {showRepeat && (
          <div>
            <p className="label">Repetir</p>
            <div className="seg" role="group" aria-label="Repetir">
              {REPEATS.map((r) => (
                <button key={r.key} type="button" aria-pressed={repeat === r.key} onClick={() => setRepeat(r.key)}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!bday && <input value={location} onChange={(e) => setLocation(e.target.value)} className="input" placeholder="Onde (opcional)" aria-label="Onde" />}
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="input min-h-[4.5rem]"
          placeholder={bday ? "Notas: ideias de prenda…" : "Notas: levar o boletim de vacinas, comprar prenda…"}
          aria-label="Notas"
        />

        <button className="btn w-full" disabled={!title.trim() || !start || !endOk || !timeOk || busy}>
          {busy ? "Um momento…" : event ? "Guardar" : "Marcar"}
        </button>
      </form>

      {event && (
        <>
          <div className="my-5 h-px bg-line" />
          <ConfirmButton
            title="Apagar evento?"
            message={event.repeat !== "none" ? "Apaga o evento e todas as repetições, para os dois." : "Sai da agenda para os dois. Não dá para desfazer."}
            action={async () => {
              await db.removeEvent(event.id);
              toast("Evento apagado");
              onSaved();
              onClose();
            }}
            className="btn btn-ghost-danger w-full"
          >
            <Icon name="trash" className="h-4 w-4" /> Apagar
          </ConfirmButton>
        </>
      )}
    </Modal>
  );
}
