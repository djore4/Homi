// casa-migrate — aplica as migrações de supabase/migrations/ que estão no `main` do GitHub
// e ainda não estão na base de dados. Chamada pelo deploy (.github/workflows/pages.yml).
//
// Porque uma Edge Function: assim o GitHub não precisa de nenhum segredo da base de dados.
// A função usa a ligação que o Supabase já lhe dá (SUPABASE_DB_URL) e lê o código do
// repositório público. É pública (sem JWT), mas não aceita SQL de quem a chama: só aplica
// o que está no `main` de djore4/Homi, por isso chamá-la a mais não faz mal nenhum.
//
//   POST { sha? }  aplica o que falta. Se `sha` vier e o `main` ainda não estiver nesse
//                  commit, responde 409 (o deploy tenta outra vez daqui a uns segundos).
//   GET            lista as migrações já aplicadas (nome + sha256), para a verificação dos PRs.
//
// Mesmas regras de scripts/migrate.sh: uma transação por ficheiro, registo em
// casa_admin.migrations, e falha se uma migração já aplicada tiver sido alterada.
import postgres from "npm:postgres@3.4.5";
import { UntarStream } from "jsr:@std/tar@0.1.6/untar-stream";

const REPO = "djore4/Homi";
const DIR = "supabase/migrations/";
const NAME_RE = /^\d{14}_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 4_211_337; // pg_advisory_xact_lock: duas chamadas ao mesmo tempo não aplicam a mesma migração

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b, null, 2), { status: s, headers: { "Content-Type": "application/json" } });

const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "", { max: 1, prepare: false, onnotice: () => {} });

async function ensureTable() {
  await sql.unsafe(`
    create schema if not exists casa_admin;
    revoke all on schema casa_admin from public, anon, authenticated;
    create table if not exists casa_admin.migrations (
      filename text primary key,
      sha256 text not null,
      applied_at timestamptz not null default now()
    );`);
}

/** Commit atual do `main`, pelo protocolo do git (não conta para o limite da API do GitHub). */
async function mainSha(): Promise<string> {
  const r = await fetch(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`);
  if (!r.ok) throw new Error(`GitHub (refs): ${r.status}`);
  const m = (await r.text()).match(/([0-9a-f]{40}) refs\/heads\/main\b/);
  if (!m) throw new Error("GitHub: não encontrei refs/heads/main");
  return m[1];
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Ficheiros de migração nesse commit (o sha veio do `main`, por isso é do `main`). */
async function migrationsAt(sha: string): Promise<{ name: string; text: string }[]> {
  const r = await fetch(`https://codeload.github.com/${REPO}/tar.gz/${sha}`);
  if (!r.ok || !r.body) throw new Error(`GitHub (tarball): ${r.status}`);
  const out: { name: string; text: string }[] = [];
  const entries = r.body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new UntarStream());
  for await (const e of entries) {
    // caminho no tarball: "<repo>-<sha>/supabase/migrations/<nome>.sql"
    const rel = e.path.slice(e.path.indexOf("/") + 1);
    const name = rel.startsWith(DIR) ? rel.slice(DIR.length) : "";
    if (e.readable && NAME_RE.test(name)) {
      out.push({ name, text: await new Response(e.readable).text() });
    } else {
      await e.readable?.cancel();
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

Deno.serve(async (req) => {
  const applied: string[] = [];
  try {
    await ensureTable();

    if (req.method === "GET") {
      const rows = await sql`select filename, sha256 from casa_admin.migrations order by filename`;
      return json({ applied: rows });
    }
    if (req.method !== "POST") return json({ error: "use POST ou GET" }, 405);

    const body = await req.json().catch(() => ({}));
    const want = typeof body?.sha === "string" ? body.sha : null;
    const sha = await mainSha();
    if (want && want !== sha) {
      return json({ error: `o main está em ${sha.slice(0, 7)}, não em ${want.slice(0, 7)}; tenta daqui a pouco` }, 409);
    }

    const files = await migrationsAt(sha);
    const changed: string[] = [];

    for (const f of files) {
      const sum = await sha256(f.text);
      const result = await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
        const [row] = await tx`select sha256 from casa_admin.migrations where filename = ${f.name}`;
        if (row) return row.sha256 === sum ? "ok" : "changed";
        await tx.unsafe(f.text);
        await tx`insert into casa_admin.migrations (filename, sha256) values (${f.name}, ${sum})`;
        return "applied";
      });
      if (result === "applied") applied.push(f.name);
      if (result === "changed") changed.push(f.name);
    }

    const status = changed.length ? 422 : 200;
    return json({
      sha,
      applied,
      changed,
      message: changed.length
        ? "Há migrações já aplicadas que foram alteradas. Não se editam: cria uma nova."
        : applied.length
          ? `${applied.length} migração(ões) aplicada(s).`
          : "Base de dados em dia: nenhuma migração por aplicar.",
    }, status);
  } catch (e) {
    // erro numa migração: a transação dessa migração foi desfeita; as anteriores ficam
    return json({ error: e instanceof Error ? e.message : String(e), applied }, 500);
  }
});
