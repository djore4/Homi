import { category } from "./categories";
import { contractStatus, inDays, longDate, priceInfo } from "./contracts";
import { currentMonth, money, monthKey, monthLabel } from "./format";
import { addDays, occurrences, todayIso, whenLabel } from "./agenda";
import type { Activity, Contract, Expense, FamilyEvent, UserId } from "./types";

export interface Notice {
  /** chave estável: o mesmo aviso não volta depois de dispensado, mas um novo patamar (7 dias, atraso) volta */
  key: string;
  tone: "danger" | "warn" | "info";
  emoji: string;
  title: string;
  body: string;
  href: string;
  /** só na atividade: quem fez e quando */
  who?: UserId;
  at?: string;
}

const TONE_ORDER = { danger: 0, warn: 1, info: 2 } as const;

/** Avisos calculados a partir dos dados: prazos de contratos, aumentos de preço e despesas fixas lançadas. */
export function buildNotices(contracts: Contract[], expenses: Expense[], today = new Date()): Notice[] {
  const out: Notice[] = [];
  for (const c of contracts) {
    if (!c.active) continue;
    const emoji = category(c.category).emoji;
    const href = `/contratos/editar/?id=${c.id}`;
    const st = contractStatus(c, today);
    const what = c.autoRenew ? "renova" : "a fidelização acaba";

    if (st.kind === "free") {
      out.push({
        key: `ct:${c.id}:free:${st.end}`,
        tone: "info",
        emoji,
        title: `${c.provider}: fidelização terminou`,
        body: `Acabou a ${longDate(st.end!)}. Podes mudar de operador ou negociar sem penalização.`,
        href,
      });
    } else if (st.kind === "deadline") {
      const days = st.daysToDeadline!;
      if (st.level === "late" && c.autoRenew) {
        out.push({
          key: `ct:${c.id}:${st.end}:late`,
          tone: "danger",
          emoji,
          title: `${c.provider}: passou o prazo para cancelar`,
          body: `O pré-aviso era até ${longDate(st.deadline!)}. Renova a ${longDate(st.end!)}, salvo acordo com o fornecedor.`,
          href,
        });
      } else if (st.level === "late" || st.level === "urgent" || st.level === "soon") {
        const tier = st.level === "soon" ? "30" : "7";
        out.push({
          key: `ct:${c.id}:${st.end}:${tier}`,
          tone: st.level === "soon" ? "warn" : "danger",
          emoji,
          title: `${c.provider}: ${days >= 0 ? `decidir ${inDays(days)}` : `${what} ${inDays(st.daysToEnd!)}`}`,
          body:
            days >= 0
              ? `Para cancelar ou negociar, avisa até ${longDate(st.deadline!)}${c.noticeDays ? ` (${c.noticeDays} dias antes)` : ""}. ${c.autoRenew ? "Renova" : "Fidelização acaba"} a ${longDate(st.end!)}.`
              : `${c.autoRenew ? "Renova" : "A fidelização acaba"} a ${longDate(st.end!)}.`,
          href,
        });
      }
    }

    const p = priceInfo(c, expenses);
    if (p && p.vsContract != null && p.vsContract >= 5) {
      out.push({
        key: `ct:${c.id}:price:${p.last.id}`,
        tone: "warn",
        emoji,
        title: `${c.provider}: a fatura subiu ${Math.round(p.vsContract)}%`,
        body: `Última fatura ${money(p.last.amount)} vs. ${money(c.monthlyPrice!)} contratados. Bom argumento para negociar.`,
        href,
      });
    }
  }

  // despesas fixas lançadas este mês
  const m = currentMonth();
  const fixed = expenses.filter((e) => e.source === "fixa" && monthKey(e.date) === m);
  if (fixed.length) {
    const total = fixed.reduce((s, e) => s + e.amount, 0);
    out.push({
      key: `fx:${m}`,
      tone: "info",
      emoji: "🔁",
      title: `${fixed.length} ${fixed.length === 1 ? "despesa fixa lançada" : "despesas fixas lançadas"} em ${monthLabel(m, false)}`,
      body: `${fixed.map((e) => e.description).join(", ")} · ${money(total)} no total.`,
      href: `/?mes=${m}#despesas`,
    });
  }

  return out.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
}

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias". */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ontem" : `há ${d} dias`;
}

/**
 * Atividade da outra pessoa como avisos. Itens acrescentados a uma lista juntam-se ao aviso enquanto
 * não for visto; depois de visto, a base de dados cria um novo (chave nova, volta a acender o sino).
 */
export function activityNotices(acts: Activity[]): Notice[] {
  return acts.map((a) => ({
    key: `act:${a.id}`,
    tone: "info",
    emoji: a.emoji,
    title: a.title,
    body: a.body,
    href: a.href,
    who: a.actor,
    at: a.updatedAt,
  }));
}

/** Lembretes da agenda: o que há hoje e amanhã (da família e da própria pessoa, não da outra). */
export function eventNotices(events: FamilyEvent[], me: UserId, today = todayIso()): Notice[] {
  const tomorrow = addDays(today, 1);
  return occurrences(events, [], today, tomorrow)
    .filter((o) => o.who !== (me === "a" ? "b" : "a"))
    .filter((o) => o.start === today || o.start === tomorrow)
    .map((o) => ({
      key: `ev:${o.key}`,
      tone: o.start === today ? "warn" : "info",
      emoji: o.emoji,
      title: `${o.start === today ? "Hoje" : "Amanhã"}: ${o.title}`,
      body: [whenLabel(o), o.location].filter(Boolean).join(" · "),
      href: `/agenda/?dia=${o.start}`,
    }));
}
