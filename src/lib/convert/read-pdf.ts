// PDF → documento (texto editável) e PDF → imagens.
import { openPdf } from "@/lib/pdf";
import { mergeRuns, yieldToUi, type Block, type Doc, type Run } from "./model";
import { canvas2d, canvasToBytes } from "./util";

type PdfDocument = Awaited<ReturnType<typeof openPdf>>["pdf"];
type PdfPageProxy = Awaited<ReturnType<PdfDocument["getPage"]>>;

/** Maior imagem que geramos por página (evita estourar o limite do canvas). */
const MAX_PIXELS = 30_000_000;

async function renderPage(page: PdfPageProxy, dpi: number) {
  let scale = dpi / 72;
  const base = page.getViewport({ scale: 1 });
  if (base.width * base.height * scale * scale > MAX_PIXELS) {
    scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
  }
  const viewport = page.getViewport({ scale });
  const { canvas, ctx } = canvas2d(Math.floor(viewport.width), Math.floor(viewport.height));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return { canvas, width: base.width, height: base.height };
}

export async function pdfToImages(
  bytes: Uint8Array,
  fileName: string,
  options: { format: "jpg" | "png"; dpi: number },
  onProgress: (message: string) => void,
) {
  const { pdf, destroy } = await openPdf(bytes, fileName);
  const images: Uint8Array[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      onProgress(`Página ${n} de ${pdf.numPages}`);
      const page = await pdf.getPage(n);
      const { canvas } = await renderPage(page, options.dpi);
      images.push(
        await canvasToBytes(canvas, options.format === "png" ? "image/png" : "image/jpeg", 0.92),
      );
      canvas.width = canvas.height = 0; // libera a memória do canvas
      page.cleanup();
    }
  } finally {
    await destroy();
  }
  return images;
}

type TextItem = {
  str: string;
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  eol: boolean;
};

type TextLine = {
  items: TextItem[];
  x: number;
  xEnd: number;
  y: number;
  size: number;
  text: string;
};

async function pageItems(page: PdfPageProxy): Promise<TextItem[]> {
  const content = await page.getTextContent();
  // Carrega as fontes da página para saber se são negrito/itálico.
  let fontsLoaded = false;
  try {
    await page.getOperatorList();
    fontsLoaded = true;
  } catch {
    // sem informação de estilo
  }
  const fontInfo = new Map<string, { bold: boolean; italic: boolean; mono: boolean }>();
  const infoFor = (fontName: string) => {
    let info = fontInfo.get(fontName);
    if (!info) {
      let name = "";
      let bold = false;
      let italic = false;
      if (fontsLoaded && page.commonObjs.has(fontName)) {
        const font = page.commonObjs.get(fontName) as {
          name?: string;
          bold?: boolean;
          black?: boolean;
          italic?: boolean;
        };
        name = font.name ?? "";
        bold = !!(font.bold || font.black);
        italic = !!font.italic;
      }
      const family = (content.styles[fontName]?.fontFamily ?? "").toLowerCase();
      info = {
        bold: bold || /bold|black|heavy|semibold|demi/i.test(name),
        italic: italic || /italic|oblique/i.test(name),
        mono: family === "monospace" || /courier|mono|consol/i.test(name),
      };
      fontInfo.set(fontName, info);
    }
    return info;
  };

  const items: TextItem[] = [];
  for (const raw of content.items) {
    if (!("str" in raw)) continue;
    const [a, b, c, d, e, f] = raw.transform as number[];
    const size = Math.hypot(c!, d!) || Math.hypot(a!, b!) || raw.height;
    if (!raw.str && !raw.hasEOL) continue;
    items.push({
      str: raw.str,
      x: e!,
      y: f!,
      width: raw.width,
      size,
      eol: raw.hasEOL,
      ...infoFor(raw.fontName),
    });
  }
  return items;
}

