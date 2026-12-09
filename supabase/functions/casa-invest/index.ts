// casa-invest — tab "Investimentos" do Homi.
// Só responde a utilizadores autenticados cujo email esteja em public.casa_members (membros do Homi).
// POST { action, ... }:
//   t212 { force? }          -> carteira Trading 212 (reaproveita a cache public.pf_cache do Asset Manager)
//   position { ticker, range } -> detalhe: gráfico (Yahoo), ordens da T212, dividendos, máx/mín 52 semanas
//   journal { ticker, since }  -> diário: fechos diários desde a 1.ª compra, intradiário de 5 dias, índice de referência, ordens
//   ppr-get                  -> { funds, rev }  (tabela public.am_ppr, partilhada com o Asset Manager)
//   ppr-op { op }            -> aplica uma operação aos PPR e devolve { funds, rev }
// Operações em vez de "gravar tudo": o servidor aplica-as sobre a versão atual (com controlo de `rev`),
// por isso não há conflitos com o Asset Manager e campos desconhecidos (ex.: pxh) mantêm-se.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supa = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

/* ───────────────────────── Trading 212 ───────────────────────── */
const FRESH_MS = 60_000; // dentro disto serve a cache sem tocar na T212
const FORCE_MIN_MS = 5_000; // limite da T212 (~1 pedido / 5 s)
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

async function getJson(url: string, headers: Record<string, string>, ms = 8000) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
  const text = await r.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch (_e) { /* não-JSON */ }
  return { ok: r.ok, status: r.status, data, text };
}

async function cacheGet(k: string): Promise<{ v: any; at: number } | null> {
  const { data } = await supa.from("pf_cache").select("v,at").eq("k", k).maybeSingle();
  return data ? { v: data.v, at: Date.parse(data.at) } : null;
}

