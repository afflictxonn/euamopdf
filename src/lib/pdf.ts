// Leitura de PDFs/imagens e geração do PDF final. Tudo roda no navegador:
// nenhum arquivo é enviado para servidor.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export type PdfPage = {
  id: string;
  /** Nome exibido (arquivo de origem + número da página). */
  name: string;
  /** Imagem renderizada da página (JPEG em data URL), usada na tela. */
  dataUrl: string;
  /** Camada de anotações (PNG transparente do mesmo tamanho de dataUrl). */
  overlay?: string | undefined;
  checked: boolean;
  /** Rotação extra aplicada pelo usuário, em graus (múltiplo de 90). */
  rotation: number;
  /** Tamanho da página como aparece na tela, em pontos (1/72 pol.), sem a rotação do usuário. */
  width: number;
  height: number;
  /** Página do PDF original — permite exportar sem perder texto e vetores. */
  source?: { docId: string; index: number };
};

/** Tipos aceitos pelo seletor de arquivos. */
export const ACCEPTED_FILES = "application/pdf,.pdf,image/png,image/jpeg,image/webp";

/** Escala de renderização: 2× ≈ 144 dpi, nítido na tela e na anotação. */
const RENDER_SCALE = 2;
const JPEG_QUALITY = 0.9;
/** Maior lado, em pixels, de imagens importadas (evita estourar a memória). */
const MAX_IMAGE_SIDE = 2400;
const A4 = { short: 595.28, long: 841.89 };

// Bytes dos PDFs carregados, para copiar as páginas originais na exportação.
const sources = new Map<string, Uint8Array>();

export function clearSources() {
  sources.clear();
}

export function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

export function isSupportedImage(file: File) {
  return /^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
}

export function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function create2d(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  return { canvas, ctx };
}

/** Erro lançado quando o usuário desiste de digitar a senha de um PDF. */
export class PasswordCancelledError extends Error {}

export async function pdfFileToPages(file: File, onProgress: (message: string) => void) {
  const pdfjs = await import("pdfjs-dist");
  // Worker servido pelo próprio site (sem depender de CDN externa).
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = file.name.replace(/\.pdf$/i, "");
  // O PDF.js transfere o buffer para o worker; passa uma cópia e guarda o original.
  const task = pdfjs.getDocument({ data: bytes.slice() });
  let cancelled = false;
  task.onPassword = (update: (password: string) => void, reason: number) => {
    const wrong = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD;
    const password = window.prompt(
      `${wrong ? "Senha incorreta. " : ""}O arquivo "${file.name}" é protegido. Digite a senha:`,
    );
    if (password === null) {
      cancelled = true;
      void task.destroy();
    } else update(password);
  };
  const docId = uid();
  const pages: PdfPage[] = [];
  try {
    const pdf = await task.promise;
    sources.set(docId, bytes);
    for (let n = 1; n <= pdf.numPages; n += 1) {
      onProgress(`Lendo ${file.name} — página ${n} de ${pdf.numPages}`);
      const page = await pdf.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_SCALE });
      const { canvas, ctx } = create2d(Math.floor(viewport.width), Math.floor(viewport.height));
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      pages.push({
        id: uid(),
        name: `${base} · p. ${n}`,
        dataUrl: canvas.toDataURL("image/jpeg", JPEG_QUALITY),
        checked: true,
        rotation: 0,
        width: size.width,
        height: size.height,
        source: { docId, index: n - 1 },
      });
      page.cleanup();
    }
  } catch (error) {
    if (cancelled) throw new PasswordCancelledError(file.name);
    throw error;
  } finally {
    await task.destroy();
  }
  return pages;
}

