"use client";

import type { ReactNode } from "react";
import { ageLabel, BREAST_SIGNS, baby, fmtDur, hhmm, KIND_META, type BabyLog, type Kid } from "@/lib/baby";
import { delta, perDay, periodFromKey, periodOf, shiftPeriod, summarize, summaryText, type Period, type PeriodKind, type Summary } from "@/lib/babySummary";
import { useAsync } from "@/lib/useAsync";
import { Modal } from "@/components/Modal";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const f1 = (x: number) => x.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
const minFmt = (sec: number) => fmtDur(sec);

/** Resumo do dia, da semana ou do mês, com comparação com o período anterior e texto para partilhar. */
export function SummaryModal({
  kid,
  kind,
  periodKey,
  onChange,
  onClose,
}: {
  kid: Kid;
  kind: PeriodKind;
  periodKey: string | null;
  onChange: (kind: PeriodKind, key?: string) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const p = periodFromKey(kind, periodKey);
  const prev = shiftPeriod(p, -1);
  const isCurrent = p.key === periodOf(kind).key;
  const q = useAsync(async () => {
    const [logs, before, beforePrev] = await Promise.all([
      baby.range(kid.slot, prev.from.toISOString(), p.to.toISOString()),
      baby.growthBefore(kid.slot, p.from.toISOString()),
      baby.growthBefore(kid.slot, prev.from.toISOString()),
    ]);
    const now = Date.now();
    const inP = logs.filter((l) => Date.parse(l.at) >= p.from.getTime());
    return { cur: summarize(logs, p, before, now), prev: summarize(logs, prev, beforePrev, now), empty: !inP.length, inP };
  }, [kid.slot, p.key, kind]);

  // idade no fim do período (ou hoje)
  const ageAt = kid.birthDate ? ageLabel(kid.birthDate, isCurrent ? new Date() : new Date(p.to.getTime() - 1)) : null;

  async function share() {
    if (!q.data) return;
    const text = summaryText(kid.name, p, q.data.cur, ageAt);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${kid.name} · resumo`, text });
        return;
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("Resumo copiado 📋");
    } catch {
      toast("Não foi possível copiar", "err");
    }
  }

  return (
    <Modal open onClose={onClose} title={`📊 ${kid.name} · resumo`}>
      <div className="space-y-4">
        <div className="seg w-full text-sm">
          {(
            [
              ["dia", "Dia"],
              ["semana", "Semana"],
              ["mes", "Mês"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => onChange(k)} className="flex-1">
              {l}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="icon-btn" aria-label="Período anterior" onClick={() => onChange(kind, prev.key)}>
            ‹
          </button>
          <div className="text-center">
            <p className="font-bold first-letter:uppercase">{p.label}</p>
            <p className="text-xs text-muted">{[isCurrent ? (kind === "dia" ? "hoje, até agora" : "em curso, até hoje") : null, ageAt].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" className="icon-btn disabled:opacity-30" aria-label="Período seguinte" disabled={isCurrent} onClick={() => onChange(kind, shiftPeriod(p, 1).key)}>
            ›
          </button>
        </div>

        {q.error ? (
          <ErrorCard message={q.error} />
        ) : !q.data ? (
          <Skeleton className="h-72" />
        ) : q.data.empty ? (
          <p className="rounded-2xl bg-soft p-5 text-center text-sm text-muted">Nada registado neste período.</p>
        ) : (
          <Body p={p} s={q.data.cur} prev={q.data.prev} logs={q.data.inP} partial={isCurrent} />
        )}

        <button type="button" className="btn w-full" disabled={!q.data || q.data.empty} onClick={share}>
          Partilhar / copiar resumo
        </button>
      </div>
    </Modal>
  );
}

function Body({ p, s, prev, logs, partial }: { p: Period; s: Summary; prev: Summary; logs: BabyLog[]; partial: boolean }) {
  const isDay = p.kind === "dia";
  // um dia a meio não se compara com o dia anterior inteiro
  const hasPrev = !(isDay && partial) && prev.feeds + prev.wet + prev.dirty + prev.sleepS + prev.colics > 0;
  const d = (cur: number, p: number, fmt?: (x: number) => string) => (hasPrev ? delta(cur, p, fmt) : null);
  const per = isDay ? "" : " / dia";
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <Tile emoji="🤱" label={`alimentações${per}`} value={f1(perDay(s.feeds, s))} delta={d(perDay(s.feeds, s), perDay(prev.feeds, prev))} hint={isDay ? "ref. 8–12" : undefined} />
        <Tile emoji="💧" label={`fraldas molhadas${per}`} value={f1(perDay(s.wet, s))} delta={d(perDay(s.wet, s), perDay(prev.wet, prev))} hint={isDay ? "ref. ≥ 6" : undefined} />
        <Tile emoji="💩" label={`cocós${per}`} value={f1(perDay(s.dirty, s))} delta={d(perDay(s.dirty, s), perDay(prev.dirty, prev))} />
        <Tile emoji="😴" label={`sono registado${per}`} value={s.sleepS ? minFmt(perDay(s.sleepS, s)) : "—"} delta={s.sleepS ? d(perDay(s.sleepS, s), perDay(prev.sleepS, prev), minFmt) : null} />
      </div>

      {isDay && <DayStrip p={p} logs={logs} />}

      <Section title="Alimentação">
        <Row l="Mamadas" v={s.breast ? `${s.breast} · ${fmtDur(s.breastS / s.breast)} em média${isDay ? ` · ${fmtDur(s.breastS)} ao todo` : ""}` : "—"} />
        {s.bottles > 0 && <Row l="Biberões" v={`${s.bottles} · ${s.ml} ml${isDay ? "" : ` (${Math.round(s.ml / s.days)} ml/dia)`}`} />}
        {isDay && s.firstFeedAt && <Row l="Primeira / última" v={`${hhmm(s.firstFeedAt)} · ${hhmm(s.lastFeedAt!)}`} />}
        {s.maxFeedGapS > 0 && <Row l="Maior intervalo" v={fmtDur(s.maxFeedGapS)} warn={isDay && s.maxFeedGapS > 4 * 3600} />}
        {s.pumpMl > 0 && <Row l="Leite extraído" v={`${s.pumpMl} ml`} />}
        {s.painAvg != null && <Row l="Dor a amamentar" v={`média ${f1(s.painAvg)}/10 · máx. ${s.painMax}/10`} />}
        {s.signs.length > 0 && <Row l="Sinais na mama" v={s.signs.map((x) => BREAST_SIGNS.find((b) => b.k === x)?.label.split(" /")[0] ?? x).join(", ").toLowerCase()} />}
      </Section>

      {(s.colics > 0 || prev.colics > 0) && (
        <Section title="Cólicas">
          <Row l="Episódios" v={`${s.colics}${hasPrev && prev.colics ? ` (antes ${prev.colics})` : ""}`} />
          <Row l="Tempo a chorar" v={s.colicS ? (isDay ? fmtDur(s.colicS) : `${fmtDur(s.colicS)} · ${fmtDur(s.colicS / Math.max(1, s.colicDays))} por dia com cólicas`) : "—"} />
          {!isDay && <Row l="Dias com cólicas" v={`${s.colicDays} de ${s.days}${s.colicDays3h ? ` · ${s.colicDays3h} com ≥ 3 h` : ""}`} />}
          {s.colicForte > 0 && <Row l="Fortes" v={String(s.colicForte)} />}
          {s.helped.length > 0 && <Row l="O que ajudou" v={s.helped.slice(0, 4).map((h) => `${h.label.toLowerCase()} (${h.n})`).join(", ")} />}
        </Section>
      )}

      <Section title="Corpo e cuidados">
        {s.weight ? (
          <Row
            l="Peso"
            v={`${(s.weight.to / 1000).toFixed(3).replace(".", ",")} kg · ${s.weight.to - s.weight.from >= 0 ? "+" : "−"}${Math.abs(Math.round(s.weight.to - s.weight.from))} g (${Math.round(((s.weight.to - s.weight.from) / Math.max(1, s.weight.days)) * 7)} g/sem.)`}
          />
        ) : (
          <Row l="Peso" v="sem pesagens suficientes" />
        )}
        <Row l="Banhos" v={s.baths ? `${s.baths}${s.hairWash ? ` · ${s.hairWash} com cabeça` : ""}` : "—"} />
        {s.longestSleepS > 0 && <Row l="Sono mais longo" v={fmtDur(s.longestSleepS)} />}
        {s.tempMax != null && <Row l="Temperatura máx." v={`${f1(s.tempMax)} °C${s.fevers ? ` · ${s.fevers}× febre` : ""}`} warn={s.fevers > 0} />}
        {s.meds.length > 0 && <Row l="Medicamentos" v={s.meds.map((m) => `${m.name} ×${m.n}`).join(", ")} />}
      </Section>

      {s.notes.length > 0 && (
        <Section title="Notas">
          {s.notes.map((n, i) => (
            <p key={i} className="py-1.5 text-sm">
              <span className="text-muted">{new Date(n.at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" })} · </span>
              {n.text}
            </p>
          ))}
        </Section>
      )}
      {hasPrev && <p className="text-[11px] text-muted">{isDay ? "Variações em relação ao dia anterior." : "Variações em relação ao período anterior, por dia."}</p>}
    </div>
  );
}

function Tile({ emoji, label, value, delta, hint }: { emoji: string; label: string; value: string; delta: string | null; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-xs font-semibold text-muted">
        {emoji} {label}
      </p>
      <p className="tnum mt-0.5 text-xl font-bold tracking-tight">
        {value}
        {delta && delta !== "=" && <span className="ml-1.5 text-xs font-semibold text-muted">{delta}</span>}
      </p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line px-4 py-2">
      <p className="pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <div className="divide-y divide-line">{children}</div>
    </div>
  );
}

function Row({ l, v, warn }: { l: string; v: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <span className="shrink-0 text-muted">{l}</span>
      <span className={`text-right font-semibold ${warn ? "text-danger" : ""}`}>{v}</span>
    </div>
  );
}

/** o dia em 24 h: sono e cólicas como barras, alimentações e fraldas como marcas */
function DayStrip({ p, logs }: { p: Period; logs: BabyLog[] }) {
  const from = p.from.getTime();
  const span = p.to.getTime() - from;
  const x = (iso: string) => Math.max(0, Math.min(100, ((Date.parse(iso) - from) / span) * 100));
  const end = (l: BabyLog) => l.endAt ?? new Date(Math.min(Date.now(), p.to.getTime())).toISOString();
  const lanes: { label: string; color: string; items: BabyLog[]; bar?: boolean }[] = [
    { label: "🤱", color: "var(--accent)", items: logs.filter((l) => l.kind === "feed" || l.kind === "bottle") },
    { label: "🧷", color: "#3f9bd8", items: logs.filter((l) => l.kind === "diaper") },
    { label: "😴", color: "#7b6fd0", items: logs.filter((l) => l.kind === "sleep"), bar: true },
    { label: "😣", color: "#d07a5a", items: logs.filter((l) => l.kind === "colic"), bar: true },
  ].filter((ln) => ln.items.length);
  if (!lanes.length) return null;
  return (
    <div className="rounded-2xl border border-line px-4 py-3">
      <p className="pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">O dia em 24 h</p>
      <div className="space-y-1.5">
        {lanes.map((ln) => (
          <div key={ln.label} className="flex items-center gap-2">
            <span className="w-5 text-center text-sm">{ln.label}</span>
            <div className="relative h-4 flex-1 rounded bg-soft">
              {ln.items.map((l) => {
                const a = x(l.at);
                const title = `${KIND_META[l.kind].label} · ${hhmm(l.at)}`;
                if (ln.bar) {
                  const b = x(end(l));
                  return <span key={l.id} title={title} className="absolute inset-y-0 rounded" style={{ left: `${a}%`, width: `${Math.max(0.8, b - a)}%`, background: ln.color }} />;
                }
                const dur = l.kind === "feed" && l.endAt ? x(l.endAt) - a : 0;
                const poo = l.kind === "diaper" && l.data?.poo;
                return (
                  <span
                    key={l.id}
                    title={title}
                    className="absolute inset-y-0.5 rounded-sm"
                    style={{ left: `${a}%`, width: `${Math.max(0.9, dur)}%`, background: poo ? "#c98a12" : ln.color }}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="ml-7 mt-1 flex justify-between text-[10px] text-muted">
        {["0h", "6h", "12h", "18h", "24h"].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  );
}
