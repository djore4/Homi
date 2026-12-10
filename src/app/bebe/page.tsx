"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ageLabel,
  ago,
  baby,
  BREAST_SIGNS,
  COLIC_HELPS,
  COLIC_INTENSITY,
  dayKey,
  daysOld,
  describe,
  durationS,
  feedSecs,
  fmtClock,
  fmtDur,
  fromLocalInput,
  hhmm,
  isBaby,
  KIND_META,
  lastSide,
  POO_COLORS,
  POO_TEXTURES,
  running,
  sideName,
  toLocalInput,
  type BabyKind,
  type BabyLog,
  type FeedData,
  type Kid,
  type Side,
} from "@/lib/baby";
import type { KidSlot } from "@/lib/types";
import { useAsync } from "@/lib/useAsync";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useHousehold } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { ConfirmButton } from "@/components/DeleteButton";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { SummaryModal } from "./Summary";
import type { PeriodKind } from "@/lib/babySummary";

const DAYS = 7;
const H = 3600_000;
const num = (s: string) => {
  const x = Number(String(s).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(x) ? x : NaN;
};

/** relógio: 1 s quando há cronómetros, senão 30 s */
function useNow(fast: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), fast ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [fast]);
  return now;
}

/** o bebé por defeito: o que nasceu mais recentemente, senão o último da lista */
function defaultKid(kids: Kid[]): Kid | undefined {
  const born = kids.filter((k) => k.birthDate).sort((a, b) => b.birthDate!.localeCompare(a.birthDate!));
  return born[0] ?? kids[kids.length - 1];
}

export default function Bebe() {
  return (
    <Suspense>
      <BebeInner />
    </Suspense>
  );
}

function BebeInner() {
  const kidsQ = useAsync(() => baby.kids(), []);
  const [slot, setSlot] = useState<KidSlot | null>(null);
  if (kidsQ.error) return <ErrorCard message={kidsQ.error} />;
  if (!kidsQ.data) return <Skeleton className="h-96" />;
  const kids = kidsQ.data.filter((k) => isBaby(k));
  if (!kids.length)
    return <ErrorCard message="Não há nenhum bebé: os filhos com 3 anos ou mais não aparecem aqui (tabela casa_kids)." />;
  const kid = kids.find((k) => k.slot === slot) ?? defaultKid(kids)!;
  return <BabyPage key={kid.slot} kid={kid} kids={kids} onPick={setSlot} onKidsChange={kidsQ.reload} />;
}

type FormState = { kind: BabyKind; log?: BabyLog; justEnded?: boolean } | null;
type Filter = "all" | "feed" | "diaper" | "sleep" | "other";