async function t212(force: boolean) {
  const apiKey = Deno.env.get("T212_API_KEY") ?? "";
  const apiSecret = Deno.env.get("T212_API_SECRET") ?? "";
  const env = (Deno.env.get("T212_ENV") ?? "live").toLowerCase();
  const base = env === "demo" ? "https://demo.trading212.com/api/v0" : "https://live.trading212.com/api/v0";
  const headers = { Authorization: apiSecret ? "Basic " + btoa(`${apiKey}:${apiSecret}`) : apiKey };

  const [cached, instr] = await Promise.all([cacheGet("t212:portfolio"), cacheGet("t212:instruments")]);
  const age = cached ? Date.now() - cached.at : Infinity;
  let snap = cached?.v ?? null;
  let at = cached?.at ?? 0;
  let stale = false;
  let staleReason: string | null = null;

  if (apiKey && age >= (force ? FORCE_MIN_MS : FRESH_MS)) {
    try {
      const [pos, summary] = await Promise.all([
        getJson(`${base}/equity/portfolio`, headers),
        getJson(`${base}/equity/account/summary`, headers),
      ]);
      if (!pos.ok || !Array.isArray(pos.data)) throw new Error(`T212 ${pos.status}`);
      let account = snap?.account ?? null;
      if (summary.ok && summary.data) {
        const s = summary.data;
        account = {
          currency: s.currency ?? null,
          total: num(s.totalValue),
          invested: num(s.investments?.totalCost),
          ppl: num(s.investments?.unrealizedProfitLoss),
          free: num(s.cash?.availableToTrade),
          value: num(s.investments?.currentValue),
        };
      }
      snap = { positions: pos.data, account, accountError: null };
      at = Date.now();
      // mesma chave/forma que o get-t212-portfolio: o Asset Manager também beneficia
      await supa.from("pf_cache").upsert({ k: "t212:portfolio", v: snap, at: new Date(at).toISOString() });
    } catch (e) {
      if (!snap) throw e;
      stale = true;
      staleReason = (e as Error).message;
    }
  } else if (!apiKey && !snap) {
    throw new Error("T212_API_KEY não configurada");
  }

  const map: Record<string, any> = instr?.v ?? {};
  const raw = (snap?.positions ?? []).map((p: any) => {
    const i = map[p.ticker] ?? {};
    return {
      ticker: String(p.ticker),
      code: shortCode(String(p.ticker)),
      name: i.name ?? i.shortName ?? shortCode(String(p.ticker)),
      short: i.shortName ?? shortCode(String(p.ticker)),
      isin: i.isin ?? null,
      type: i.type ?? null,
      currency: i.currencyCode ?? null,
      quantity: num(p.quantity),
      avgPrice: num(p.averagePrice),
      price: num(p.currentPrice),
      ppl: num(p.ppl),
      fxPpl: num(p.fxPpl),
      since: p.initialFillDate ?? null,
    };
  });

  // câmbio (moeda -> EUR), variação do dia (Yahoo) e dividendos (cache do Asset Manager)
  const [fx, quotes, divs] = await Promise.all([
    fxRates(raw.map((p: any) => p.currency)),
    Promise.all(raw.map((p: any) => quote(p).catch(() => null))),
    cacheGet("t212:divs"),
  ]);
  const divList: any[] = Array.isArray(divs?.v) ? divs!.v : [];
  const positions = raw.map((p: any, k: number) => {
    const valueNative = p.quantity * p.price;
    const rate = fx[p.currency ?? "EUR"];
    const valueEur = rate ? valueNative / rate : null;
    const q = quotes[k];
    return {
      ...p,
      valueNative,
      valueEur,
      costEur: valueEur != null ? valueEur - p.ppl : null,
      dayPct: q?.dayPct ?? null,
      prevClose: q?.prevClose ?? null,
      dividends: round2(divList.filter((d) => d.ticker === p.code).reduce((s, d) => s + num(d.amt), 0)),
    };
  });
  const totalEur = positions.reduce((s: number, p: any) => s + (p.valueEur ?? 0), 0);
  for (const p of positions) p.weight = totalEur > 0 && p.valueEur != null ? (p.valueEur / totalEur) * 100 : null;
  const dayEur = positions.reduce((s: number, p: any) => {
    if (p.valueEur == null || p.dayPct == null) return s;
    return s + p.valueEur - p.valueEur / (1 + p.dayPct / 100);
  }, 0);
  const divTotal = round2(divList.reduce((s, d) => s + num(d.amt), 0));
  return { positions, account: snap?.account ?? null, dayEur, divTotal, at, stale, staleReason };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** "AAPL_US_EQ" -> "AAPL", "BMWd_EQ" -> "BMWd" (forma usada nos dividendos do Asset Manager). */
const shortCode = (t: string) => t.replace(/_US_EQ$/, "").replace(/_[A-Z]{2}_EQ$/, "").replace(/_EQ$/, "");

/* ───────────────────────── Yahoo (preços, câmbio) ───────────────────────── */
const YH = { "User-Agent": "Mozilla/5.0 (compatible; Homi/1.0)" };
const memo = new Map<string, { at: number; v: any }>();
async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const m = memo.get(key);
  if (m && Date.now() - m.at < ttl) return m.v;
  const v = await fn();
  memo.set(key, { at: Date.now(), v });
  return v;
}

