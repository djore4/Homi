/**
 * Diário de um ativo: resultado dia a dia desde a primeira compra da posição atual.
 * Serve para ações/ETFs (fechos do Yahoo + ordens da T212) e para PPR (cotações e entregas registadas à mão).
 *
 * Resultado de um dia = valor no fecho − valor no fecho anterior − dinheiro que entrou (compras − vendas).
 * Somado ao longo dos dias dá o ganho total (realizado + por realizar). Em moeda estrangeira converte-se
 * ao câmbio de hoje, por isso não inclui o efeito do câmbio (a T212 mostra-o à parte).
 */

export interface JExec {
  at: string; // ISO (ou yyyy-mm-dd no PPR)
  d: string; // dia local da bolsa
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  /** quantidade anterior ao histórico disponível (a T212 só devolve as últimas ordens) */
  synthetic?: boolean;
}

export type Mark = "open" | "best" | "worst" | "peak" | "trough" | "big" | "sell";

export interface JDay {
  d: string;
  n: number; // dia N (de calendário) desde a abertura
  close: number;
  prevClose: number | null;
  pct: number | null;
  benchPct: number | null;
  pnl: number; // € no dia
  cum: number; // € acumulado
  qty: number; // posição no fim do dia
  avg: number; // preço médio no fim do dia
  execs: JExec[];
  bought: number;
  sold: number;
  marks: Mark[];
  live: boolean; // dia em curso (preço ao vivo)
  intraday: { t: number; c: number }[];
}

export interface Journal {
  days: JDay[]; // do mais antigo para o mais recente
  start: string;
  total: number;
  realized: number;
  unrealized: number;
  best: JDay | null;
  worst: JDay | null;
  peak: number;
  trough: number;
  buys: number;
  sells: number;
  bought: number;
  firstPrice: number | null;
  lastPrice: number | null;
  qty: number;
  avg: number;
  synthetic: number; // quantidade sem histórico de ordens
}

export interface JournalInput {
  daily: { d: string; c: number }[];
  execs: { at: string; side: "BUY" | "SELL"; qty: number; price: number }[];
  /** unidades da moeda por 1 EUR (1 em EUR) */
  fx: number;
  gmtoffset?: number; // segundos (bolsa)
  bench?: { d: string; c: number }[] | null;
  intraday?: { t: number; c: number }[];
  livePrice?: number | null;
  qtyNow?: number | null;
  since?: string | null; // 1.ª compra da posição atual
  today?: string;
}

const EPS = 1e-6;
const localDay = (ms: number, off: number) => new Date(ms + off * 1000).toISOString().slice(0, 10);

