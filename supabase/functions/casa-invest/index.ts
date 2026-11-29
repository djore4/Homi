// casa-invest — tab "Investimentos" do Homi.
// Só responde a utilizadores autenticados no Supabase cujo email esteja em ALLOWED.
// POST { action, ... }:
//   t212 { force? }          -> carteira Trading 212 (reaproveita a cache public.pf_cache do Asset Manager)
//   ppr-get                  -> { funds, rev }  (tabela public.am_ppr, partilhada com o Asset Manager)
//   ppr-op { op }            -> aplica uma operação aos PPR e devolve { funds, rev }
// Operações em vez de "gravar tudo": o servidor aplica-as sobre a versão atual (com controlo de `rev`),
// por isso não há conflitos com o Asset Manager e campos desconhecidos (ex.: pxh) mantêm-se.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED = ["joao4duarte@hotmail.com"];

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
  const positions = (snap?.positions ?? []).map((p: any) => {
    const i = map[p.ticker] ?? {};
    return {
      ticker: String(p.ticker),
      name: i.name ?? i.shortName ?? String(p.ticker).split("_")[0],
      short: i.shortName ?? String(p.ticker).split("_")[0],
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
  return { positions, account: snap?.account ?? null, at, stale, staleReason };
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
  if (!email || !ALLOWED.includes(email)) return json({ error: "não autorizado" }, 403);

  try {
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case "t212":
        return json(await t212(body.force === true));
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