async function chart(symbol: string, range: string, interval: string) {
  const r = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`,
    { headers: YH, signal: AbortSignal.timeout(8000) },
  );
  if (!r.ok) throw new Error(`Yahoo ${r.status}`);
  const res = (await r.json())?.chart?.result?.[0];
  if (!res) throw new Error("sem dados");
  return res;
}

// sufixo da T212 (letra minúscula antes de _EQ) -> sufixo do Yahoo
const EXCH: Record<string, string> = { d: ".DE", l: ".L", p: ".PA", a: ".AS", m: ".MI", e: ".MC", b: ".BR", s: ".SW", v: ".VI", h: ".HE", o: ".OL", c: ".CO", k: ".ST" };

/** Símbolo Yahoo de uma posição: regra do ticker; se falhar, procura pelo ISIN. Guardado em pf_cache. */
async function ySymbol(p: { ticker: string; isin?: string | null }): Promise<string> {
  return cached(`ysym:${p.ticker}`, 24 * 3600_000, async () => {
    const store = await cacheGet("casa:ysym");
    const known: Record<string, string> = store?.v ?? {};
    if (known[p.ticker]) return known[p.ticker];
    const cands: string[] = [];
    const us = p.ticker.match(/^(.+)_US_EQ$/);
    if (us) cands.push(us[1].replace(/\./g, "-"));
    const eu = p.ticker.match(/^(.+?)([a-z])_EQ$/);
    if (eu && EXCH[eu[2]]) cands.push(eu[1] + EXCH[eu[2]]);
    let found = "";
    for (const c of cands) {
      try {
        await chart(c, "5d", "1d");
        found = c;
        break;
      } catch (_e) { /* tenta o próximo */ }
    }
    if (!found && p.isin) {
      const r = await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${p.isin}&quotesCount=5&newsCount=0`, {
        headers: YH,
        signal: AbortSignal.timeout(6000),
      });
      const j = r.ok ? await r.json() : null;
      found = j?.quotes?.find((q: any) => q.symbol)?.symbol ?? "";
    }
    if (!found) throw new Error("símbolo não encontrado");
    known[p.ticker] = found;
    await supa.from("pf_cache").upsert({ k: "casa:ysym", v: known, at: new Date().toISOString() });
    return found;
  });
}

async function quote(p: { ticker: string; isin?: string | null }) {
  return cached(`q:${p.ticker}`, 120_000, async () => {
    const res = await chart(await ySymbol(p), "5d", "1d");
    const m = res.meta ?? {};
    const px = num(m.regularMarketPrice);
    // Fecho anterior = último fecho diário antes da sessão da cotação atual.
    // NÃO usar meta.chartPreviousClose: com range=5d é o fecho de antes da janela (há ~5 sessões),
    // o que transformava a "variação de hoje" numa variação a 5 dias.
    const off = num(m.gmtoffset) * 1000;
    const session = m.regularMarketTime ? new Date(num(m.regularMarketTime) * 1000 + off).toISOString().slice(0, 10) : null;
    const before = dailyCloses(res).filter((x) => !session || x.d < session);
    const prev = before.length ? before[before.length - 1].c : 0;
    return { dayPct: prev > 0 && px > 0 ? (px / prev - 1) * 100 : null, prevClose: prev || null };
  });
}

/** Unidades de cada moeda por 1 EUR (GBX = pence). */
async function fxRates(currencies: (string | null)[]) {
  const out: Record<string, number> = { EUR: 1 };
  const want = [...new Set(currencies.filter((c): c is string => !!c && c !== "EUR"))];
  await Promise.all(
    want.map(async (c) => {
      const base = c === "GBX" ? "GBP" : c;
      try {
        const v = await cached(`fx:${base}`, 3600_000, async () => num((await chart(`EUR${base}=X`, "5d", "1d")).meta?.regularMarketPrice));
        if (v > 0) out[c] = c === "GBX" ? v * 100 : v;
      } catch (_e) { /* sem câmbio: valor em EUR fica nulo */ }
    }),
  );
  return out;
}

/* ───────────────────────── detalhe de uma posição ───────────────────────── */
const RANGES: Record<string, [string, string]> = {
  "1w": ["5d", "30m"],
  "1m": ["1mo", "1d"],
  "3m": ["3mo", "1d"],
  "6m": ["6mo", "1d"],
  "1y": ["1y", "1d"],
  "5y": ["5y", "1wk"],
};

