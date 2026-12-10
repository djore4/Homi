import { category } from "./categories";
import { contractStatus, inDays, longDate, priceInfo } from "./contracts";
import { currentMonth, money, monthKey, monthLabel } from "./format";
import { addDays, occurrences, todayIso, whenLabel } from "./agenda";
import type { Activity, Contract, Expense, FamilyEvent, UserId } from "./types";
import { baby, isBaby, type Kid } from "./baby";
import { lastClosed } from "./babySummary";
import { meals as mealsDb, SLOT_LABEL, weekStart } from "./meals";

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

/**
 * Resumos automáticos do bebé: à segunda-feira aparece no sino o resumo da semana que acabou
 * e nos primeiros 10 dias do mês o do mês anterior (só se houver registos nesse período).
 * Abre o resumo no separador Bebé; quem já viu não volta a ver (casa_notice_dismissed).
 */
export async function babySummaryNotices(today = new Date()): Promise<Notice[]> {
  const kids = await baby.kids();
  // o bebé: o que nasceu mais recentemente, se ainda for bebé (< 3 anos)
  const kid: Kid | undefined = kids.filter((k) => k.birthDate && isBaby(k, today)).sort((a, b) => b.birthDate!.localeCompare(a.birthDate!))[0];
  if (!kid) return [];
  const out: Notice[] = [];
  const w = lastClosed("semana", today);
  const m = lastClosed("mes", today);
  const [hasW, hasM] = await Promise.all([
    baby.hasLogs(kid.slot, w.from.toISOString(), w.to.toISOString()),
    today.getDate() <= 10 ? baby.hasLogs(kid.slot, m.from.toISOString(), m.to.toISOString()) : Promise.resolve(false),
  ]);
  if (hasW)
    out.push({
      key: `bb:sem:${kid.slot}:${w.key}`,
      tone: "info",
      emoji: "📊",
      title: `${kid.name}: resumo da semana`,
      body: `Mamadas, fraldas, sono, cólicas e banhos de ${w.label}, com a comparação com a semana anterior.`,
      href: `/bebe/?resumo=semana&p=${w.key}`,
    });
  if (hasM)
    out.push({
      key: `bb:mes:${kid.slot}:${m.key}`,
      tone: "info",
      emoji: "🗓️",
      title: `${kid.name}: resumo de ${m.from.toLocaleDateString("pt-PT", { month: "long" })}`,
      body: "O mês num só ecrã, pronto a partilhar (por exemplo, para a consulta).",
      href: `/bebe/?resumo=mes&p=${m.key}`,
    });
  return out;
}

/**
 * Refeições no sino:
 * - na véspera de um prato que precisa de preparação (descongelar, demolhar, marinar);
 * - a partir das 16h, se ainda não há jantar decidido para hoje;
 * - de sexta a domingo, se a semana seguinte tem menos de 3 jantares planeados.
 * Os dois últimos só para quem usa o plano (alguma refeição nos últimos 14 dias), para não fazer barulho.
 */
export async function mealNotices(now = new Date()): Promise<Notice[]> {
  const today = todayIso();
  const tomorrow = addDays(today, 1);
  const nextWeek = addDays(weekStart(today), 7);
  const [plan, dishes] = await Promise.all([mealsDb.range(addDays(today, -14), addDays(nextWeek, 6)), mealsDb.dishes()]);
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const out: Notice[] = [];
  for (const m of plan.filter((x) => x.day === tomorrow && x.status === "casa" && x.dishId)) {
    const d = byId.get(m.dishId!);
    if (!d?.prepAhead) continue;
    out.push({
      key: `ml:prep:${m.day}:${m.slot}:${d.id}`,
      tone: "warn",
      emoji: "🧊",
      title: `Amanhã ao ${SLOT_LABEL[m.slot].toLowerCase()}: ${d.name}`,
      body: "Precisa de preparação na véspera: tirar do congelador, demolhar ou marinar hoje.",
      href: "/refeicoes/",
    });
  }
  const used = plan.some((x) => x.day >= addDays(today, -14) && x.day <= today);
  if (!used) return out;
  if (now.getHours() >= 16 && !plan.some((x) => x.day === today && x.slot === "jantar")) {
    out.push({
      key: `ml:hoje:${today}`,
      tone: "info",
      emoji: "🍽️",
      title: "Ainda não há jantar decidido para hoje",
      body: "Há sugestões a contar com o que comeram nos últimos dias.",
      href: "/refeicoes/",
    });
  }
  const dow = now.getDay(); // 5 sexta, 6 sábado, 0 domingo
  if ([5, 6, 0].includes(dow)) {
    const dinners = plan.filter((x) => x.day >= nextWeek && x.day <= addDays(nextWeek, 6) && x.slot === "jantar").length;
    if (dinners < 3)
      out.push({
        key: `ml:semana:${nextWeek}`,
        tone: "info",
        emoji: "🗓️",
        title: "A próxima semana ainda não tem refeições",
        body: "O ✨ Planear por mim propõe a semana inteira; depois a lista de compras sai dos pratos escolhidos.",
        href: `/refeicoes/?semana=${nextWeek}`,
      });
  }
  return out;
}
