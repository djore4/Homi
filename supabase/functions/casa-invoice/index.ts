// casa-invoice — lê uma fatura guardada em casa-invoices com o Claude e devolve os campos.
// Só responde a membros do Homi (public.casa_members).
// POST { path }  ->  { ai: true, supplier, supplier_nif, amount, date, due_date, category }
//                ou  { ai: false }  quando não há ANTHROPIC_API_KEY (a app usa então a leitura local).
// Sem chave configurada, nenhuma fatura sai do Supabase.
import Anthropic from "npm:@anthropic-ai/sdk@1.8.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const supa = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false },
});

const CATEGORIES = [
  "luz", "gas", "agua", "internet", "telemovel", "renda", "condominio", "seguros", "impostos", "supermercado",
  "restaurantes", "takeaway", "transportes", "combustivel", "portagens", "carro", "saude", "farmacia", "ginasio",
  "beleza", "roupa", "casa", "manutencao", "limpeza", "eletronica", "streaming", "lazer", "viagens", "educacao",
  "criancas", "animais", "presentes", "doacoes", "poupanca", "outros",
];

const SCHEMA = {
  type: "object",
  properties: {
    supplier: { type: "string", description: "Nome comercial curto do emitente, ex.: 'EDP Comercial', 'Continente'. Vazio se não souber." },
    supplier_nif: { type: "string", description: "NIF/NIPC do emitente (9 dígitos), não o do cliente. Vazio se não souber." },
    amount: { type: "string", description: "Valor que o cliente tem efetivamente de pagar, em euros com ponto decimal, ex.: '46.94'. Inclui taxas cobradas por conta de terceiros (ex.: contribuição audiovisual)." },
    date: { type: "string", description: "Data de emissão no formato AAAA-MM-DD." },
    due_date: { type: "string", description: "Data limite de pagamento ou de débito, AAAA-MM-DD. Vazio se não houver." },
    category: { type: "string", enum: CATEGORIES, description: "Categoria da despesa pelo serviço principal faturado (publicidade a outros serviços não conta)." },
  },
  required: ["supplier", "supplier_nif", "amount", "date", "due_date", "category"],
  additionalProperties: false,
};

const SYSTEM =
  "Extrais dados de faturas e recibos portugueses para uma app de despesas domésticas. " +
  "Responde só com os campos pedidos. Se um campo não constar do documento, deixa-o vazio em vez de adivinhar.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await supa.auth.getUser(token) : { data: { user: null } };
  const email = u?.user?.email?.toLowerCase();
  if (!email) return json({ error: "não autorizado" }, 403);
  const { data: member } = await supa.from("casa_members").select("slot").eq("email", email).maybeSingle();
  if (!member) return json({ error: "não autorizado" }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ ai: false });

  try {
    const { path } = await req.json().catch(() => ({}));
    if (typeof path !== "string" || !/^[\w-]+\.(pdf|jpg)$/.test(path)) return json({ error: "path inválido" }, 400);

    const { data: blob, error } = await supa.storage.from("casa-invoices").download(path);
    if (error || !blob) return json({ error: "ficheiro não encontrado" }, 404);
    const data = encodeBase64(new Uint8Array(await blob.arrayBuffer()));
    const doc = path.endsWith(".pdf")
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data } }
      : { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } };

    const client = new Anthropic({ apiKey });
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: [doc, { type: "text", text: "Extrai os dados desta fatura." }] }],
    });

    if (res.stop_reason === "refusal") return json({ ai: false, reason: "refusal" });
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const out = JSON.parse(text);
    return json({ ai: true, ...out });
  } catch (e) {
    console.error("casa-invoice", e);
    return json({ ai: false, error: (e as Error).message });
  }
});
