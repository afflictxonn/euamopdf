// Utilitários compartilhados pelos conversores.

/** Filhos diretos (elementos) com o nome local dado, ignorando o prefixo do namespace. */
export function kids(el: Element | null | undefined, name?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (let node = el.firstElementChild; node; node = node.nextElementSibling) {
    if (!name || node.localName === name) out.push(node);
  }
  return out;
}

export function kid(el: Element | null | undefined, name: string) {
  if (!el) return undefined;
  for (let node = el.firstElementChild; node; node = node.nextElementSibling) {
    if (node.localName === name) return node;
  }
  return undefined;
}

/** Primeiro descendente com o nome local dado. */
export function find(el: Element | null | undefined, name: string): Element | undefined {
  if (!el) return undefined;
  for (const node of Array.from(el.getElementsByTagName("*"))) {
    if (node.localName === name) return node;
  }
  return undefined;
}

/** Atributo pelo nome local (ex.: "val" encontra w:val), qualquer que seja o prefixo. */
export function attr(el: Element | null | undefined, name: string) {
  if (!el) return undefined;
  for (const a of Array.from(el.attributes)) {
    if (a.localName === name) return a.value;
  }
  return undefined;
}

export function parseXml(text: string) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("XML inválido");
  return doc;
}

export function escapeXml(text: string) {
  return (
    text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      // Caracteres de controle não são permitidos em XML.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
  );
}

export const escapeHtml = escapeXml;

const utf8 = new TextDecoder("utf-8");
export function decodeUtf8(bytes: Uint8Array) {
  return utf8.decode(bytes);
}

/**
 * Lê texto de arquivo: UTF-8 (com ou sem BOM) ou, se não for UTF-8 válido,
 * Windows-1252 — o padrão de arquivos .txt/.csv salvos pelo Excel/Bloco de
 * Notas antigos em português.
 */
export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\ufeff/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function encodeText(text: string, bom = false) {
  const body = new TextEncoder().encode(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}

export function canvas2d(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  return { canvas, ctx };
}

export function canvasToBytes(canvas: HTMLCanvasElement, mime: string, quality?: number) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("Não foi possível gerar a imagem"));
        blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      mime,
      quality,
    );
  });
}

/** Decodifica uma imagem (qualquer formato que o navegador entenda). */
export async function decodeImage(bytes: Uint8Array, mime = ""): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function imageMimeFromName(name: string) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return (
    {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      jpe: "image/jpeg",
      gif: "image/gif",
      bmp: "image/bmp",
      webp: "image/webp",
      avif: "image/avif",
      svg: "image/svg+xml",
      ico: "image/x-icon",
      tif: "image/tiff",
      tiff: "image/tiff",
      heic: "image/heic",
      heif: "image/heif",
    } as Record<string, string>
  )[ext];
}

/** Tamanho natural de uma imagem decodificada (SVG sem tamanho vira 1024 px). */
export function naturalSize(img: HTMLImageElement) {
  const width = img.naturalWidth || 1024;
  const height = img.naturalHeight || (img.naturalWidth ? img.naturalWidth : 1024);
  return { width, height };
}

/**
 * Deixa a imagem pronta para PDF/DOCX: PNG e JPEG passam direto; outros
 * formatos (GIF, BMP, WebP…) são convertidos para PNG. Devolve null se o
 * navegador não conseguir abrir (ex.: EMF/WMF do Word).
 */
export async function toPngOrJpeg(bytes: Uint8Array, mime: string) {
  try {
    const img = await decodeImage(bytes, mime);
    const { width, height } = naturalSize(img);
    if (mime === "image/png" || mime === "image/jpeg") {
      return { data: bytes, mime: mime as "image/png" | "image/jpeg", width, height };
    }
    const { canvas, ctx } = canvas2d(width, height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      data: await canvasToBytes(canvas, "image/png"),
      mime: "image/png" as const,
      width,
      height,
    };
  } catch {
    return null;
  }
}

/** Orientação EXIF de um JPEG (1 = normal). Fotos de celular costumam vir giradas. */
export function jpegOrientation(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset);
    const length = view.getUint16(offset + 2);
    if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
      const tiff = offset + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i += 1) {
        const entry = ifd + 2 + i * 12;
        if (entry + 10 > view.byteLength) break;
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    offset += 2 + length;
  }
  return 1;
}

/** Nome do arquivo sem a extensão. */
export function baseName(name: string) {
  return name.replace(/\.[^.\\/]+$/, "") || "arquivo";
}

/** Erro com mensagem pronta para mostrar ao usuário. */
export class UserError extends Error {}
