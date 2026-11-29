import jsQR from "jsqr";

/** Dados lidos do QR fiscal (AT) das faturas portuguesas. */
export interface InvoiceScan {
  amount?: string; // "63,40"
  date?: string; // "2026-11-05"
  supplierNif?: string;
}

/**
 * QR code fiscal português: campos "A:NIF*B:NIF*...*F:AAAAMMDD*...*O:total*..."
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
    amount: total.toFixed(2).replace(".", ","),
    date: /^\d{8}$/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : undefined,
    supplierNif: fields.A,
  };
}

function decode(canvas: HTMLCanvasElement): InvoiceScan | null {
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
  return decode(c);
}

async function scanPdf(file: Blob): Promise<InvoiceScan | null> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  try {
    // o QR costuma estar na 1.ª página; tenta as 2 primeiras
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) {
      const page = await doc.getPage(n);
      for (const scale of [2, 3]) {
        const vp = page.getViewport({ scale });
        const c = newCanvas(vp.width, vp.height);
        await page.render({ canvas: c, viewport: vp }).promise;
        const hit = decode(c);
        if (hit) return hit;
      }
    }
    return null;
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