export async function imageFileToPage(file: File): Promise<PdfPage> {
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src);
    const k = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
    const { canvas, ctx } = create2d(Math.round(img.width * k), Math.round(img.height * k));
    // Fundo branco: áreas transparentes de PNG/WebP não viram preto no JPEG.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // A página ocupa a largura de uma A4 (retrato) ou a altura (paisagem).
    const width = canvas.width > canvas.height ? A4.long : A4.short;
    return {
      id: uid(),
      name: file.name,
      dataUrl: canvas.toDataURL("image/jpeg", JPEG_QUALITY),
      checked: true,
      rotation: 0,
      width,
      height: (width * canvas.height) / canvas.width,
    };
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Junta a página renderizada com a camada de anotações num JPEG. */
async function flattenPage(page: PdfPage, scale = 1, quality = JPEG_QUALITY) {
  if (!page.overlay && scale === 1 && quality === JPEG_QUALITY) return page.dataUrl;
  const base = await loadImage(page.dataUrl);
  const { canvas, ctx } = create2d(
    Math.max(1, Math.round(base.width * scale)),
    Math.max(1, Math.round(base.height * scale)),
  );
  ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
  if (page.overlay) ctx.drawImage(await loadImage(page.overlay), 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

export function sanitizeFileName(name: string, fallback = "documento-editado") {
  return (
    name
      .trim()
      .replace(/\.pdf$/i, "")
      .replace(/[\\/:*?"<>|]+/g, "-") || fallback
  );
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const normalizeAngle = (angle: number) => ((angle % 360) + 360) % 360;

/**
 * Monta um PDF com as páginas na ordem dada. Páginas vindas de PDFs são
 * copiadas do original (texto continua selecionável); imagens e páginas que
 * não puderem ser copiadas (ex.: PDF criptografado) entram como imagem.
 */
export async function buildPdf(pages: PdfPage[]) {
  const { PDFDocument, degrees } = await import("pdf-lib");
  const out = await PDFDocument.create();

  // Copia de uma vez as páginas de cada PDF de origem (recursos compartilhados,
  // como fontes, são copiados uma só vez).
  const copied = new Map<string, import("pdf-lib").PDFPage[]>();
  const byDoc = new Map<string, number[]>();
  for (const page of pages) {
    if (!page.source) continue;
    const list = byDoc.get(page.source.docId) ?? [];
    list.push(page.source.index);
    byDoc.set(page.source.docId, list);
  }
  for (const [docId, indices] of byDoc) {
    const bytes = sources.get(docId);
    if (!bytes) continue;
    try {
      const src = await PDFDocument.load(bytes, { updateMetadata: false });
      copied.set(docId, await out.copyPages(src, indices));
    } catch (error) {
      // Criptografado ou malformado para o pdf-lib: essas páginas vão como imagem.
      console.warn("Exportando como imagem:", error);
    }
  }

  for (const page of pages) {
    const original = page.source ? copied.get(page.source.docId)?.shift() : undefined;
    if (original) {
      const r0 = normalizeAngle(original.getRotation().angle);
      if (page.overlay) {
        // A camada foi desenhada sobre a página já girada por r0; desfaz esse
        // giro para posicioná-la no sistema de coordenadas da página.
        const image = await out.embedPng(page.overlay);
        const { x, y, width: w, height: h } = original.getCropBox();
        const placement = {
          0: { x, y, width: w, height: h },
          90: { x: x + w, y, width: h, height: w },
          180: { x: x + w, y: y + h, width: w, height: h },
          270: { x, y: y + h, width: h, height: w },
        }[r0] ?? { x, y, width: w, height: h };
        original.drawImage(image, { ...placement, rotate: degrees(r0) });
      }
      original.setRotation(degrees(normalizeAngle(r0 + page.rotation)));
      out.addPage(original);
    } else {
      const image = await out.embedJpg(await flattenPage(page));
      const target = out.addPage([page.width, page.height]);
      target.drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
      target.setRotation(degrees(page.rotation));
    }
  }
  return out.save();
}

export async function exportPagesToPdf(pages: PdfPage[], fileName: string) {
  if (!pages.length) return;
  const bytes = await buildPdf(pages);
  downloadBlob(
    new Blob([bytes as BlobPart], { type: "application/pdf" }),
    `${sanitizeFileName(fileName)}.pdf`,
  );
}
