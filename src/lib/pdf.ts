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

/** Bytes do PDF de origem de uma página (undefined para imagens). */
export function getSourceBytes(docId: string) {
  return sources.get(docId);
}

/** Registra um PDF gerado no app (ex.: página com texto editado) como origem. */
export function addSource(bytes: Uint8Array) {
  const docId = uid();
  sources.set(docId, bytes);
  return docId;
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

/**
 * Abre um PDF com o PDF.js, pedindo a senha se for protegido. Quem chama
 * deve chamar `destroy()` ao terminar.
 */
export async function openPdf(bytes: Uint8Array, fileName: string) {
  const pdfjs = await import("pdfjs-dist");
  // Worker servido pelo próprio site (sem depender de CDN externa).
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  // O PDF.js transfere o buffer para o worker; passa uma cópia e guarda o original.
  const task = pdfjs.getDocument({ data: bytes.slice() });
  let cancelled = false;
  task.onPassword = (update: (password: string) => void, reason: number) => {
    const wrong = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD;
    const password = window.prompt(
      `${wrong ? "Senha incorreta. " : ""}O arquivo "${fileName}" é protegido. Digite a senha:`,
    );
    if (password === null) {
      cancelled = true;
      void task.destroy();
    } else update(password);
  };
  try {
    const pdf = await task.promise;
    return { pdf, destroy: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    if (cancelled) throw new PasswordCancelledError(fileName);
    throw error;
  }
}

type PdfJsPage = Awaited<ReturnType<Awaited<ReturnType<typeof openPdf>>["pdf"]["getPage"]>>;

/** Renderiza uma página do PDF.js no tamanho usado na tela. */
async function renderPage(page: PdfJsPage) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const { canvas, ctx } = create2d(Math.floor(viewport.width), Math.floor(viewport.height));
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return {
    dataUrl: canvas.toDataURL("image/jpeg", JPEG_QUALITY),
    width: size.width,
    height: size.height,
  };
}

/** Renderiza de novo uma página de um PDF gerado no app. */
export async function renderPdfPage(bytes: Uint8Array, index: number) {
  const { pdf, destroy } = await openPdf(bytes, "documento");
  try {
    return await renderPage(await pdf.getPage(index + 1));
  } finally {
    await destroy();
  }
}

/** Transforma uma página de imagem num PDF de uma página (para editar texto nela). */
export async function imagePageToPdf(page: PdfPage) {
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  const image = await out.embedJpg(page.dataUrl);
  out.addPage([page.width, page.height]).drawImage(image, {
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
  });
  return out.save();
}

export async function pdfFileToPages(file: File, onProgress: (message: string) => void) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = file.name.replace(/\.pdf$/i, "");
  const { pdf, destroy } = await openPdf(bytes, file.name);
  const docId = uid();
  const pages: PdfPage[] = [];
  try {
    sources.set(docId, bytes);
    for (let n = 1; n <= pdf.numPages; n += 1) {
      onProgress(`Lendo ${file.name} — página ${n} de ${pdf.numPages}`);
      const rendered = await renderPage(await pdf.getPage(n));
      pages.push({
        id: uid(),
        name: `${base} · p. ${n}`,
        ...rendered,
        checked: true,
        rotation: 0,
        source: { docId, index: n - 1 },
      });
    }
  } finally {
    await destroy();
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

export type ExportQuality = "original" | "media" | "baixa";
export type ExportOptions = {
  quality: ExportQuality;
  /** Páginas por arquivo; 0 = tudo num arquivo só. */
  splitEvery: number;
};

/** Qualidades "comprimidas": a página vira JPEG em escala/qualidade menores. */
const RASTER: Record<Exclude<ExportQuality, "original">, { scale: number; quality: number }> = {
  media: { scale: 0.75, quality: 0.7 }, // ~108 dpi
  baixa: { scale: 0.5, quality: 0.5 }, // ~72 dpi
};

type PdfLib = typeof import("pdf-lib");
type SourceCache = Map<string, import("pdf-lib").PDFDocument | null>;

async function loadSource(lib: PdfLib, cache: SourceCache, docId: string) {
  if (!cache.has(docId)) {
    const bytes = sources.get(docId);
    try {
      cache.set(docId, bytes ? await lib.PDFDocument.load(bytes, { updateMetadata: false }) : null);
    } catch (error) {
      // Criptografado ou malformado para o pdf-lib: essas páginas vão como imagem.
      console.warn("Exportando como imagem:", error);
      cache.set(docId, null);
    }
  }
  return cache.get(docId) ?? null;
}

/**
 * Monta um PDF com as páginas na ordem dada. Na qualidade original, páginas
 * vindas de PDFs são copiadas do arquivo de origem (o texto continua
 * selecionável); imagens e páginas que não puderem ser copiadas (ex.: PDF
 * criptografado) entram como imagem. Nas qualidades menores, tudo vira imagem.
 */
async function buildPdf(lib: PdfLib, cache: SourceCache, pages: PdfPage[], quality: ExportQuality) {
  const { PDFDocument, degrees } = lib;
  const out = await PDFDocument.create();
  const raster = quality === "original" ? undefined : RASTER[quality];

  // Copia de uma vez as páginas de cada PDF de origem (recursos compartilhados,
  // como fontes, são copiados uma só vez por arquivo gerado).
  const copied = new Map<string, import("pdf-lib").PDFPage[]>();
  if (!raster) {
    const byDoc = new Map<string, number[]>();
    for (const page of pages) {
      if (!page.source) continue;
      const list = byDoc.get(page.source.docId) ?? [];
      list.push(page.source.index);
      byDoc.set(page.source.docId, list);
    }
    for (const [docId, indices] of byDoc) {
      const src = await loadSource(lib, cache, docId);
      if (src) copied.set(docId, await out.copyPages(src, indices));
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
      const image = await out.embedJpg(await flattenPage(page, raster?.scale, raster?.quality));
      const target = out.addPage([page.width, page.height]);
      target.drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
      target.setRotation(degrees(page.rotation));
    }
  }
  return out.save();
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Divide a lista em blocos de `size` itens (size 0 = um bloco só). */
export function chunk<T>(items: T[], size: number) {
  if (size <= 0 || size >= items.length) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Gera e baixa o resultado: um PDF, ou um .zip quando a divisão produz mais
 * de um arquivo. Devolve o nome e o tamanho do que foi baixado.
 */
export async function exportPages(
  pages: PdfPage[],
  fileName: string,
  options: ExportOptions,
  onProgress: (message: string) => void = () => {},
) {
  const lib = await import("pdf-lib");
  const cache: SourceCache = new Map();
  const name = sanitizeFileName(fileName);
  const parts = chunk(pages, options.splitEvery);

  if (parts.length === 1) {
    onProgress("Gerando PDF...");
    const bytes = await buildPdf(lib, cache, pages, options.quality);
    const file = `${name}.pdf`;
    downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), file);
    return { fileName: file, size: bytes.length, files: 1 };
  }

  const { zipSync } = await import("fflate");
  const entries: Record<string, Uint8Array> = {};
  const pad = (n: number) => String(n).padStart(String(pages.length).length, "0");
  let first = 1;
  for (const [i, part] of parts.entries()) {
    onProgress(`Gerando arquivo ${i + 1} de ${parts.length}...`);
    const last = first + part.length - 1;
    const label = part.length === 1 ? `pagina-${pad(first)}` : `paginas-${pad(first)}-${pad(last)}`;
    entries[`${name}-${label}.pdf`] = await buildPdf(lib, cache, part, options.quality);
    first = last + 1;
  }
  onProgress("Compactando...");
  // PDFs já são comprimidos: guarda sem recomprimir (level 0), bem mais rápido.
  const zip = zipSync(entries, { level: 0 });
  const file = `${name}.zip`;
  downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), file);
  return { fileName: file, size: zip.length, files: parts.length };
}
