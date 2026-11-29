import jsQR from "jsqr";
import type { Category } from "./types";

/** O que se conseguiu ler da fatura. Tudo opcional: preenche só o que se encontrou. */
export interface InvoiceScan {
  amount?: string; // "63,40"
  date?: string; // "2026-11-05"
  supplierNif?: string;
  supplier?: string; // "EDP Comercial"
  category?: Category;
}

/* ---------------- QR fiscal (AT) ---------------- */

/**
 * QR code fiscal português: "A:NIF*B:NIF*...*F:AAAAMMDD*...*O:total*..."
 * A = NIF emitente, F = data do documento, O = total com IVA.
 */
export function parseFiscalQr(text: string): InvoiceScan | null {
  const fields: Record<string, string> = {};
  for (const part of text.split("*")) {
    const i = part.indexOf(":");
    if (i > 0) fields[part.slice(0, i)] = part.slice(i + 1);
  }
  if (!fields.A || !fields.O) return null;
  const total = Number(fields.O.replace(",", "."));
  if (!Number.isFinite(total) || total <= 0) return null;
  const f = fields.F ?? "";
  return {
    amount: fmtAmount(total),
    date: /^\d{8}$/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : undefined,
    supplierNif: fields.A,
  };
}

const fmtAmount = (n: number) => n.toFixed(2).replace(".", ",");

/* ---------------- texto da fatura ---------------- */

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const LEGAL = /[,\s-]*\b(s\.?\s?a\.?|lda\.?|limitada|unipessoal(?:,?\s*lda\.?)?|s\.?\s?g\.?\s?p\.?\s?s\.?|c\.?\s?r\.?\s?l\.?)\s*$/i;
const NOISE = /\b(fatura|factura|recibo|original|duplicado|p[aá]gina|cliente|nif|contribuinte|morada|data|total|iva|n\.?º|www\.|@)\b/i;