/** Agrupa os pedaços de texto em linhas, na ordem em que aparecem no PDF. */
function groupLines(items: TextItem[]): TextLine[] {
  const lines: TextLine[] = [];
  let current: TextItem[] = [];
  const close = () => {
    const visible = current.filter((item) => item.str);
    if (visible.length) {
      visible.sort((p, q) => p.x - q.x);
      const size =
        median(visible.filter((i) => i.str.trim()).map((i) => i.size)) || visible[0]!.size;
      let text = "";
      let prevEnd: number | undefined;
      for (const item of visible) {
        if (
          prevEnd !== undefined &&
          item.x - prevEnd > size * 0.15 &&
          !/\s$/.test(text) &&
          !/^\s/.test(item.str)
        )
          text += " ";
        text += item.str;
        prevEnd = item.x + item.width;
      }
      lines.push({
        items: visible,
        x: visible[0]!.x,
        xEnd: Math.max(...visible.map((i) => i.x + i.width)),
        y: median(visible.map((i) => i.y)),
        size,
        text,
      });
    }
    current = [];
  };
  for (const item of items) {
    const last = current[current.length - 1];
    if (
      last &&
      !last.eol &&
      item.str &&
      Math.abs(item.y - last.y) > Math.max(item.size, last.size) * 0.5
    )
      close();
    current.push(item);
    if (item.eol) close();
  }
  close();
  return lines.filter((line) => line.text.trim());
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function lineRuns(line: TextLine): Run[] {
  const runs: Run[] = [];
  let prevEnd: number | undefined;
  for (const item of line.items) {
    if (prevEnd !== undefined && item.x - prevEnd > line.size * 0.15) {
      const last = runs[runs.length - 1];
      if (last && !/\s$/.test(last.text) && !/^\s/.test(item.str)) runs.push({ text: " " });
    }
    const run: Run = { text: item.str };
    if (item.bold) run.bold = true;
    if (item.italic) run.italic = true;
    if (item.mono) run.code = true;
    const size = Math.round(item.size * 2) / 2;
    if (size >= 4) run.size = size;
    runs.push(run);
    prevEnd = item.x + item.width;
  }
  return runs;
}

const BULLET = /^\s*[•●▪◦‣■–•\uf0b7\uf0a7-]\s+/;

/** Item numerado: "1." ou "2)". */
const NUMBERED = /^\s*(\d{1,3})[.)]\s+/;

/** Estilo predominante da linha (negrito/itálico/monoespaçado), por número de caracteres. */
function lineStyle(line: TextLine) {
  const most = (pick: (item: TextItem) => boolean) =>
    line.items.filter(pick).reduce((sum, item) => sum + item.str.length, 0) * 2 > line.text.length;
  return `${most((i) => i.bold) ? "b" : ""}${most((i) => i.italic) ? "i" : ""}${most((i) => i.mono) ? "m" : ""}`;
}

/** Monta parágrafos, títulos e listas a partir das linhas de uma página. */
function linesToBlocks(lines: TextLine[], pageWidth: number, bodySize: number): Block[] {
  if (!lines.length) return [];
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const gap = lines[i - 1]!.y - lines[i]!.y;
    if (gap > 0 && Math.abs(lines[i]!.size - lines[i - 1]!.size) < 1) gaps.push(gap);
  }
  const spacing = median(gaps) || bodySize * 1.2;
  const left = Math.min(...lines.map((l) => l.x));
  const right = Math.max(...lines.map((l) => l.xEnd));

  const blocks: Block[] = [];
  let group: TextLine[] = [];
  // Numeração: itens consecutivos (1, 2, 3…) formam uma lista; um salto começa outra.
  let numberedList = 0;
  let lastNumber = 0;
  const flush = () => {
    if (!group.length) return;
    const first = group[0]!;
    const runs: Run[] = [];
    group.forEach((line, i) => {
      const lr = lineRuns(line);
      if (i > 0) {
        const prev = runs[runs.length - 1];
        // Junta as linhas do parágrafo com espaço (sem espaço depois de hífen).
        if (prev && !/[\s-]$/.test(prev.text)) runs.push({ text: " " });
      }
      runs.push(...lr);
    });
    let merged = mergeRuns(runs);
    const ratio = first.size / bodySize;
    const centered = group.every(
      (line) =>
        Math.abs((line.x + line.xEnd) / 2 - pageWidth / 2) < pageWidth * 0.04 &&
        line.xEnd - line.x < (right - left) * 0.8,
    );
    const block: Block & { kind: "paragraph" } = { kind: "paragraph", runs: merged };
    if (BULLET.test(first.text)) {
      // Remove o marcador do texto: ele vira item de lista.
      const firstRun = merged[0];
      if (firstRun) firstRun.text = firstRun.text.replace(BULLET, "");
      merged = merged.filter((run) => run.text);
      block.runs = merged;
      block.list = { id: "pdf", level: first.x - left > bodySize * 2 ? 1 : 0, format: "bullet" };
    } else if (NUMBERED.test(first.text)) {
      const n = Number(NUMBERED.exec(first.text)![1]);
      if (n !== lastNumber + 1) numberedList += 1;
      lastNumber = n;
      const firstRun = merged[0];
      if (firstRun) firstRun.text = firstRun.text.replace(NUMBERED, "");
      block.runs = merged.filter((run) => run.text);
      block.list = { id: `pdf-n${numberedList}`, level: 0, format: "decimal", start: n };
    } else if (
      group.length <= 3 &&
      (ratio >= 1.25 || (ratio >= 1.1 && lineStyle(first).includes("b")))
    ) {
      block.heading = ratio >= 1.8 ? 1 : ratio >= 1.45 ? 2 : 3;
      // O título já é negrito por natureza.
      block.runs = merged.map((run) => ({ ...run, bold: undefined }));
    }
    if (centered && !block.list) block.align = "center";
    blocks.push(block);
    group = [];
  };

  for (const line of lines) {
    const prev = group[group.length - 1];
    if (prev) {
      const gap = prev.y - line.y;
      const sizeChange = Math.abs(line.size - prev.size) > Math.max(1, prev.size * 0.15);
      const bigGap = gap > spacing * 1.45 || gap < -spacing * 0.5;
      const width = right - left;
      // Linha que termina bem antes da margem direita encerra o parágrafo.
      const prevShort =
        (prev.xEnd < right - width * 0.15 && /[.!?:;)"'\]]$/.test(prev.text.trim())) ||
        prev.xEnd < left + width * 0.65;
      const styleChange = lineStyle(line) !== lineStyle(prev);
      const indented =
        line.x > left + bodySize * 1.5 &&
        prev.x <= left + bodySize * 0.5 &&
        !BULLET.test(prev.text);
      const listItem = BULLET.test(line.text) || NUMBERED.test(line.text);
      if (sizeChange || bigGap || prevShort || indented || styleChange || listItem) flush();
    }
    group.push(line);
  }
  flush();
  return blocks;
}