async function orders(ticker: string) {
  const key = `casa:orders:${ticker}`;
  const c = await cacheGet(key);
  if (c && Date.now() - c.at < 10 * 60_000) return c.v;
  const apiKey = Deno.env.get("T212_API_KEY") ?? "";
  const apiSecret = Deno.env.get("T212_API_SECRET") ?? "";
  const headers = { Authorization: apiSecret ? "Basic " + btoa(`${apiKey}:${apiSecret}`) : apiKey };
  try {
    // até 4 páginas de 50 (a T212 permite ~6 pedidos/min neste endpoint; a cache de 10 min protege)
    const items: any[] = [];
    let path: string | null = `/api/v0/equity/history/orders?ticker=${encodeURIComponent(ticker)}&limit=50`;
    for (let page = 0; path && page < 4; page++) {
      const r = await getJson(`https://live.trading212.com${path}`, headers);
      if (!r.ok) {
        if (page === 0) throw new Error(`T212 ${r.status}`);
        break;
      }
      items.push(...(r.data?.items ?? []));
      path = r.data?.nextPagePath ?? null;
    }
    const list = items
      .filter((x: any) => x?.fill && num(x.fill.quantity) !== 0)
      .map((x: any) => ({
        at: x.fill.filledAt ?? x.order?.createdAt ?? null,
        side: String(x.order?.side ?? (num(x.fill.quantity) < 0 ? "SELL" : "BUY")).toUpperCase(),
        quantity: Math.abs(num(x.fill.quantity)),
        price: num(x.fill.price),
        eur: x.fill.walletImpact?.netValue != null ? Math.abs(num(x.fill.walletImpact.netValue)) : null,
      }));
    await supa.from("pf_cache").upsert({ k: key, v: list, at: new Date().toISOString() });
    return list;
  } catch (e) {
    if (c) return c.v; // limite de pedidos: usa o que havia
    throw e;
  }
}

async function position(ticker: string, range: string) {
  if (!/^[A-Za-z0-9._-]{1,30}$/.test(ticker)) throw new Error("ticker inválido");
  const [rg, iv] = RANGES[range] ?? RANGES["6m"];
  const instr = await cacheGet("t212:instruments");
  const isin = instr?.v?.[ticker]?.isin ?? null;
  const [yh, ord, divs] = await Promise.all([
    ySymbol({ ticker, isin })
      .then((sym) => cached(`c:${sym}:${rg}:${iv}`, 5 * 60_000, () => chart(sym, rg, iv)).then((res) => ({ sym, res })))
      .catch((e) => ({ sym: null, res: null, err: (e as Error).message })),
    orders(ticker).catch((e) => ({ error: (e as Error).message })),
    cacheGet("t212:divs"),
  ]);
  const symbol = yh.sym;
  const res: any = yh.res ?? {};
  const ts: number[] = res.timestamp ?? [];
  const closes: (number | null)[] = res.indicators?.quote?.[0]?.close ?? [];
  const points: { t: number; c: number }[] = [];
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i];
    if (c != null && Number.isFinite(c)) points.push({ t: ts[i] * 1000, c });
  }
  const m = res.meta ?? {};
  const code = shortCode(ticker);
  const dividends = (Array.isArray(divs?.v) ? divs!.v : [])
    .filter((d: any) => d.ticker === code)
    .map((d: any) => ({ at: d.ts, amt: num(d.amt) }));
  return {
    symbol,
    exchange: m.fullExchangeName ?? m.exchangeName ?? null,
    currency: m.currency ?? null,
    points,
    chartError: "err" in yh ? yh.err : null,
    high52: num(m.fiftyTwoWeekHigh) || null,
    low52: num(m.fiftyTwoWeekLow) || null,
    dayHigh: num(m.regularMarketDayHigh) || null,
    dayLow: num(m.regularMarketDayLow) || null,
    orders: Array.isArray(ord) ? ord : [],
    ordersError: Array.isArray(ord) ? null : ord.error,
    dividends,
  };
}

