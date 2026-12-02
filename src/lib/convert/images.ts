// Imagens: troca de formato (JPG/PNG/WebP) e imagens → PDF.
import {
  canvas2d,
  canvasToBytes,
  decodeImage,
  jpegOrientation,
  naturalSize,
  UserError,
} from "./util";

/** Maior lado ao redesenhar imagens (fotos enormes estouram a memória do canvas). */
const MAX_SIDE = 8000;

export type ImageTarget = "jpg" | "png" | "webp";
const MIME: Record<ImageTarget, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

async function draw(bytes: Uint8Array, mime: string, opaque: boolean) {
  const img = await decodeImage(bytes, mime).catch(() => {
    throw new UserError(
      mime === "image/heic" || mime === "image/heif"
        ? "Este navegador não abre fotos HEIC. No iPhone, use o Safari ou exporte a foto como JPG."
        : "Não foi possível abrir a imagem.",
    );
  });
  const size = naturalSize(img);
  const k = Math.min(1, MAX_SIDE / Math.max(size.width, size.height));
  // O navegador já aplica a orientação EXIF ao desenhar.
  const { canvas, ctx } = canvas2d(size.width * k, size.height * k);
  if (opaque) {
    // JPG não tem transparência: fundo branco em vez de preto.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function convertImage(
  bytes: Uint8Array,
  mime: string,
  target: ImageTarget,
  quality: number,
) {
  const canvas = await draw(bytes, mime, target === "jpg");
  const out = await canvasToBytes(canvas, MIME[target], quality);
  canvas.width = canvas.height = 0;
  // Navegadores sem codificador WebP devolvem PNG silenciosamente.
  if (
    target === "webp" &&
    !(out[8] === 0x57 && out[9] === 0x45 && out[10] === 0x42 && out[11] === 0x50)
  ) {
    throw new UserError(
      "Este navegador não consegue gerar WebP. Tente no Chrome, Edge ou Firefox.",
    );
  }
  return out;
}

export type PageSize = "fit" | "a4";

/** Junta imagens num PDF, uma por página. */
export async function imagesToPdf(
  images: { bytes: Uint8Array; mime: string; name: string }[],
  pageSize: PageSize,
  onProgress: (message: string) => void,
) {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  out.setProducer("EuAmoPDF");
  out.setCreator("EuAmoPDF");
  for (const [index, image] of images.entries()) {
    onProgress(`Imagem ${index + 1} de ${images.length}`);
    let embedded: import("pdf-lib").PDFImage | undefined;
    // JPEG e PNG sem rotação EXIF entram intactos (sem perder qualidade).
    try {
      if (image.mime === "image/jpeg" && jpegOrientation(image.bytes) === 1)
        embedded = await out.embedJpg(image.bytes);
      else if (image.mime === "image/png") embedded = await out.embedPng(image.bytes);
    } catch {
      embedded = undefined;
    }
    if (!embedded) {
      const transparent =
        image.mime === "image/png" || image.mime === "image/gif" || image.mime === "image/svg+xml";
      const canvas = await draw(image.bytes, image.mime, !transparent);
      embedded = transparent
        ? await out.embedPng(await canvasToBytes(canvas, "image/png"))
        : await out.embedJpg(await canvasToBytes(canvas, "image/jpeg", 0.92));
      canvas.width = canvas.height = 0;
    }
    // 96 dpi: 1 px = 0,75 pt.
    const w = embedded.width * 0.75;
    const h = embedded.height * 0.75;
    if (pageSize === "fit") {
      const page = out.addPage([w, h]);
      page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
    } else {
      const landscape = w > h;
      const pw = landscape ? 841.89 : 595.28;
      const ph = landscape ? 595.28 : 841.89;
      const margin = 28;
      const k = Math.min(1, (pw - margin * 2) / w, (ph - margin * 2) / h);
      const page = out.addPage([pw, ph]);
      page.drawImage(embedded, {
        x: (pw - w * k) / 2,
        y: (ph - h * k) / 2,
        width: w * k,
        height: h * k,
      });
    }
  }
  return out.save();
}
