// Leitura de PDFs/imagens e geração do PDF final. Tudo roda no navegador:
// nenhum arquivo é enviado para servidor.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export type PdfPage = {
  id: string;
  /** Nome exibido (arquivo de origem + número da página). */
  name: string;
  /** Imagem renderizada da página (JPEG em data URL). */
  dataUrl: string;
  checked: boolean;
  /** Rotação extra aplicada pelo usuário, em graus (múltiplo de 90). */
  rotation: number;
  /** Tamanho da página no PDF final, em pontos (1/72 pol.), sem rotação. */
  width: number;
  height: number;
};

/** Tipos aceitos pelo seletor de arquivos. */
export const ACCEPTED_FILES = "application/pdf,.pdf,image/png,image/jpeg,image/webp";

/** Escala de renderização: 2× ≈ 144 dpi, nítido na tela e na impressão. */
const RENDER_SCALE = 2;
const JPEG_QUALITY = 0.9;
/** Maior lado, em pixels, de imagens importadas (evita estourar a memória). */
const MAX_IMAGE_SIDE = 2400;
const A4 = { short: 595.28, long: 841.89 };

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

async function rotateImage(src: string, rotation: number) {
  const img = await loadImage(src);
  const r = ((rotation % 360) + 360) % 360;
  const swap = r === 90 || r === 270;
  const { canvas, ctx } = create2d(swap ? img.height : img.width, swap ? img.width : img.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((r * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

export async function pdfFileToPages(file: File, onProgress: (message: string) => void) {
  const pdfjs = await import("pdfjs-dist");
  // Worker servido pelo próprio site (sem depender de CDN externa).
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const base = file.name.replace(/\.pdf$/i, "");
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const pages: PdfPage[] = [];
  try {
    const pdf = await task.promise;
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
      });
      page.cleanup();
    }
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

export function sanitizeFileName(name: string, fallback = "documento-editado") {
  return (
    name
      .trim()
      .replace(/\.pdf$/i, "")
      .replace(/[\\/:*?"<>|]+/g, "-") || fallback
  );
}

/** Monta o PDF final mantendo o tamanho original de cada página. */
export async function exportPagesToPdf(pages: PdfPage[], fileName: string) {
  if (!pages.length) return;
  const { jsPDF } = await import("jspdf");
  let pdf: InstanceType<typeof jsPDF> | undefined;
  for (const page of pages) {
    const swap = page.rotation % 180 !== 0;
    const w = swap ? page.height : page.width;
    const h = swap ? page.width : page.height;
    const orientation = w > h ? "landscape" : "portrait";
    const image = page.rotation ? await rotateImage(page.dataUrl, page.rotation) : page.dataUrl;
    if (!pdf) pdf = new jsPDF({ unit: "pt", format: [w, h], orientation, compress: true });
    else pdf.addPage([w, h], orientation);
    pdf.addImage(image, "JPEG", 0, 0, w, h);
  }
  pdf?.save(`${sanitizeFileName(fileName)}.pdf`);
}