/* ───────────────────────── diário de uma posição ───────────────────────── */
/** Índice de comparação conforme a moeda do ativo. */
const BENCH: Record<string, [string, string]> = {
  EUR: ["^STOXX50E", "Euro Stoxx 50"],
  GBP: ["^FTSE", "FTSE 100"],
  GBX: ["^FTSE", "FTSE 100"],
};
const DEFAULT_BENCH: [string, string] = ["^GSPC", "S&P 500"];

/** Fechos diários com a data local da bolsa (yyyy-mm-dd). */
function dailyCloses(res: any): { d: string; c: number }[] {
  const off = num(res?.meta?.gmtoffset) * 1000;
  const ts: number[] = res?.timestamp ?? [];
  const cl: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
  const out: { d: string; c: number }[] = [];
  for (let i = 0; i < ts.length; i++) {
    const c = cl[i];
    if (c == null || !Number.isFinite(c)) continue;
    const d = new Date(ts[i] * 1000 + off).toISOString().slice(0, 10);
    if (out.length && out[out.length - 1].d === d) out[out.length - 1].c = c;
    else out.push({ d, c });
  }
  return out;
}

async function journal(ticker: string, since: string) {
  if (!/^[A-Za-z0-9._-]{1,30}$/.test(ticker)) throw new Error("ticker inválido");
  const start = isDate(since) ? since : new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
  const days = (Date.now() - Date.parse(start)) / 864e5;
  const rg = days < 350 ? "1y" : days < 715 ? "2y" : days < 1800 ? "5y" : "10y";
  const instr = await cacheGet("t212:instruments");
  const meta = instr?.v?.[ticker] ?? {};
  const currency: string | null = meta.currencyCode ?? null;
  const [bSym, bName] = BENCH[currency ?? ""] ?? DEFAULT_BENCH;
  const sym = await ySymbol({ ticker, isin: meta.isin ?? null });
  const [day, intra, bench, ord, divs, fx] = await Promise.all([
    cached(`c:${sym}:${rg}:1d`, 5 * 60_000, () => chart(sym, rg, "1d")),
    cached(`c:${sym}:5d:15m`, 5 * 60_000, () => chart(sym, "5d", "15m")).catch(() => null),
    cached(`c:${bSym}:${rg}:1d`, 15 * 60_000, () => chart(bSym, rg, "1d")).catch(() => null),
    orders(ticker).catch((e) => ({ error: (e as Error).message })),
    cacheGet("t212:divs"),
    fxRates([currency]),
  ]);
  const from = new Date(Date.parse(start) - 10 * 864e5).toISOString().slice(0, 10); // inclui o fecho anterior
  const intraday: { t: number; c: number }[] = [];
  const its: number[] = intra?.timestamp ?? [];
  const icl: (number | null)[] = intra?.indicators?.quote?.[0]?.close ?? [];
  for (let i = 0; i < its.length; i++) {
    const c = icl[i];
    if (c != null && Number.isFinite(c)) intraday.push({ t: its[i] * 1000, c });
  }
  const code = shortCode(ticker);
  return {
    symbol: sym,
    currency: currency ?? day.meta?.currency ?? null,
    fx: fx[currency ?? "EUR"] ?? null, // unidades da moeda por 1 EUR
    gmtoffset: num(day.meta?.gmtoffset),
    price: num(day.meta?.regularMarketPrice) || null,
    daily: dailyCloses(day).filter((x) => x.d >= from),
    intraday,
    bench: bench ? { name: bName, daily: dailyCloses(bench).filter((x) => x.d >= from) } : null,
    orders: Array.isArray(ord) ? ord : [],
    ordersError: Array.isArray(ord) ? null : ord.error,
    dividends: (Array.isArray(divs?.v) ? divs!.v : [])
      .filter((d: any) => d.ticker === code)
      .map((d: any) => ({ at: d.ts, amt: num(d.amt) })),
  };
}

/* ───────────────────────── PPR (am_ppr) ───────────────────────── */
type Buy = { id: string; d: string; amt: number; units: number };
type Fund = { id: string; name: string; buys: Buy[]; price?: { d: string; v: number } | null; pxh?: { d: string; v: number }[] };