export function buildJournal(inp: JournalInput): Journal | null {
  const off = inp.gmtoffset ?? 0;
  const fx = inp.fx > 0 ? inp.fx : 1;
  const today = inp.today ?? localDay(Date.now(), off);
  let execs: JExec[] = inp.execs
    .filter((e) => e.at && e.qty > 0 && e.price > 0)
    .map((e) => ({ ...e, d: /^\d{4}-\d{2}-\d{2}$/.test(e.at) ? e.at : localDay(Date.parse(e.at), off) }))
    .sort((a, b) => a.at.localeCompare(b.at));

  // só a posição atual: ignora ordens anteriores à primeira compra dela (posições já fechadas)
  const since = inp.since ? (/^\d{4}-\d{2}-\d{2}$/.test(inp.since) ? inp.since : localDay(Date.parse(inp.since), off)) : null;
  if (since) execs = execs.filter((e) => e.d >= since);

  // se as ordens não explicam a quantidade atual, o que falta já existia antes do histórico
  const net = execs.reduce((s, e) => s + (e.side === "BUY" ? e.qty : -e.qty), 0);
  const missing = inp.qtyNow != null ? inp.qtyNow - net : 0;
  const start = since ?? execs[0]?.d ?? null;
  if (!start || !inp.daily.length) return null;
  const firstClose = inp.daily.find((x) => x.d >= start)?.c ?? inp.daily[inp.daily.length - 1].c;
  if (missing > EPS * Math.max(1, inp.qtyNow ?? 1)) {
    execs.unshift({ at: start, d: start, side: "BUY", qty: missing, price: firstClose, synthetic: true });
  }

  const benchMap = new Map<string, number>();
  const bench = inp.bench ?? [];
  for (let i = 1; i < bench.length; i++) benchMap.set(bench[i].d, (bench[i].c / bench[i - 1].c - 1) * 100);

  const intraByDay = new Map<string, { t: number; c: number }[]>();
  for (const p of inp.intraday ?? []) {
    const d = localDay(p.t, off);
    (intraByDay.get(d) ?? intraByDay.set(d, []).get(d)!).push(p);
  }

  // fechos a partir do início (com o fecho anterior, se existir) + dia de hoje se só houver preço ao vivo
  const closes = [...inp.daily];
  if (inp.livePrice && closes.length && closes[closes.length - 1].d < today && intraByDay.has(today)) {
    closes.push({ d: today, c: inp.livePrice });
  }
  const startIdx = closes.findIndex((x) => x.d >= start);
  if (startIdx < 0) {
    // compras depois do último fecho (ex.: PPR sem cotação nova): dia com o último preço conhecido
    closes.push({ d: execs[execs.length - 1]?.d ?? start, c: closes[closes.length - 1].c });
  }
  const from = startIdx < 0 ? closes.length - 1 : startIdx;
  const lastExecDay = execs[execs.length - 1]?.d;
  if (lastExecDay && lastExecDay > closes[closes.length - 1].d) closes.push({ d: lastExecDay, c: closes[closes.length - 1].c });

  let q = 0;
  let avg = 0;
  let realized = 0;
  let cum = 0;
  let k = 0; // próxima ordem por aplicar
  const days: JDay[] = [];
  for (let i = from; i < closes.length; i++) {
    const { d, c } = closes[i];
    const prev = i > 0 ? closes[i - 1].c : null;
    const isLast = i === closes.length - 1;
    const close = isLast && d === today && inp.livePrice ? inp.livePrice : c;
    const qPrev = q;
    const dayExecs: JExec[] = [];
    let cashIn = 0;
    let bought = 0;
    let sold = 0;
    while (k < execs.length && (execs[k].d <= d || isLast)) {
      const e = execs[k++];
      dayExecs.push(e);
      if (e.side === "BUY") {
        avg = q + e.qty > 0 ? (avg * q + e.qty * e.price) / (q + e.qty) : 0;
        q += e.qty;
        cashIn += e.qty * e.price;
        if (!e.synthetic) bought += e.qty;
      } else {
        const sq = Math.min(e.qty, q);
        realized += sq * (e.price - avg);
        q -= sq;
        cashIn -= sq * e.price;
        sold += sq;
        if (q < EPS) {
          q = 0;
          avg = 0;
        }
      }
    }
    const pnl = (q * close - qPrev * (prev ?? close) - cashIn) / fx;
    cum += pnl;
    days.push({
      d,
      n: Math.round((Date.parse(d) - Date.parse(closes[from].d)) / 864e5) + 1,
      close,
      prevClose: prev,
      pct: prev ? (close / prev - 1) * 100 : null,
      benchPct: benchMap.get(d) ?? null,
      pnl,
      cum,
      qty: q,
      avg,
      execs: dayExecs,
      bought,
      sold,
      marks: [],
      live: d === today,
      intraday: intraByDay.get(d) ?? [],
    });
  }
  if (!days.length) return null;

  // marcos
  days[0].marks.push("open");
  let best: JDay | null = null;
  let worst: JDay | null = null;
  let peak = 0;
  let trough = 0;
  for (const x of days) {
    if (x !== days[0] && (!best || x.pnl > best.pnl)) best = x;
    if (x !== days[0] && (!worst || x.pnl < worst.pnl)) worst = x;
    if (days.indexOf(x) > 2 && x.cum > peak && x.cum > 0) x.marks.push("peak");
    if (days.indexOf(x) > 2 && x.cum < trough && x.cum < 0) x.marks.push("trough");
    peak = Math.max(peak, x.cum);
    trough = Math.min(trough, x.cum);
    if (x.pct != null && Math.abs(x.pct) >= 5) x.marks.push("big");
    if (x.sold > 0) x.marks.push("sell");
  }
  if (best && best.pnl > 0) best.marks.push("best");
  if (worst && worst.pnl < 0) worst.marks.push("worst");
  // "novo máximo/mínimo" só no último de cada sequência, para não marcar dias seguidos
  for (let i = 0; i < days.length - 1; i++) {
    for (const m of ["peak", "trough"] as const) {
      if (days[i].marks.includes(m) && days[i + 1].marks.includes(m)) days[i].marks = days[i].marks.filter((x) => x !== m);
    }
  }

  const last = days[days.length - 1];
  const real = execs.filter((e) => !e.synthetic);
  return {
    days,
    start: days[0].d,
    total: cum,
    realized: realized / fx,
    unrealized: (q * (last.close - avg)) / fx,
    best: best && best.pnl > 0 ? best : null,
    worst: worst && worst.pnl < 0 ? worst : null,
    peak,
    trough,
    buys: real.filter((e) => e.side === "BUY").length,
    sells: real.filter((e) => e.side === "SELL").length,
    bought: real.filter((e) => e.side === "BUY").reduce((s, e) => s + e.qty, 0),
    firstPrice: real.find((e) => e.side === "BUY")?.price ?? days[0].close,
    lastPrice: last.close,
    qty: q,
    avg,
    synthetic: missing > EPS ? missing : 0,
  };
}