function niceName(raw: string): string {
  let s = raw.replace(LEGAL, "").replace(/[\s,.-]+$/, "").trim();
  if (s.length > 40 && s.includes(" - ")) s = s.split(" - ")[0].trim();
  if (s === s.toUpperCase()) {
    s = s
      .toLowerCase()
      .replace(/(^|[\s(/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
      .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (w) => w.toLowerCase())
      .replace(/\b(Edp|Nos|Meo|Epal|Ctt|Galp|Bp|Cp|Sgps)\b/g, (w) => w.toUpperCase());
  }
  return s.slice(0, 60);
}

/** Nome do emitente: 1.ª linha com forma jurídica (S.A., Lda…), ou a linha junto do NIF do emitente. */
export function guessSupplier(lines: string[], nif?: string): string | undefined {
  const legal = lines.find((l) => l.length <= 90 && /\p{L}{3}/u.test(l) && LEGAL.test(l.trim()));
  if (legal) return niceName(legal);
  if (nif) {
    const i = lines.findIndex((l) => l.replace(/\s/g, "").includes(nif));
    for (const j of [i - 1, i - 2]) {
      const l = lines[j];
      if (i > 0 && l && /\p{L}{3}/u.test(l) && !NOISE.test(l) && l.length <= 60) return niceName(l);
    }
  }
  return undefined;
}

const NUM = String.raw`(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{2})`;
const toNumber = (s: string) => Number(s.replace(/[.\s](?=\d{3}(\D|$))/g, "").replace(",", "."));

export function guessAmount(text: string): string | undefined {
  const t = strip(text);
  const pref = [
    new RegExp(String.raw`total\s*(?:a\s*pagar|da\s*fatura|do\s*documento|geral|com\s*iva)[^\d]{0,15}` + NUM),
    new RegExp(String.raw`(?:valor|montante)\s*a\s*pagar[^\d]{0,15}` + NUM),
  ];
  for (const re of pref) {
    const m = t.match(re);
    if (m) return fmtAmount(toNumber(m[1]));
  }
  const all = [...t.matchAll(new RegExp(String.raw`\btotal\b[^\d]{0,15}` + NUM, "g"))];
  const last = all.at(-1);
  return last ? fmtAmount(toNumber(last[1])) : undefined;
}

export function guessDate(text: string): string | undefined {
  const t = strip(text);
  const D = String.raw`(\d{4}[-/.]\d{2}[-/.]\d{2}|\d{2}[-/.]\d{2}[-/.]\d{4})`;
  const m =
    t.match(new RegExp(String.raw`data\s*(?:de\s*emissao|da\s*fatura|do\s*documento|emissao)?\s*[:\s]\s*` + D)) ??
    t.match(new RegExp(D));
  if (!m) return undefined;
  const p = m[1].split(/[-/.]/);
  const iso = p[0].length === 4 ? `${p[0]}-${p[1]}-${p[2]}` : `${p[2]}-${p[1]}-${p[0]}`;
  return Number.isNaN(Date.parse(iso)) ? undefined : iso;
}

/** Categoria por palavras-chave no nome do fornecedor e no texto. A ordem conta: o mais específico primeiro. */
const CATEGORY_RULES: [Category, RegExp][] = [
  ["streaming", /\b(netflix|spotify|disney|hbo|max|prime video|apple\.com|youtube premium|dazn|sporttv)\b/],
  ["supermercado", /\b(continente|pingo doce|lidl|auchan|mercadona|minipreco|intermarche|aldi|el corte ingles supermercado|froiz|e\.leclerc|recheio|makro)\b/],
  ["farmacia", /\bfarmacia\b/],
  ["combustivel", /\b(combustivel|gasoleo|gasolina|galp|repsol|prio|cepsa|bp portugal)\b/],
  ["portagens", /\b(via verde|portagem|portagens|brisa|estacionamento|emel)\b/],
  ["seguros", /\b(seguro|seguros|apolice|fidelidade|tranquilidade|allianz|ageas|generali|zurich|ok! ?teleseguros|logo seguros|mapfre)\b/],
  ["condominio", /\bcondominio\b/],
  ["agua", /\b(agua|aguas|saneamento|residuos|epal|indaqua|smas)\b/],
  ["gas", /\b(gas natural|gas propano|gas butano)\b/],
  ["luz", /\b(eletricidade|electricidade|energia eletrica|energia electrica|edp|endesa|iberdrola|goldenergy|luzboa|coopernico|plenitude|kwh)\b/],
  ["telemovel", /\b(telemovel|tarifario movel|servico movel)\b/],
  ["internet", /\b(meo|nos comunicacoes|vodafone|nowo|digi|fibra|internet|televisao|telecomunicacoes)\b/],
  ["ginasio", /\b(ginasio|fitness|holmes place|solinca|fitness up)\b/],
  ["saude", /\b(clinica|hospital|consulta|cuf|lusiadas|luz saude|medicina|dentaria)\b/],
  ["impostos", /\b(autoridade tributaria|imi|iuc)\b/],
];

export function guessCategory(text: string, supplier?: string): Category | undefined {
  const t = strip(`${supplier ?? ""} \n ${text}`);
  return CATEGORY_RULES.find(([, re]) => re.test(t))?.[0];
}

/* ---------------- leitura (imagem / PDF) ---------------- */

function decodeQr(canvas: HTMLCanvasElement): InvoiceScan | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
  return code ? parseFiscalQr(code.data) : null;
}

function newCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
}

async function scanImage(file: Blob): Promise<InvoiceScan | null> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = newCanvas(bmp.width * scale, bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return decodeQr(c);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Junta os pedaços de texto do PDF em linhas, de cima para baixo. */
function toLines(items: any[]): string[] {
  const rows: { y: number; parts: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const [x, y] = [it.transform[4], it.transform[5]];
    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) rows.push((row = { y, parts: [] }));
    row.parts.push({ x, s: it.str });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) =>
      r.parts
        .sort((a, b) => a.x - b.x)
        .map((p) => p.s)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

async function scanPdf(file: Blob): Promise<InvoiceScan | null> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  try {
    let qr: InvoiceScan | null = null;
    const lines: string[] = [];
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) {
      const page = await doc.getPage(n);
      lines.push(...toLines((await page.getTextContent()).items as any[]));
      for (const scale of qr ? [] : [2, 3]) {
        const vp = page.getViewport({ scale });
        const c = newCanvas(vp.width, vp.height);
        await page.render({ canvas: c, viewport: vp }).promise;
        qr = decodeQr(c);
        if (qr) break;
      }
    }
    const text = lines.join("\n");
    const supplier = guessSupplier(lines, qr?.supplierNif);
    const out: InvoiceScan = {
      supplierNif: qr?.supplierNif,
      amount: qr?.amount ?? guessAmount(text),
      date: qr?.date ?? guessDate(text),
      supplier,
      category: guessCategory(text, supplier),
    };
    return Object.values(out).some(Boolean) ? out : null;
  } finally {
    void task.destroy();
  }
}

/** Nunca lança: se não conseguir ler, devolve null e o formulário fica em branco. */
export async function scanInvoice(file: Blob, isPdf: boolean): Promise<InvoiceScan | null> {
  try {
    return await Promise.race([
      isPdf ? scanPdf(file) : scanImage(file),
      new Promise<null>((res) => setTimeout(() => res(null), 12000)),
    ]);
  } catch (e) {
    console.error("scanInvoice", e);
    return null;
  }
}
