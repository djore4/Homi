"use client";

import type { ReactNode } from "react";
import { ageLabel, BREAST_SIGNS, baby, fmtDur, type Kid } from "@/lib/baby";
import { delta, perDay, periodFromKey, periodOf, shiftPeriod, summarize, summaryText, type PeriodKind, type Summary } from "@/lib/babySummary";
import { useAsync } from "@/lib/useAsync";
import { Modal } from "@/components/Modal";
import { ErrorCard, Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

const f1 = (x: number) => x.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
const minFmt = (sec: number) => fmtDur(sec);

/** Resumo da semana ou do mês, com comparação com o período anterior e texto para partilhar. */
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
    return { cur: summarize(logs, p, before, now), prev: summarize(logs, prev, beforePrev, now), empty: !logs.some((l) => Date.parse(l.at) >= p.from.getTime()) };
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
            <p className="text-xs text-muted">{[isCurrent ? "em curso, até hoje" : null, ageAt].filter(Boolean).join(" · ")}</p>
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
          <Body s={q.data.cur} prev={q.data.prev} />
        )}

        <button type="button" className="btn w-full" disabled={!q.data || q.data.empty} onClick={share}>
          Partilhar / copiar resumo
        </button>
      </div>
    </Modal>
  );
}

function Body({ s, prev }: { s: Summary; prev: Summary }) {
  const hasPrev = prev.feeds + prev.wet + prev.dirty + prev.sleepS + prev.colics > 0;
  const d = (cur: number, p: number, fmt?: (x: number) => string) => (hasPrev ? delta(cur, p, fmt) : null);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <Tile emoji="🤱" label="alimentações / dia" value={f1(perDay(s.feeds, s))} delta={d(perDay(s.feeds, s), perDay(prev.feeds, prev))} />
        <Tile emoji="💧" label="fraldas molhadas / dia" value={f1(perDay(s.wet, s))} delta={d(perDay(s.wet, s), perDay(prev.wet, prev))} />
        <Tile emoji="💩" label="cocós / dia" value={f1(perDay(s.dirty, s))} delta={d(perDay(s.dirty, s), perDay(prev.dirty, prev))} />
        <Tile emoji="😴" label="sono registado / dia" value={s.sleepS ? minFmt(perDay(s.sleepS, s)) : "—"} delta={s.sleepS ? d(perDay(s.sleepS, s), perDay(prev.sleepS, prev), minFmt) : null} />
      </div>

      <Section title="Alimentação">
        <Row l="Mamadas" v={s.breast ? `${s.breast} · ${fmtDur(s.breastS / s.breast)} em média` : "—"} />
        {s.bottles > 0 && <Row l="Biberões" v={`${s.bottles} · ${s.ml} ml (${Math.round(s.ml / s.days)} ml/dia)`} />}
        {s.pumpMl > 0 && <Row l="Leite extraído" v={`${s.pumpMl} ml`} />}
        {s.painAvg != null && <Row l="Dor a amamentar" v={`média ${f1(s.painAvg)}/10 · máx. ${s.painMax}/10`} />}
        {s.signs.length > 0 && <Row l="Sinais na mama" v={s.signs.map((x) => BREAST_SIGNS.find((b) => b.k === x)?.label.split(" /")[0] ?? x).join(", ").toLowerCase()} />}
      </Section>

      {(s.colics > 0 || prev.colics > 0) && (
        <Section title="Cólicas">
          <Row l="Episódios" v={`${s.colics}${hasPrev && prev.colics ? ` (antes ${prev.colics})` : ""}`} />
          <Row l="Tempo a chorar" v={s.colicS ? `${fmtDur(s.colicS)} · ${fmtDur(s.colicS / Math.max(1, s.colicDays))} por dia com cólicas` : "—"} />
          <Row l="Dias com cólicas" v={`${s.colicDays} de ${s.days}${s.colicDays3h ? ` · ${s.colicDays3h} com ≥ 3 h` : ""}`} />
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
      {hasPrev && <p className="text-[11px] text-muted">Variações em relação ao período anterior, por dia.</p>}
    </div>
  );
}

function Tile({ emoji, label, value, delta }: { emoji: string; label: string; value: string; delta: string | null }) {
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-xs font-semibold text-muted">
        {emoji} {label}
      </p>
      <p className="tnum mt-0.5 text-xl font-bold tracking-tight">
        {value}
        {delta && delta !== "=" && <span className="ml-1.5 text-xs font-semibold text-muted">{delta}</span>}
      </p>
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