export async function pdfToDoc(
  bytes: Uint8Array,
  fileName: string,
  options: { mode: "text" | "images"; imageFallback: boolean },
  onProgress: (message: string) => void,
): Promise<Doc> {
  const { pdf, destroy } = await openPdf(bytes, fileName);
  const blocks: Block[] = [];
  let firstSize: { width: number; height: number } | undefined;
  try {
    // Tamanho do corpo do texto: o mais comum no documento (amostra das primeiras páginas).
    const pages: { lines: TextLine[]; width: number; height: number; page: PdfPageProxy }[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      onProgress(`Lendo página ${n} de ${pdf.numPages}`);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      firstSize ??= { width: viewport.width, height: viewport.height };
      const lines = options.mode === "text" ? groupLines(await pageItems(page)) : [];
      pages.push({ lines, width: viewport.width, height: viewport.height, page });
      await yieldToUi();
    }
    const sizes: number[] = [];
    for (const { lines } of pages)
      for (const line of lines)
        for (let i = 0; i < line.text.length; i += 20) sizes.push(line.size);
    const bodySize = median(sizes) || 11;

    for (const [index, { lines, width, height, page }] of pages.entries()) {
      // No modo imagem, cada imagem ocupa a página inteira: a quebra é natural.
      if (index > 0 && options.mode === "text") blocks.push({ kind: "pageBreak" });
      const chars = lines.reduce((sum, line) => sum + line.text.trim().length, 0);
      if (options.mode === "images" || (options.imageFallback && chars < 10)) {
        // Página escaneada (sem texto) ou modo "aparência idêntica": entra como imagem.
        onProgress(`Desenhando página ${index + 1} de ${pages.length}`);
        const { canvas } = await renderPage(page, 150);
        blocks.push({
          kind: "image",
          data: await canvasToBytes(canvas, "image/jpeg", 0.85),
          mime: "image/jpeg",
          width,
          height,
        });
        canvas.width = canvas.height = 0;
      } else {
        blocks.push(...linesToBlocks(lines, width, bodySize));
      }
      page.cleanup();
    }
  } finally {
    await destroy();
  }
  const size = firstSize ?? { width: 595.28, height: 841.89 };
  const margin = options.mode === "images" ? 0 : 56.7;
  return {
    blocks,
    page: { ...size, margin: { top: margin, right: margin, bottom: margin, left: margin } },
  };
}