function BabyPage({ kid, kids, onPick, onKidsChange }: { kid: Kid; kids: Kid[]; onPick: (s: KidSlot) => void; onKidsChange: () => void }) {
  const toast = useToast();
  const { users } = useHousehold();
  const since = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (DAYS + 1));
    return d.toISOString();
  }, []);
  const { data, error, reload } = useAsync(() => baby.logs(kid.slot, since), [kid.slot, since]);
  const growthQ = useAsync(() => baby.growth(kid.slot), [kid.slot]);
  const [form, setForm] = useState<FormState>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [more, setMore] = useState(false);
  const [birthOpen, setBirthOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // resumo do dia/semana/mês: abre pelo botão ou pelo aviso do sino (?resumo=semana&p=AAAA-MM-DD)
  const params = useSearchParams();
  // abrir/fechar é estado local: o router.replace do Next levava a página para o topo
  const resumo = params.get("resumo");
  const resumoP = params.get("p");
  const [summary, setSummary] = useState<{ kind: PeriodKind; key: string | null } | null>(null);
  useEffect(() => {
    if (resumo === "dia" || resumo === "semana" || resumo === "mes") setSummary({ kind: resumo, key: resumoP });
  }, [resumo, resumoP]);
  const openSummary = (kind: PeriodKind) => setSummary({ kind, key: null });
  const closeSummary = useCallback(() => {
    setSummary(null);
    // tira o ?resumo= que veio do sino, sem navegação (o mesmo aviso volta a abrir se for tocado)
    if (new URLSearchParams(window.location.search).has("resumo")) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  useEffect(() => {
    const s = supabaseBrowser();
    const ch = s
      .channel(`casa-baby-${kid.slot}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_baby_log" }, () => {
        reload();
        growthQ.reload();
      })
      .subscribe();
    return () => {
      s.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kid.slot, reload]);

  const logs = useMemo(() => data ?? [], [data]);
  const liveFeed = logs.find((l) => l.kind === "feed" && running(l));
  const liveSleep = logs.find((l) => l.kind === "sleep" && running(l));
  const liveColic = logs.find((l) => l.kind === "colic" && running(l));
  const now = useNow(!!(liveFeed || liveSleep || liveColic));

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try {
      await fn();
      if (ok) toast(ok);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    }
  }

  /* ── cronómetro da mamada ── */
  const startFeed = (side: Side) => {
    const t = new Date().toISOString();
    return run(() => baby.add({ kid: kid.slot, kind: "feed", at: t, endAt: null, data: { left_s: 0, right_s: 0, cur: side, cur_since: t }, note: null }));
  };
  const settle = (l: BabyLog, next: Side | null): FeedData => {
    const s = feedSecs(l);
    return { ...l.data, left_s: Math.round(s.L), right_s: Math.round(s.R), cur: next, cur_since: next ? new Date().toISOString() : null };
  };
  const switchFeed = (l: BabyLog, side: Side | null) => run(() => baby.update(l.id, { data: settle(l, side) }));
  const stopFeed = async (l: BabyLog) => {
    const d = settle(l, null);
    const endAt = new Date().toISOString();
    await run(() => baby.update(l.id, { data: d, endAt }));
    setForm({ kind: "feed", log: { ...l, data: d, endAt }, justEnded: true }); // dor, pega, sinais
  };

  /* ── cólica a decorrer ── */
  const startColic = () => run(() => baby.add({ kid: kid.slot, kind: "colic", at: new Date().toISOString(), endAt: null, data: {}, note: null }));
  const stopColic = async (l: BabyLog) => {
    const endAt = new Date().toISOString();
    await run(() => baby.update(l.id, { endAt }));
    setForm({ kind: "colic", log: { ...l, endAt }, justEnded: true }); // intensidade, o que ajudou
  };

  /* ── resumo ── */
  const done = logs.filter((l) => !running(l));
  const lastFeed = logs.find((l) => l.kind === "feed" || l.kind === "bottle");
  const lastBreast = logs.find((l) => l.kind === "feed");
  const lastDiaper = logs.find((l) => l.kind === "diaper");
  const lastPoo = logs.find((l) => l.kind === "diaper" && l.data?.poo);
  const nextSide: Side | null = lastBreast ? (lastSide(lastBreast) === "L" ? "R" : "L") : null;
  const lastVitD = logs.find((l) => l.kind === "med" && /vit/i.test(l.data?.name ?? ""));
  const vitDToday = lastVitD && dayKey(lastVitD.at) === dayKey(new Date(now).toISOString());
  const lastBath = logs.find((l) => l.kind === "bath");

  const day = (from: number, to: number) => {
    const inR = (l: BabyLog) => {
      const t = Date.parse(l.at);
      return t >= from && t < to;
    };
    const r = logs.filter(inR);
    const feeds = r.filter((l) => l.kind === "feed");
    const bottles = r.filter((l) => l.kind === "bottle");
    const diapers = r.filter((l) => l.kind === "diaper");
    const pains = feeds.map((l) => l.data?.pain).filter((p): p is number => typeof p === "number");
    // sono: só a parte dentro do intervalo
    const sleep = logs
      .filter((l) => l.kind === "sleep")
      .reduce((s, l) => {
        const a = Math.max(from, Date.parse(l.at));
        const b = Math.min(to, l.endAt ? Date.parse(l.endAt) : now);
        return s + Math.max(0, b - a) / 1000;
      }, 0);
    const colics = r.filter((l) => l.kind === "colic");
    return {
      feeds: feeds.length + bottles.length,
      breast: feeds.length,
      feedS: feeds.reduce((s, l) => s + durationS(l, now), 0),
      ml: bottles.reduce((s, l) => s + (Number(l.data?.ml) || 0), 0),
      wet: diapers.filter((l) => l.data?.pee).length,
      dirty: diapers.filter((l) => l.data?.poo).length,
      sleep,
      colicN: colics.length,
      colicS: colics.reduce((s, l) => s + durationS(l, now), 0),
      painAvg: pains.length ? pains.reduce((a, b) => a + b, 0) / pains.length : null,
      painMax: pains.length ? Math.max(...pains) : null,
      signs: [...new Set(feeds.flatMap((l) => (l.data?.breast as string[]) ?? []))],
    };
  };
  const last24 = day(now - 24 * H, now + 1);
  const week = Array.from({ length: DAYS }, (_, i) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (DAYS - 1 - i));
    const from = d.getTime();
    const to = from + 24 * H;
    return { d, ...day(from, Math.min(to, now + 1)) };
  });
  const age = daysOld(kid.birthDate, new Date(now));
  const today = week[week.length - 1];

  /* ── cronologia ── */
  const inFilter = (l: BabyLog) =>
    filter === "all" ||
    (filter === "feed" && (l.kind === "feed" || l.kind === "bottle" || l.kind === "pump")) ||
    (filter === "diaper" && l.kind === "diaper") ||
    (filter === "sleep" && l.kind === "sleep") ||
    (filter === "other" && !["feed", "bottle", "pump", "diaper", "sleep"].includes(l.kind));
  const timeline = done.filter(inFilter);
  const shown = showAll ? timeline : timeline.slice(0, 40);
  const groups: [string, BabyLog[]][] = [];
  for (const l of shown) {
    const k = dayKey(l.at);
    if (groups.at(-1)?.[0] === k) groups.at(-1)![1].push(l);
    else groups.push([k, [l]]);
  }

  return (
    <div className="space-y-6">
      {/* cabeçalho */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">Bebé</p>
          <h1 className="text-3xl font-bold tracking-tight">{kid.name}</h1>
          <button type="button" className="mt-0.5 text-sm font-medium text-muted hover:text-ink" onClick={() => setBirthOpen(true)}>
            {kid.birthDate ? `${ageLabel(kid.birthDate, new Date(now))} · nasceu a ${new Date(kid.birthDate + "T12:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: "long" })}` : "Definir a data de nascimento ›"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kids.length > 1 && (
            <div className="seg text-xs">
              {kids.map((k) => (
                <button key={k.slot} type="button" aria-pressed={k.slot === kid.slot} onClick={() => onPick(k.slot)} className="!px-3 !py-1.5 !text-xs">
                  {k.name}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-ghost !px-3 !py-1.5 text-sm" onClick={() => openSummary("dia")}>
            📊 Resumo
          </button>
        </div>
      </div>

      {error ? (
        <ErrorCard message={/casa_baby_log/.test(error) ? "O separador Bebé ainda não está ativo na base de dados (falta a migração casa_baby)." : error} />
      ) : !data ? (
        <Skeleton className="h-80" />
      ) : (
        <>
          {/* a decorrer */}
          {liveFeed && <FeedTimer l={liveFeed} now={now} onSwitch={(s) => switchFeed(liveFeed, s)} onStop={() => stopFeed(liveFeed)} onDiscard={() => run(() => baby.remove(liveFeed.id), "Mamada descartada")} />}
          {liveSleep && (
            <div className="card flex items-center gap-4 p-5" style={{ borderColor: "color-mix(in srgb, var(--accent) 35%, var(--line))" }}>
              <span className="text-3xl">😴</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">A dormir desde as {hhmm(liveSleep.at)}</p>
                <p className="tnum text-2xl font-bold tracking-tight">{fmtClock((now - Date.parse(liveSleep.at)) / 1000)}</p>
              </div>
              <button type="button" className="btn" onClick={() => run(() => baby.update(liveSleep.id, { endAt: new Date().toISOString() }), "Acordou ☀️")}>
                Acordou
              </button>
            </div>
          )}

          {liveColic && (
            <div className="card flex items-center gap-4 p-5" style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, var(--line))" }}>
              <span className="text-3xl">😣</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Cólica desde as {hhmm(liveColic.at)}</p>
                <p className="tnum text-2xl font-bold tracking-tight">{fmtClock((now - Date.parse(liveColic.at)) / 1000)}</p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <button type="button" className="btn" onClick={() => stopColic(liveColic)}>
                  Acalmou
                </button>
                <ConfirmButton action={async () => run(() => baby.remove(liveColic.id), "Cólica descartada")} message="O registo em curso é apagado." className="text-xs text-muted hover:text-ink" title="Descartar?" confirmLabel="Descartar">
                  descartar
                </ConfirmButton>
              </div>
            </div>
          )}

          {/* ações rápidas */}
          <div className="card p-4">
            {!liveFeed && (
              <div className="mb-3">
                <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Começar mamada{nextSide && <span className="normal-case tracking-normal"> · a seguir: {sideName(nextSide)}</span>}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {(["L", "R"] as Side[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => startFeed(s)}
                      className={`btn ${nextSide && nextSide !== s ? "btn-ghost" : ""} !py-4 text-base`}
                    >
                      🤱 {s === "L" ? "Esquerda" : "Direita"}
                    </button>
                  ))}
                </div>
                <button type="button" className="mt-2 w-full px-1 text-left text-xs text-muted hover:text-ink" onClick={() => setForm({ kind: "feed" })}>
                  Esqueceste-te de começar? Registar uma mamada já feita
                </button>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <Quick emoji="🧷" label="Fralda" onClick={() => setForm({ kind: "diaper" })} />
              <Quick emoji="🍼" label="Biberão" onClick={() => setForm({ kind: "bottle" })} />
              <Quick
                emoji={liveSleep ? "☀️" : "😴"}
                label={liveSleep ? "Acordou" : "Dormiu"}
                onClick={() =>
                  liveSleep
                    ? run(() => baby.update(liveSleep.id, { endAt: new Date().toISOString() }), "Acordou ☀️")
                    : run(() => baby.add({ kid: kid.slot, kind: "sleep", at: new Date().toISOString(), endAt: null, data: {}, note: null }), "Bons sonhos 🌙")
                }
              />
              <Quick emoji="🛁" label="Banho" onClick={() => setForm({ kind: "bath" })} />
              <Quick
                emoji={liveColic ? "😌" : "😣"}
                label={liveColic ? "Acalmou" : "Cólica"}
                onClick={() => (liveColic ? stopColic(liveColic) : startColic())}
              />
              <Quick emoji="➕" label="Mais" onClick={() => setMore(true)} />
            </div>
          </div>

          {/* agora */}
          <div className="grid grid-cols-2 gap-3">
            <Stat
              emoji="🤱"
              label="Última mamada"
              value={lastFeed ? ago(lastFeed.endAt ?? lastFeed.at, now) : "—"}
              sub={lastFeed ? `${hhmm(lastFeed.at)} · ${describe(lastFeed, now).split(" · ").slice(0, 2).join(" · ")}` : undefined}
              warn={!!lastFeed && !liveFeed && now - Date.parse(lastFeed.endAt ?? lastFeed.at) > 3 * H && (age ?? 99) < 28}
            />
            <Stat
              emoji="🧷"
              label="Última fralda"
              value={lastDiaper ? ago(lastDiaper.at, now) : "—"}
              sub={lastDiaper ? `${hhmm(lastDiaper.at)} · ${describe(lastDiaper).split(" · ")[0]}` : undefined}
            />
            <Stat emoji="💩" label="Último cocó" value={lastPoo ? ago(lastPoo.at, now) : "—"} sub={lastPoo ? describe(lastPoo).split(" · ").slice(1).join(" · ") || hhmm(lastPoo.at) : undefined} />
            <Stat
              emoji="💊"
              label="Vitamina D"
              value={vitDToday ? "Dada hoje ✓" : "Por dar hoje"}
              sub={lastVitD ? `última ${ago(lastVitD.at, now)}` : "toca para registar"}
              onClick={vitDToday ? undefined : () => run(() => baby.add({ kid: kid.slot, kind: "med", at: new Date().toISOString(), endAt: null, data: { name: "Vitamina D" }, note: null }), "Vitamina D registada")}
            />
            <Stat
              emoji="🛁"
              label="Último banho"
              value={lastBath ? ago(lastBath.at, now) : "—"}
              sub={lastBath ? [hhmm(lastBath.at), describe(lastBath)].filter(Boolean).join(" · ") : "toca para registar"}
              onClick={() => setForm({ kind: "bath" })}
            />
            <Stat
              emoji="😣"
              label="Cólicas hoje"
              value={today.colicN ? fmtDur(today.colicS) : "Nenhuma"}
              sub={today.colicN ? `${today.colicN} ${today.colicN === 1 ? "episódio" : "episódios"}` : "toca para começar a contar"}
              warn={today.colicS >= 3 * 3600}
              onClick={liveColic ? undefined : startColic}
            />
          </div>

          {/* últimas 24 h */}
          <section className="card p-5">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="font-bold">Últimas 24 horas</h2>
              <span className="text-xs text-muted">desde as {hhmm(new Date(now - 24 * H).toISOString())} de ontem</span>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <Big n={last24.feeds} label="mamadas" target={8} hint="8–12" />
              <Big n={last24.wet} label="fraldas molhadas" target={age != null && age >= 5 ? 6 : Math.max(1, Math.min(6, (age ?? 5) + 1))} hint={age != null && age < 5 ? `≥${Math.max(1, (age ?? 0) + 1)}` : "≥6"} />
              <Big n={last24.dirty} label="cocós" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4 text-center text-sm">
              <Small value={fmtDur(last24.feedS)} label="a mamar" />
              <Small value={last24.ml ? `${last24.ml} ml` : "—"} label="biberão" />
              <Small value={last24.sleep ? fmtDur(last24.sleep) : "—"} label="sono registado" />
            </div>
            <p className="mt-4 text-xs text-muted">
              Referência habitual no 1.º mês: 8 a 12 mamadas por dia e, a partir do 5.º dia, pelo menos 6 fraldas molhadas. Em caso de dúvida, falar com o pediatra ou a enfermeira de saúde infantil.
            </p>
          </section>

          {/* semana */}
          <WeekCard week={week} />

          {/* cólicas */}
          <ColicCard week={week} logs={logs} />

          {/* dor da mãe */}
          <PainCard week={week} last24={last24} momName={users.b.name} />

          {/* crescimento */}
          <GrowthCard logs={growthQ.data ?? []} />

          {/* cronologia */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-lg font-bold tracking-tight">Cronologia</h2>
              <div className="seg text-xs">
                {(
                  [
                    ["all", "Tudo"],
                    ["feed", "Mamadas"],
                    ["diaper", "Fraldas"],
                    ["sleep", "Sono"],
                    ["other", "Outros"],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className="!px-2.5 !py-1.5 !text-xs">
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {groups.length === 0 ? (
              <p className="card p-5 text-sm text-muted">Ainda nada registado{filter !== "all" ? " neste filtro" : ""}.</p>
            ) : (
              groups.map(([k, list]) => (
                <div key={k} className="card overflow-hidden">
                  <p className="border-b border-line bg-soft/40 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted">{dayTitle(k)}</p>
                  <ul className="divide-y divide-line">
                    {list.map((l) => (
                      <li key={l.id}>
                        <button type="button" onClick={() => setForm({ kind: l.kind, log: l })} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-soft/60">
                          <span className="tnum w-11 shrink-0 text-sm font-semibold">{hhmm(l.at)}</span>
                          <span className="text-xl">{l.kind === "diaper" && l.data?.poo ? "💩" : KIND_META[l.kind].emoji}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">
                              {l.kind === "med" && l.data?.name ? l.data.name : KIND_META[l.kind].label}
                            </span>
                            <span className="block truncate text-xs text-muted">
                              {[l.kind === "med" ? l.data?.dose : describe(l, now), l.note].filter(Boolean).join(" · ") || " "}
                            </span>
                          </span>
                          {l.kind === "diaper" && l.data?.poo && l.data?.color && (
                            <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-line" style={{ background: POO_COLORS.find((c) => c.k === l.data.color)?.hex }} />
                          )}
                          {l.author && (
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: users[l.author]?.color }} title={users[l.author]?.name} />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
            {!showAll && timeline.length > shown.length && (
              <button type="button" className="btn btn-ghost w-full" onClick={() => setShowAll(true)}>
                Ver os {timeline.length - shown.length} registos anteriores
              </button>
            )}
          </section>
        </>
      )}

      <Modal open={more} onClose={() => setMore(false)} title="Registar">
        <div className="grid grid-cols-3 gap-2.5">
          {(["feed", "bottle", "pump", "diaper", "sleep", "growth", "temp", "med", "bath", "colic", "note"] as BabyKind[]).map((k) => (
            <Quick
              key={k}
              emoji={KIND_META[k].emoji}
              label={k === "feed" ? (liveFeed ? "Mamada (à mão)" : "Começar mamada") : k === "sleep" ? "Sono (à mão)" : k === "colic" ? "Cólica (à mão)" : KIND_META[k].label}
              onClick={() => {
                setMore(false);
                // a mamada começa com o cronómetro; os detalhes pedem-se só no fim
                if (k === "feed" && !liveFeed) startFeed(nextSide ?? "L");
                else setForm({ kind: k });
              }}
            />
          ))}
        </div>
      </Modal>

      {form && (
        <LogForm
          key={form.log?.id ?? form.kind}
          kid={kid.slot}
          kind={form.kind}
          log={form.log}
          justEnded={form.justEnded}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
            growthQ.reload();
          }}
        />
      )}

      {summary && <SummaryModal kid={kid} kind={summary.kind} periodKey={summary.key} onClose={closeSummary} />}

      <BirthModal open={birthOpen} kid={kid} onClose={() => setBirthOpen(false)} onSaved={() => { setBirthOpen(false); onKidsChange(); }} />
    </div>
  );
}

function dayTitle(k: string) {
  const today = dayKey(new Date().toISOString());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (k === today) return "Hoje";
  if (k === dayKey(y.toISOString())) return "Ontem";
  return new Date(k + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "short" });
}

/* ───────────────────────── peças ───────────────────────── */

function Quick({ emoji, label, onClick }: { emoji: string; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-card px-1 py-3 text-xs font-semibold transition hover:bg-soft active:scale-95">
      <span className="text-2xl leading-none">{emoji}</span>
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

function Stat({ emoji, label, value, sub, warn, onClick }: { emoji: string; label: string; value: string; sub?: string; warn?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`card p-4 text-left ${onClick ? "transition hover:border-accent/40 active:scale-[0.98]" : ""}`}
      style={warn ? { borderColor: "color-mix(in srgb, var(--danger) 45%, var(--line))" } : undefined}
    >
      <p className="text-xs font-semibold text-muted">
        {emoji} {label}
      </p>
      <p className={`tnum mt-1 text-lg font-bold tracking-tight ${warn ? "text-danger" : ""}`}>{value}</p>
      {sub && <p className="tnum truncate text-xs text-muted">{sub}</p>}
    </Tag>
  );
}

function Big({ n, label, target, hint }: { n: number; label: string; target?: number; hint?: string }) {
  const low = target != null && n < target;
  return (
    <div>
      <p className={`tnum text-3xl font-bold tracking-tight ${target != null ? (low ? "text-[#c98a12]" : "text-success") : ""}`}>{n}</p>
      <p className="text-xs font-semibold">{label}</p>
      {hint && <p className="text-[11px] text-muted">referência {hint}</p>}
    </div>
  );
}

function Small({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="tnum font-bold">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function FeedTimer({ l, now, onSwitch, onStop, onDiscard }: { l: BabyLog; now: number; onSwitch: (s: Side | null) => void; onStop: () => void; onDiscard: () => void }) {
  const s = feedSecs(l, now);
  const cur = (l.data as FeedData).cur ?? null;
  return (
    <div className="card p-5" style={{ borderColor: "color-mix(in srgb, var(--accent) 40%, var(--line))" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-muted">🤱 Mamada desde as {hhmm(l.at)}</p>
          <p className="tnum text-4xl font-bold tracking-tight">{fmtClock(s.L + s.R)}</p>
          <p className="text-sm text-muted">{cur ? `na mama ${sideName(cur)}` : "em pausa"}</p>
        </div>
        <ConfirmButton action={async () => onDiscard()} message="A mamada em curso é apagada." className="icon-btn" title="Descartar mamada?" confirmLabel="Descartar">
          ✕
        </ConfirmButton>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {(["L", "R"] as Side[]).map((side) => (
          <button
            key={side}
            type="button"
            onClick={() => onSwitch(cur === side ? null : side)}
            className={`rounded-2xl border p-3 text-left transition active:scale-[0.98] ${cur === side ? "border-accent bg-accent-soft" : "border-line"}`}
          >
            <span className="block text-xs font-semibold text-muted">{side === "L" ? "Esquerda" : "Direita"}</span>
            <span className="tnum block text-xl font-bold">{fmtClock(side === "L" ? s.L : s.R)}</span>
            <span className="block text-[11px] text-muted">{cur === side ? "toca para pausar" : cur ? "toca para mudar" : "toca para continuar"}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn mt-3 w-full" onClick={onStop}>
        Terminar mamada
      </button>
    </div>
  );
}

function WeekCard({ week }: { week: { d: Date; feeds: number; wet: number; dirty: number; sleep: number; feedS: number }[] }) {
  const maxF = Math.max(10, ...week.map((w) => w.feeds));
  const maxD = Math.max(8, ...week.map((w) => w.wet + w.dirty));
  return (
    <section className="card p-5">
      <h2 className="mb-3 font-bold">Últimos 7 dias</h2>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {week.map((w, i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="flex h-24 items-end gap-0.5">
              <div className="w-2.5 rounded-t bg-accent" style={{ height: `${(w.feeds / maxF) * 100}%` }} title={`${w.feeds} mamadas`} />
              <div className="w-2.5 rounded-t" style={{ height: `${(w.wet / maxD) * 100}%`, background: "#3f9bd8" }} title={`${w.wet} molhadas`} />
              <div className="w-2.5 rounded-t" style={{ height: `${(w.dirty / maxD) * 100}%`, background: "#c98a12" }} title={`${w.dirty} cocós`} />
            </div>
            <p className="tnum text-[11px] font-semibold">{w.feeds}</p>
            <p className="text-[10px] uppercase text-muted">{i === week.length - 1 ? "hoje" : w.d.toLocaleDateString("pt-PT", { weekday: "short" }).slice(0, 3)}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <Legend c="var(--accent)" l="mamadas (número em baixo)" />
        <Legend c="#3f9bd8" l="fraldas molhadas" />
        <Legend c="#c98a12" l="cocós" />
      </div>
    </section>
  );
}

const Legend = ({ c, l }: { c: string; l: string }) => (
  <span className="flex items-center gap-1.5">
    <span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
    {l}
  </span>
);

function PainCard({ week, last24, momName }: { week: { d: Date; painAvg: number | null; painMax: number | null; breast: number; signs: string[] }[]; last24: { painMax: number | null; signs: string[] }; momName: string }) {
  if (!week.some((w) => w.painAvg != null || w.signs.length)) return null;
  const alarm = (last24.painMax ?? 0) >= 7 || last24.signs.some((s) => s === "febre" || s === "vermelhidao" || s === "nodulo");
  return (
    <section className="card p-5">
      <h2 className="font-bold">Dor a amamentar · {momName}</h2>
      <p className="mb-3 text-xs text-muted">Média por dia (0–10) do que foi registado no fim de cada mamada.</p>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {week.map((w, i) => (
          <div key={i}>
            <div
              className="tnum mx-auto grid h-9 w-9 place-items-center rounded-xl text-sm font-bold"
              style={{
                background: w.painAvg == null ? "var(--soft)" : `color-mix(in srgb, var(--danger) ${Math.round(12 + w.painAvg * 8)}%, transparent)`,
              }}
              title={w.painMax != null ? `máx. ${w.painMax}` : undefined}
            >
              {w.painAvg == null ? "–" : w.painAvg.toFixed(w.painAvg % 1 ? 1 : 0).replace(".", ",")}
            </div>
            <p className="mt-1 text-[10px] uppercase text-muted">{i === week.length - 1 ? "hoje" : w.d.toLocaleDateString("pt-PT", { weekday: "short" }).slice(0, 3)}</p>
          </div>
        ))}
      </div>
      {last24.signs.length > 0 && (
        <p className="mt-3 text-sm">
          <span className="font-semibold">Nas últimas 24 h:</span>{" "}
          {last24.signs.map((s) => BREAST_SIGNS.find((b) => b.k === s)?.label ?? s).join(", ").toLowerCase()}
        </p>
      )}
      {alarm && (
        <p className="mt-3 rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          Dor forte, zona vermelha/quente, nódulo ou febre podem ser sinal de mastite: vale a pena ligar à enfermeira, à conselheira de amamentação ou ao SNS 24 (808 24 24 24).
        </p>
      )}
    </section>
  );
}

function ColicCard({ week, logs }: { week: { d: Date; colicN: number; colicS: number }[]; logs: BabyLog[] }) {
  if (!week.some((w) => w.colicN)) return null;
  const max = Math.max(3 * 3600, ...week.map((w) => w.colicS));
  const days3h = week.filter((w) => w.colicS >= 3 * 3600).length;
  const total = week.reduce((s, w) => s + w.colicS, 0);
  const help = new Map<string, number>();
  for (const l of logs) if (l.kind === "colic") for (const h of (l.data?.helped as string[]) ?? []) if (h !== "nada") help.set(h, (help.get(h) ?? 0) + 1);
  const top = [...help.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  // a que horas costumam começar
  const hours = logs.filter((l) => l.kind === "colic").map((l) => new Date(l.at).getHours());
  const byH = new Map<number, number>();
  for (const h of hours) byH.set(h, (byH.get(h) ?? 0) + 1);
  const peak = hours.length >= 3 ? [...byH.entries()].sort((a, b) => b[1] - a[1])[0] : null;
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-bold">Cólicas · 7 dias</h2>
        <span className="text-xs text-muted">{fmtDur(total)} no total</span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {week.map((w, i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="flex h-16 items-end">
              <div
                className="w-4 rounded-t"
                style={{ height: `${Math.max(w.colicN ? 6 : 0, (w.colicS / max) * 100)}%`, background: w.colicS >= 3 * 3600 ? "var(--danger)" : "#d07a5a" }}
                title={`${w.colicN} episódios · ${fmtDur(w.colicS)}`}
              />
            </div>
            <p className="tnum text-[11px] font-semibold">{w.colicN ? fmtDur(w.colicS).replace(" min", "′") : "–"}</p>
            <p className="text-[10px] uppercase text-muted">{i === week.length - 1 ? "hoje" : w.d.toLocaleDateString("pt-PT", { weekday: "short" }).slice(0, 3)}</p>
          </div>
        ))}
      </div>
      {(top.length > 0 || peak) && (
        <p className="mt-3 text-sm">
          {top.length > 0 && (
            <>
              <span className="font-semibold">O que tem ajudado:</span> {top.map(([k, n]) => `${(COLIC_HELPS.find((x) => x.k === k)?.label ?? k).toLowerCase()} (${n})`).join(", ")}.{" "}
            </>
          )}
          {peak && <span className="text-muted">Começam sobretudo por volta das {peak[0]}h.</span>}
        </p>
      )}
      {days3h >= 3 && (
        <p className="mt-3 rounded-2xl bg-[#e5a23a]/15 p-3 text-sm text-[#b5741a]">
          {days3h} dias com 3 h ou mais de choro esta semana: é o padrão típico das cólicas, mas vale a pena falar com o pediatra para excluir outras causas.
        </p>
      )}
      <p className="mt-3 text-xs text-muted">Choro com febre, vómitos, recusa alimentar, sangue nas fezes ou bebé prostrado não é cólica: SNS 24 (808 24 24 24) ou urgência.</p>
    </section>
  );
}

function GrowthCard({ logs }: { logs: BabyLog[] }) {
  const pts = logs.filter((l) => l.data?.weight_g).map((l) => ({ t: Date.parse(l.at), w: Number(l.data.weight_g) }));
  const last = logs.at(-1);
  return (
    <section className="card p-5">
      <h2 className="font-bold">Peso e medidas</h2>
      {!last ? (
        <p className="mt-2 text-sm text-muted">Regista o peso das consultas e pesagens em ➕ Mais para ver a curva.</p>
      ) : (
        <>
          <p className="mt-2 text-sm">
            <span className="font-semibold">{describe(last)}</span>{" "}
            <span className="text-muted">· {new Date(last.at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}</span>
          </p>
          {pts.length >= 2 && <WeightChart pts={pts} />}
          {pts.length >= 2 && (() => {
            const a = pts[pts.length - 2];
            const b = pts[pts.length - 1];
            const days = (b.t - a.t) / 864e5;
            if (days < 1) return null;
            const perDay = (b.w - a.w) / days;
            return (
              <p className="mt-2 text-xs text-muted">
                Desde a pesagem anterior: {b.w - a.w >= 0 ? "+" : ""}
                {Math.round(b.w - a.w)} g em {Math.round(days)} {Math.round(days) === 1 ? "dia" : "dias"} ({perDay >= 0 ? "+" : ""}
                {Math.round(perDay)} g/dia, ≈ {Math.round(perDay * 7)} g/semana).
              </p>
            );
          })()}
        </>
      )}
    </section>
  );
}

function WeightChart({ pts }: { pts: { t: number; w: number }[] }) {
  const W = 320;
  const Hh = 110;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t || t0 + 1;
  const ws = pts.map((p) => p.w);
  const lo = Math.min(...ws) - 100;
  const hi = Math.max(...ws) + 100;
  const x = (t: number) => 8 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 16);
  const y = (w: number) => 8 + (1 - (w - lo) / (hi - lo)) * (Hh - 24);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.w).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="mt-3 w-full" role="img" aria-label="Curva do peso">
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={x(p.t)} cy={y(p.w)} r="3.2" fill="var(--accent)" />
          {(i === 0 || i === pts.length - 1) && (
            <text x={x(p.t)} y={Hh - 2} fontSize="10" textAnchor={i === 0 ? "start" : "end"} fill="var(--muted)">
              {(p.w / 1000).toFixed(2).replace(".", ",")} kg
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function BirthModal({ open, kid, onClose, onSaved }: { open: boolean; kid: Kid; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [d, setD] = useState(kid.birthDate ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={`Nascimento de ${kid.name}`}>
      <label className="label">Data de nascimento</label>
      <input className="input" type="date" value={d} max={dayKey(new Date().toISOString())} onChange={(e) => setD(e.target.value)} />
      <button
        type="button"
        className="btn mt-5 w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await baby.setBirth(kid.slot, d || null);
            onSaved();
          } catch (e) {
            toast(e instanceof Error ? e.message : String(e), "err");
          } finally {
            setBusy(false);
          }
        }}
      >
        Guardar
      </button>
    </Modal>
  );
}

/* ───────────────────────── formulário ───────────────────────── */

function Seg<T extends string>({ value, options, onChange }: { value: T | null | undefined; options: [T, string][]; onChange: (v: T | null) => void }) {
  return (
    <div className="seg w-full text-sm">
      {options.map(([k, l]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(value === k ? null : k)} className="flex-1">
          {l}
        </button>
      ))}
    </div>
  );
}

function LogForm({ kid, kind, log, justEnded, onClose, onSaved }: { kid: KidSlot; kind: BabyKind; log?: BabyLog; justEnded?: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const d0 = log?.data ?? {};
  const nowIso = new Date().toISOString();
  const span = kind === "sleep" || kind === "colic"; // início e fim
  const [at, setAt] = useState(toLocalInput(log?.at ?? (kind === "sleep" ? new Date(Date.now() - H).toISOString() : kind === "colic" ? new Date(Date.now() - H / 2).toISOString() : nowIso)));
  const [end, setEnd] = useState(toLocalInput(log?.endAt ?? nowIso));
  const [note, setNote] = useState(log?.note ?? "");
  const [busy, setBusy] = useState(false);
  // mamada
  const minL0 = d0.left_s != null ? String(Math.round(d0.left_s / 60)) : "";
  const minR0 = d0.right_s != null ? String(Math.round(d0.right_s / 60)) : "";
  const [minL, setMinL] = useState(minL0);
  const [minR, setMinR] = useState(minR0);
  const [pain, setPain] = useState<number | null>(d0.pain ?? null);
  const [painWhere, setPainWhere] = useState<"L" | "R" | "both" | null>(d0.pain_where ?? null);
  const [latch, setLatch] = useState<"bom" | "dificil" | null>(d0.latch ?? null);
  const [signs, setSigns] = useState<string[]>(d0.breast ?? []);
  // biberão / extração
  const [ml, setMl] = useState(d0.ml != null ? String(d0.ml) : "");
  const [milk, setMilk] = useState<"materno" | "formula" | null>(d0.milk ?? null);
  const [mlL, setMlL] = useState(d0.ml_l != null ? String(d0.ml_l) : "");
  const [mlR, setMlR] = useState(d0.ml_r != null ? String(d0.ml_r) : "");
  // fralda
  const [pee, setPee] = useState<boolean>(log ? !!d0.pee : true);
  const [poo, setPoo] = useState<boolean>(!!d0.poo);
  const [color, setColor] = useState<string | null>(d0.color ?? null);
  const [texture, setTexture] = useState<string | null>(d0.texture ?? null);
  const [amount, setAmount] = useState<"pouco" | "normal" | "muito" | null>(d0.amount ?? null);
  // medidas / temperatura / medicamento
  const [kg, setKg] = useState(d0.weight_g ? String(d0.weight_g / 1000).replace(".", ",") : "");
  const [len, setLen] = useState(d0.length_cm ? String(d0.length_cm).replace(".", ",") : "");
  const [head, setHead] = useState(d0.head_cm ? String(d0.head_cm).replace(".", ",") : "");
  const [temp, setTemp] = useState(d0.c ? String(d0.c).replace(".", ",") : "");
  const [med, setMed] = useState(d0.name ?? "");
  const [dose, setDose] = useState(d0.dose ?? "");
  // banho
  const [bathType, setBathType] = useState<"imersao" | "esponja" | null>(d0.type ?? (log ? null : "imersao"));
  const [hair, setHair] = useState<boolean>(!!d0.hair);
  const [water, setWater] = useState(d0.water_c ? String(d0.water_c).replace(".", ",") : "");
  const waterN = num(water);
  // cólica
  const [intensity, setIntensity] = useState<"leve" | "moderada" | "forte" | null>(d0.intensity ?? null);
  const [helped, setHelped] = useState<string[]>(d0.helped ?? []);

  const meta = KIND_META[kind];
  const colorAlert = poo ? POO_COLORS.find((c) => c.k === color)?.alert : undefined;
  const tempN = num(temp);

  function build(): { data: Record<string, unknown>; endAt: string | null; at: string } | string {
    const atIso = fromLocalInput(at);
    switch (kind) {
      case "feed": {
        const l = minL ? num(minL) : 0;
        const r = minR ? num(minR) : 0;
        if (!(l >= 0) || !(r >= 0)) return "Minutos inválidos";
        if (!l && !r && !(d0.left_s || d0.right_s)) return "Indica os minutos em pelo menos uma mama";
        // minutos que não foram mexidos mantêm os segundos exatos do cronómetro
        const secL = minL === minL0 && d0.left_s != null ? d0.left_s : Math.round(l * 60);
        const secR = minR === minR0 && d0.right_s != null ? d0.right_s : Math.round(r * 60);
        const total = secL + secR;
        // ao editar uma mamada do cronómetro mantém-se o fim real; à mão, o fim é início + duração
        const keepEnd = log?.endAt && Math.abs((Date.parse(log.endAt) - Date.parse(log.at)) / 1000 - total) < 120 && log.at === atIso;
        return {
          at: atIso,
          endAt: keepEnd ? log!.endAt : new Date(Date.parse(atIso) + total * 1000).toISOString(),
          data: { left_s: secL, right_s: secR, cur: null, cur_since: null, pain, pain_where: pain ? painWhere : null, latch, breast: signs },
        };
      }
      case "bottle": {
        const v = num(ml);
        if (!(v > 0)) return "Indica os ml";
        return { at: atIso, endAt: null, data: { ml: v, milk } };
      }
      case "pump": {
        const a = mlL ? num(mlL) : 0;
        const b = mlR ? num(mlR) : 0;
        if (!(a >= 0) || !(b >= 0) || a + b <= 0) return "Indica os ml";
        return { at: atIso, endAt: null, data: { ml_l: a, ml_r: b } };
      }
      case "diaper":
        return { at: atIso, endAt: null, data: { pee, poo, color: poo ? color : null, texture: poo ? texture : null, amount: poo ? amount : null } };
      case "sleep": {
        const e = fromLocalInput(end);
        if (Date.parse(e) <= Date.parse(atIso)) return "O fim tem de ser depois do início";
        return { at: atIso, endAt: e, data: {} };
      }
      case "growth": {
        const w = kg ? num(kg) : null;
        const l = len ? num(len) : null;
        const h = head ? num(head) : null;
        if ([w, l, h].some((v) => v != null && !(v > 0))) return "Valor inválido";
        if (w == null && l == null && h == null) return "Indica pelo menos uma medida";
        // aceita 3,45 (kg) ou 3450 (g)
        const grams = w == null ? null : w > 100 ? Math.round(w) : Math.round(w * 1000);
        return { at: atIso, endAt: null, data: { weight_g: grams, length_cm: l, head_cm: h } };
      }
      case "temp":
        if (!(tempN > 30 && tempN < 45)) return "Temperatura inválida";
        return { at: atIso, endAt: null, data: { c: tempN } };
      case "med":
        if (!med.trim()) return "Indica o medicamento";
        return { at: atIso, endAt: null, data: { name: med.trim(), dose: dose.trim() || null } };
      case "bath":
        if (water && !(waterN > 20 && waterN < 45)) return "Temperatura da água inválida";
        return { at: atIso, endAt: null, data: { type: bathType, hair, water_c: water ? waterN : null } };
      case "colic": {
        const e = fromLocalInput(end);
        if (Date.parse(e) <= Date.parse(atIso)) return "O fim tem de ser depois do início";
        return { at: atIso, endAt: e, data: { intensity, helped } };
      }
      default:
        return { at: atIso, endAt: null, data: {} };
    }
  }

  async function save() {
    const b = build();
    if (typeof b === "string") return toast(b, "err");
    if (kind === "note" && !note.trim()) return toast("Escreve a nota", "err");
    setBusy(true);
    try {
      if (log) await baby.update(log.id, { at: b.at, endAt: b.endAt, data: b.data, note: note.trim() || null });
      else await baby.add({ kid, kind, at: b.at, endAt: b.endAt, data: b.data, note: note.trim() || null });
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={() => !busy && onClose()} title={justEnded ? (kind === "colic" ? "😣 Como correu a cólica?" : "🤱 Como correu a mamada?") : `${meta.emoji} ${log ? "" : "Registar "}${meta.label}`.trim()}>
      <div className="space-y-4">
        <div className={span ? "grid grid-cols-2 gap-2.5" : ""}>
          <div>
            <label className="label">{span || kind === "feed" ? "Início" : "Quando"}</label>
            <input className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </div>
          {span && (
            <div>
              <label className="label">{kind === "colic" ? "Acalmou" : "Acordou"}</label>
              <input className="input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          )}
        </div>

        {kind === "feed" && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="label">Esquerda (min)</label>
                <input className="input" inputMode="numeric" value={minL} onChange={(e) => setMinL(e.target.value)} placeholder="0" />
              </div>
              <div>
                <label className="label">Direita (min)</label>
                <input className="input" inputMode="numeric" value={minR} onChange={(e) => setMinR(e.target.value)} placeholder="0" />
              </div>
            </div>
            <div>
              <label className="label">Dor {pain != null && <span className="font-bold text-ink">· {pain}/10</span>}</label>
              <div className="grid grid-cols-11 gap-1">
                {Array.from({ length: 11 }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPain(pain === i ? null : i)}
                    className={`tnum rounded-lg border py-2 text-xs font-bold transition ${pain === i ? "border-transparent text-white" : "border-line"}`}
                    style={pain === i ? { background: i === 0 ? "var(--success)" : `color-mix(in srgb, var(--danger) ${40 + i * 6}%, #c98a12)` } : undefined}
                  >
                    {i}
                  </button>
                ))}
              </div>
              <p className="mt-1 flex justify-between text-[11px] text-muted">
                <span>sem dor</span>
                <span>dor insuportável</span>
              </p>
            </div>
            {!!pain && (
              <div>
                <label className="label">Onde dói</label>
                <Seg value={painWhere} onChange={setPainWhere} options={[["L", "Esquerda"], ["R", "Direita"], ["both", "As duas"]]} />
              </div>
            )}
            <div>
              <label className="label">Pega</label>
              <Seg value={latch} onChange={setLatch} options={[["bom", "Boa"], ["dificil", "Difícil"]]} />
            </div>
            <div>
              <label className="label">Sinais na mama</label>
              <div className="flex flex-wrap gap-1.5">
                {BREAST_SIGNS.map((b) => {
                  const on = signs.includes(b.k);
                  return (
                    <button
                      key={b.k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSigns(on ? signs.filter((x) => x !== b.k) : [...signs, b.k])}
                      className={`chip ${on ? "!border-accent !bg-accent-soft !text-accent" : ""}`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {kind === "bottle" && (
          <>
            <div>
              <label className="label">Quantidade (ml)</label>
              <input className="input" inputMode="numeric" value={ml} onChange={(e) => setMl(e.target.value)} placeholder="60" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[20, 30, 45, 60, 90, 120].map((v) => (
                  <button key={v} type="button" className="chip" onClick={() => setMl(String(v))}>
                    {v} ml
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Leite</label>
              <Seg value={milk} onChange={setMilk} options={[["materno", "Materno"], ["formula", "Fórmula"]]} />
            </div>
          </>
        )}

        {kind === "pump" && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="label">Esquerda (ml)</label>
              <input className="input" inputMode="numeric" value={mlL} onChange={(e) => setMlL(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label">Direita (ml)</label>
              <input className="input" inputMode="numeric" value={mlR} onChange={(e) => setMlR(e.target.value)} placeholder="0" />
            </div>
          </div>
        )}

        {kind === "diaper" && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <Toggle on={pee} onClick={() => setPee(!pee)} emoji="💧" label="Xixi" />
              <Toggle on={poo} onClick={() => setPoo(!poo)} emoji="💩" label="Cocó" />
            </div>
            {poo && (
              <>
                <div>
                  <label className="label">Cor</label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {POO_COLORS.map((c) => (
                      <button
                        key={c.k}
                        type="button"
                        onClick={() => setColor(color === c.k ? null : c.k)}
                        className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] font-semibold leading-tight transition ${color === c.k ? "border-accent bg-accent-soft" : "border-line"}`}
                      >
                        <span className="h-5 w-5 rounded-full border border-line" style={{ background: c.hex }} />
                        {c.label}
                      </button>
                    ))}
                  </div>
                  {colorAlert && <p className="mt-2 rounded-2xl bg-danger/10 p-3 text-sm text-danger">{colorAlert}</p>}
                </div>
                <div>
                  <label className="label">Consistência</label>
                  <Seg value={texture} onChange={setTexture} options={POO_TEXTURES.map((t) => [t.k, t.label] as [string, string])} />
                </div>
                <div>
                  <label className="label">Quantidade</label>
                  <Seg value={amount} onChange={setAmount} options={[["pouco", "Pouco"], ["normal", "Normal"], ["muito", "Muito"]]} />
                </div>
              </>
            )}
          </>
        )}

        {kind === "growth" && (
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="label">Peso (kg)</label>
              <input className="input" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="3,450" />
            </div>
            <div>
              <label className="label">Compr. (cm)</label>
              <input className="input" inputMode="decimal" value={len} onChange={(e) => setLen(e.target.value)} placeholder="50" />
            </div>
            <div>
              <label className="label">P. cefálico</label>
              <input className="input" inputMode="decimal" value={head} onChange={(e) => setHead(e.target.value)} placeholder="35" />
            </div>
          </div>
        )}

        {kind === "temp" && (
          <div>
            <label className="label">Temperatura (°C)</label>
            <input className="input" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="36,8" />
            {tempN >= 38 && (
              <p className="mt-2 rounded-2xl bg-danger/10 p-3 text-sm text-danger">
                Febre (≥ 38 °C) num bebé com menos de 3 meses é motivo para ir à urgência pediátrica ou ligar ao SNS 24 (808 24 24 24).
              </p>
            )}
          </div>
        )}

        {kind === "med" && (
          <>
            <div>
              <label className="label">Medicamento</label>
              <input className="input" value={med} onChange={(e) => setMed(e.target.value)} placeholder="Vitamina D" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {["Vitamina D", "Paracetamol", "Soro fisiológico", "Gotas para cólicas"].map((v) => (
                  <button key={v} type="button" className="chip" onClick={() => setMed(v)}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Dose</label>
              <input className="input" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="ex.: 1 gota, 2,5 ml" />
            </div>
          </>
        )}

        {kind === "bath" && (
          <>
            <div>
              <label className="label">Tipo</label>
              <Seg value={bathType} onChange={setBathType} options={[["imersao", "Imersão"], ["esponja", "Esponja / toalhitas"]]} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Toggle on={hair} onClick={() => setHair(!hair)} emoji="🧴" label="Lavou a cabeça" />
              <div>
                <input className="input h-full" inputMode="decimal" value={water} onChange={(e) => setWater(e.target.value)} placeholder="Água °C (37)" aria-label="Temperatura da água" />
              </div>
            </div>
            {waterN > 38 && <p className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">Água acima de 38 °C pode queimar a pele do bebé. O ideal é 36–37 °C.</p>}
            {waterN > 0 && waterN < 35 && <p className="rounded-2xl bg-[#e5a23a]/15 p-3 text-sm text-[#b5741a]">Água abaixo de 35 °C arrefece o bebé depressa. O ideal é 36–37 °C.</p>}
          </>
        )}

        {kind === "colic" && (
          <>
            <div>
              <label className="label">Intensidade</label>
              <Seg value={intensity} onChange={setIntensity} options={COLIC_INTENSITY.map((c) => [c.k, c.label] as ["leve" | "moderada" | "forte", string])} />
            </div>
            <div>
              <label className="label">O que ajudou</label>
              <div className="flex flex-wrap gap-1.5">
                {COLIC_HELPS.map((b) => {
                  const on = helped.includes(b.k);
                  return (
                    <button
                      key={b.k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setHelped(on ? helped.filter((x) => x !== b.k) : [...helped.filter((x) => (b.k === "nada" ? false : x !== "nada")), b.k])}
                      className={`chip ${on ? "!border-accent !bg-accent-soft !text-accent" : ""}`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div>
          <label className="label">{kind === "note" ? "Nota" : "Notas (opcional)"}</label>
          <textarea className="input min-h-[4.5rem]" value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "note" ? "Primeiro sorriso, consulta, dúvidas para o pediatra…" : ""} />
        </div>

        <div className={`grid gap-2.5 ${log && !justEnded ? "grid-cols-2" : ""}`}>
          {log && !justEnded && (
            <ConfirmButton
              className="btn btn-ghost-danger"
              message="Este registo é apagado."
              action={async () => {
                try {
                  await baby.remove(log.id);
                  onSaved();
                } catch (e) {
                  toast(e instanceof Error ? e.message : String(e), "err");
                }
              }}
            >
              Apagar
            </ConfirmButton>
          )}
          <button type="button" className="btn" disabled={busy} onClick={save}>
            {busy ? "Um momento…" : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Toggle({ on, onClick, emoji, label }: { on: boolean; onClick: () => void; emoji: string; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex items-center justify-center gap-2 rounded-2xl border py-3.5 font-semibold transition active:scale-[0.98] ${on ? "border-accent bg-accent-soft text-accent" : "border-line"}`}
    >
      <span className="text-xl">{emoji}</span> {label}
    </button>
  );
}