const rid = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join("");
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function apply(funds: Fund[], op: any): Fund[] {
  const find = (id: unknown) => {
    const f = funds.find((x) => x.id === id);
    if (!f) throw new Error("PPR não encontrado");
    return f;
  };
  switch (op?.type) {
    case "addFund": {
      const name = String(op.name ?? "").trim().slice(0, 60);
      if (!name) throw new Error("nome obrigatório");
      if (funds.length >= 20) throw new Error("máximo de 20 PPR");
      return [...funds, { id: rid(), name, buys: [], price: null, pxh: [] }];
    }
    case "renameFund": {
      const name = String(op.name ?? "").trim().slice(0, 60);
      if (!name) throw new Error("nome obrigatório");
      find(op.fundId).name = name;
      return funds;
    }
    case "removeFund":
      find(op.fundId);
      return funds.filter((f) => f.id !== op.fundId);
    case "setPrice": {
      if (!isDate(op.d) || !isNum(op.v) || op.v <= 0) throw new Error("cotação inválida");
      const f = find(op.fundId);
      const pxh = (f.pxh ?? []).filter((p) => p.d !== op.d);
      pxh.push({ d: op.d, v: op.v });
      pxh.sort((a, b) => a.d.localeCompare(b.d));
      f.pxh = pxh.slice(-2000);
      f.price = pxh[pxh.length - 1];
      return funds;
    }
    case "addBuy": {
      if (!isDate(op.d) || !isNum(op.amt) || op.amt <= 0 || !isNum(op.units) || op.units <= 0)
        throw new Error("entrega inválida");
      const f = find(op.fundId);
      if (f.buys.length >= 2000) throw new Error("demasiadas entregas");
      f.buys = [...f.buys, { id: rid(11), d: op.d, amt: op.amt, units: op.units }].sort((a, b) => a.d.localeCompare(b.d));
      return funds;
    }
    case "removeBuy": {
      const f = find(op.fundId);
      f.buys = f.buys.filter((b) => b.id !== op.buyId);
      return funds;
    }
    default:
      throw new Error("operação inválida");
  }
}

async function pprRead() {
  const { data, error } = await supa.from("am_ppr").select("data, rev").eq("id", 1).single();
  if (error) throw new Error(error.message);
  return { funds: (data.data?.funds ?? []) as Fund[], rev: data.rev as number, raw: data.data ?? {} };
}

async function pprOp(op: unknown) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await pprRead();
    const funds = apply(structuredClone(cur.funds), op);
    const { data, error } = await supa
      .from("am_ppr")
      .update({ data: { ...cur.raw, funds }, rev: cur.rev + 1, updated_at: new Date().toISOString() })
      .eq("id", 1)
      .eq("rev", cur.rev)
      .select("rev");
    if (error) throw new Error(error.message);
    if (data?.length) return { funds, rev: data[0].rev };
    // outra app gravou entretanto: volta a ler e reaplica
  }
  throw new Error("conflito ao gravar, tenta de novo");
}

/* ───────────────────────── handler ───────────────────────── */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await supa.auth.getUser(token) : { data: { user: null } };
  const email = u?.user?.email?.toLowerCase();
  if (!email) return json({ error: "não autorizado" }, 403);
  const { data: member } = await supa.from("casa_members").select("slot").eq("email", email).maybeSingle();
  if (!member) return json({ error: "não autorizado" }, 403);

  try {
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case "t212":
        return json(await t212(body.force === true));
      case "position":
        return json(await position(String(body.ticker ?? ""), String(body.range ?? "6m")));
      case "journal":
        return json(await journal(String(body.ticker ?? ""), String(body.since ?? "")));
      case "ppr-get": {
        const { funds, rev } = await pprRead();
        return json({ funds, rev });
      }
      case "ppr-op":
        return json(await pprOp(body.op));
      default:
        return json({ error: "action inválida" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
