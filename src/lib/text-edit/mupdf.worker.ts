// Worker com o MuPDF (WebAssembly, ~10 MB): fica fora da thread da tela.
// - extract: lê os parágrafos de uma página, com fonte, tamanho e cor.
// - redact: copia a página para um PDF novo e apaga de verdade o texto das
//   áreas indicadas (sem tarja preta; imagens e desenhos ficam intactos).
// - select: áreas do texto entre dois pontos (seleção para realçar).
// - annotate: copia a página para um PDF novo com as marcações como anotações.
// - markups: lê as marcações feitas pelo app (para editar de novo) e devolve
//   a página sem elas, para mostrar por baixo das marcações editáveis.
import type * as Mupdf from "mupdf";
import type { Markup, PageMarkups, Point, Quad } from "../markup/types";
import { NOTE_SIZE } from "../markup/types";
import type { FontFamily, PageText, Paragraph, Rect, TextAlign, TextBlock, TextRun } from "./types";

export type WorkerRequest = { id: number; docId: string; bytes?: Uint8Array; index: number } & (
  | { op: "extract" }
  | { op: "redact"; rects: Rect[] }
  | { op: "select"; a: Point; b: Point }
  | { op: "annotate"; markups: Markup[]; replace: boolean }
  | { op: "markups" }
);

export type WorkerResponse =
  | { id: number; ok: true; result: PageText | Uint8Array | Quad[] | PageMarkups }
  | { id: number; ok: false; error: string; code?: "password" | "missing" };

class CodedError extends Error {
  code: "password" | "missing";
  constructor(message: string, code: "password" | "missing") {
    super(message);
    this.code = code;
  }
}

// O MuPDF tem "await" no topo: com import estático, o worker só passaria a
// ouvir mensagens depois de carregar o WebAssembly e perderia as primeiras.
let mupdf: typeof Mupdf;
const ready = import("mupdf").then((module) => {
  mupdf = module;
});

const docs = new Map<string, Mupdf.PDFDocument>();

function openDoc(docId: string, bytes?: Uint8Array) {
  let doc = docs.get(docId);
  if (!doc) {
    if (!bytes) throw new CodedError("Documento não carregado no worker", "missing");
    doc = new mupdf.PDFDocument(bytes);
    if (doc.needsPassword()) throw new CodedError("PDF protegido por senha", "password");
    docs.set(docId, doc);
  }
  return doc;
}

// --- Leitura do texto -------------------------------------------------------

type Char = { c: string; font: string; style: Omit<TextRun, "text"> };
type Line = { bbox: Rect; baseline: number; size: number; chars: Char[] };

const round = (n: number, step = 0.1) => Math.round(n / step) * step;

function family(font: Mupdf.Font, name: string): FontFamily {
  if (font.isMono() || /mono|courier|consolas|menlo|code/i.test(name)) return "mono";
  if (
    font.isSerif() ||
    /times|georgia|garamond|cambria|serif|palatino|book|minion|merriweather|baskerville|caslon|didot|bodoni|tiempos|charter|constantia/i.test(
      name,
    )
  ) {
    return /sans/i.test(name) ? "sans" : "serif";
  }
  return "sans";
}

function hex(color: number[]) {
  let rgb: number[];
  if (color.length === 1) rgb = [color[0]!, color[0]!, color[0]!];
  else if (color.length === 4) {
    const [c, m, y, k] = color as [number, number, number, number];
    rgb = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
  } else rgb = color.slice(0, 3);
  return `#${rgb
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const cleanFontName = (name: string) => name.replace(/^[A-Z]{6}\+/, "");

function readLines(page: Mupdf.PDFPage) {
  const blocks: Line[][] = [];
  let lines: Line[] = [];
  let line: Line | null = null;
  let horizontal = true;
  const text = page.toStructuredText("preserve-whitespace");
  text.walk({
    beginTextBlock() {
      lines = [];
    },
    beginLine(bbox, _wmode, dir) {
      // Só texto na horizontal, da esquerda para a direita, é editável.
      horizontal = Math.abs(dir[0] - 1) < 0.01 && Math.abs(dir[1]) < 0.01;
      line = { bbox: bbox as Rect, baseline: 0, size: 0, chars: [] };
    },
    onChar(c, origin, font, size, _quad, color) {
      if (!line || !horizontal) return;
      const name = cleanFontName(font.getName());
      if (!line.chars.length) line.baseline = origin[1];
      line.size = Math.max(line.size, size);
      line.chars.push({
        c,
        font: name,
        style: {
          family: family(font, name),
          bold: font.isBold() || /bold|black|heavy|semibold|demi/i.test(name),
          italic: font.isItalic() || /italic|oblique/i.test(name),
          underline: false,
          size: round(size),
          color: hex(color),
        },
      });
    },
    endLine() {
      if (line && horizontal && line.chars.some((ch) => ch.c.trim())) lines.push(line);
      line = null;
    },
    endTextBlock() {
      if (lines.length) blocks.push(lines);
    },
  });
  text.destroy();
  return blocks;
}

const overlapX = (a: Rect, b: Rect) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
const union = (rects: Rect[]): Rect => [
  Math.min(...rects.map((r) => r[0])),
  Math.min(...rects.map((r) => r[1])),
  Math.max(...rects.map((r) => r[2])),
  Math.max(...rects.map((r) => r[3])),
];

/**
 * O MuPDF às vezes junta numa caixa linhas lado a lado (células de uma mesma
 * linha de tabela, colunas). Separa em grupos de linhas empilhadas.
 */
function splitColumns(lines: Line[]) {
  const groups: Line[][] = [];
  for (const line of lines) {
    const h = line.bbox[3] - line.bbox[1];
    const target = groups.find((group) => {
      const last = group[group.length - 1]!;
      const gap = line.bbox[1] - last.bbox[3];
      return gap > -h * 0.5 && gap < h * 1.6 && overlapX(last.bbox, line.bbox) > 0;
    });
    if (target) target.push(line);
    else groups.push([line]);
  }
  return groups;
}

const sameStyle = (a: Omit<TextRun, "text">, b: Omit<TextRun, "text">) =>
  a.family === b.family &&
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.size === b.size &&
  a.color === b.color;

function lineRuns(line: Line): TextRun[] {
  const runs: TextRun[] = [];
  for (const ch of line.chars) {
    const last = runs[runs.length - 1];
    // Espaços herdam o estilo do trecho anterior (evita trechos picados).
    if (last && (sameStyle(last, ch.style) || !ch.c.trim())) last.text += ch.c;
    else runs.push({ ...ch.style, text: ch.c });
  }
  // Tira espaços do fim da linha.
  while (runs.length) {
    const last = runs[runs.length - 1]!;
    last.text = last.text.replace(/\s+$/, "");
    if (last.text) break;
    runs.pop();
  }
  return runs;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const BULLET = /^\s*([•●▪◦‣\-–—*]|\d+[.)]|[a-z][.)])\s/i;

function buildBlock(lines: Line[], id: string, pageWidth: number): TextBlock {
  const bbox = union(lines.map((l) => l.bbox));
  const width = bbox[2] - bbox[0];
  const sizes = lines.map((l) => l.size);
  const size = median(sizes);
  const pitches = lines.slice(1).map((l, i) => l.baseline - lines[i]!.baseline);
  const pitch = median(pitches);
  const lineHeight = pitches.length ? Math.min(2.5, Math.max(1, round(pitch / size, 0.05))) : 1.2;

  const lefts = lines.map((l) => l.bbox[0]);
  const rights = lines.map((l) => l.bbox[2]);
  const centers = lines.map((l) => (l.bbox[0] + l.bbox[2]) / 2);
  const near = (values: number[], tol = 2) => Math.max(...values) - Math.min(...values) <= tol;
  let align: TextAlign = "left";
  if (lines.length > 1) {
    const full = rights.slice(0, -1);
    if (!near(lefts) && near(centers, 3)) align = "center";
    else if (!near(lefts) && near(rights)) align = "right";
    else if (near(lefts) && lines.length > 2 && near(full, 1.5) && width > size * 15)
      align = "justify";
  } else if (Math.abs(centers[0]! - pageWidth / 2) < 3 && lefts[0]! > pageWidth * 0.15) {
    align = "center";
  }

  const paragraphs: Paragraph[] = [];
  let current: Paragraph = [];
  lines.forEach((line, i) => {
    const runs = lineRuns(line);
    const next = lines[i + 1];
    if (current.length && runs.length) {
      const prev = current[current.length - 1]!;
      // Junta com a linha anterior: espaço, exceto depois de hífen.
      if (!/-$/.test(prev.text)) prev.text += " ";
    }
    current.push(...runs);
    const text = line.chars.map((ch) => ch.c).join("");
    const short =
      align !== "center" &&
      align !== "right" &&
      line.bbox[2] < bbox[2] - Math.max(width * 0.15, size * 3);
    const nextText = next?.chars.map((ch) => ch.c).join("") ?? "";
    const bigGap = next && pitch && next.baseline - line.baseline > pitch * 1.5;
    const breakHere =
      !next ||
      align === "center" ||
      align === "right" ||
      short ||
      bigGap ||
      BULLET.test(nextText) ||
      (text.trim().endsWith(":") && BULLET.test(nextText));
    if (breakHere) {
      paragraphs.push(current);
      current = [];
    }
  });
  if (current.length) paragraphs.push(current);

  const fonts = new Map<string, number>();
  for (const ch of lines.flatMap((l) => l.chars)) fonts.set(ch.font, (fonts.get(ch.font) ?? 0) + 1);
  const fontName = [...fonts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  return {
    id,
    bbox,
    baseline: lines[0]!.baseline,
    lineRects: lines.map((l) => l.bbox),
    paragraphs,
    align,
    lineHeight,
    fontName,
  };
}

function extract(doc: Mupdf.PDFDocument, index: number): PageText {
  const page = doc.loadPage(index);
  try {
    const bounds = page.getBounds();
    const blocks = readLines(page);
    const result: TextBlock[] = [];
    for (const lines of blocks) {
      for (const group of splitColumns(lines)) {
        const block = buildBlock(group, `b${result.length}`, bounds[2] - bounds[0]);
        if (block.paragraphs.length) result.push(block);
      }
    }
    return { blocks: result, ctm: page.getTransform() as PageText["ctm"] };
  } finally {
    page.destroy();
  }
}

// --- Apagar texto -----------------------------------------------------------

/** PDF novo só com a página `index` (a original fica intacta). */
function copyPage(src: Mupdf.PDFDocument, index: number) {
  const out = new mupdf.PDFDocument();
  out.graftPage(-1, src, index);
  return { out, page: out.loadPage(0) };
}

function save(out: Mupdf.PDFDocument) {
  const buffer = out.saveToBuffer("compress,garbage");
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  out.destroy();
  return bytes;
}

function redact(src: Mupdf.PDFDocument, index: number, rects: Rect[]) {
  const { out, page } = copyPage(src, index);
  for (const [x0, y0, x1, y1] of rects) {
    // Encolhe a área na vertical: pega as letras da linha, não as vizinhas.
    const inset = (y1 - y0) * 0.25;
    const annot = page.createAnnotation("Redact");
    annot.setRect([x0 + 0.2, y0 + inset, x1 - 0.2, y1 - inset]);
  }
  if (rects.length) {
    page.applyRedactions(
      false,
      mupdf.PDFPage.REDACT_IMAGE_NONE,
      mupdf.PDFPage.REDACT_LINE_ART_NONE,
      mupdf.PDFPage.REDACT_TEXT_REMOVE,
    );
  }
  page.destroy();
  return save(out);
}

// --- Seleção de texto -------------------------------------------------------

// Texto estruturado das últimas páginas usadas (a seleção pede muitas vezes).
const texts = new Map<string, { page: Mupdf.PDFPage; text: Mupdf.StructuredText }>();

function select(docId: string, doc: Mupdf.PDFDocument, index: number, a: Point, b: Point) {
  const key = `${docId}:${index}`;
  let entry = texts.get(key);
  if (!entry) {
    const page = doc.loadPage(index);
    entry = { page, text: page.toStructuredText("") };
    texts.set(key, entry);
    if (texts.size > 4) {
      const [oldKey, old] = texts.entries().next().value!;
      old.text.destroy();
      old.page.destroy();
      texts.delete(oldKey);
    }
  }
  return entry.text.highlight(a, b, 500) as Quad[];
}

// --- Anotações --------------------------------------------------------------

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const TEXT_MARKS = { highlight: "Highlight", underline: "Underline", strike: "StrikeOut" } as const;

// --- Marcações do app ---------------------------------------------------------

const AUTHOR = "EuAmoPDF";
/** Chave no dicionário da anotação com a marcação original (JSON). */
const DATA_KEY = "EuAmoPDFMarkup";

function isOwn(annot: Mupdf.PDFAnnotation) {
  try {
    return annot.getAuthor() === AUTHOR;
  } catch {
    return false;
  }
}

const sameRect = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 0.5);

let readCount = 0;

/** Marcação a partir da anotação: o JSON guardado, ou a geometria atual. */
function readMarkup(annot: Mupdf.PDFAnnotation): Markup | null {
  const bounds = annot.getBounds();
  try {
    const raw = annot.getObject().get(DATA_KEY);
    if (raw.isString()) {
      const { bounds: saved, ...markup } = JSON.parse(raw.asString()) as Markup & {
        bounds?: number[];
      };
      // Se outro leitor mexeu na anotação, vale a geometria atual.
      if (saved && sameRect(saved, bounds)) return markup as Markup;
    }
  } catch {
    // JSON ausente ou estragado: lê a geometria.
  }
  const id = `pdf-${++readCount}`;
  const color = hex(annot.getColor());
  switch (annot.getType()) {
    case "Highlight":
      return { id, color, kind: "highlight", quads: annot.getQuadPoints() as Quad[] };
    case "Underline":
      return { id, color, kind: "underline", quads: annot.getQuadPoints() as Quad[] };
    case "StrikeOut":
      return { id, color, kind: "strike", quads: annot.getQuadPoints() as Quad[] };
    case "Ink":
      return {
        id,
        color,
        kind: "ink",
        paths: annot.getInkList() as Point[][],
        width: annot.getBorderWidth(),
        opacity: annot.getOpacity(),
      };
    case "Square":
    case "Circle": {
      const fill = annot.getInteriorColor();
      return {
        id,
        color,
        kind: annot.getType() === "Square" ? "rect" : "ellipse",
        rect: annot.getRect() as Rect,
        width: annot.getBorderWidth(),
        fill: fill.length ? hex(fill) : null,
      };
    }
    case "Line": {
      const [a, b] = annot.getLine() as Point[];
      if (!a || !b) return null;
      const arrow = annot.getLineEndingStyles().end !== "None";
      return { id, color, kind: arrow ? "arrow" : "line", a, b, width: annot.getBorderWidth() };
    }
    case "FreeText": {
      const da = annot.getDefaultAppearance();
      return {
        id,
        kind: "textbox",
        color: hex(da.color),
        size: da.size,
        rect: annot.getRect() as Rect,
        text: annot.getContents(),
      };
    }
    case "Text": {
      const [x, y] = annot.getRect();
      return { id, color, kind: "note", at: [x ?? 0, y ?? 0], text: annot.getContents() };
    }
    default:
      return null;
  }
}

function readMarkups(doc: Mupdf.PDFDocument, index: number): PageMarkups {
  const page = doc.loadPage(index) as Mupdf.PDFPage;
  const markups: Markup[] = [];
  for (const annot of page.getAnnotations()) {
    if (!isOwn(annot)) continue;
    const markup = readMarkup(annot);
    if (markup) markups.push(markup);
  }
  const stext = page.toStructuredText("preserve-whitespace");
  const hasText = stext.asText().trim().length > 0;
  stext.destroy();
  page.destroy();
  if (!markups.length) return { markups, hasText };
  // A página sem as marcações do app, para mostrar por baixo das editáveis.
  const { out, page: copy } = copyPage(doc, index);
  for (const annot of copy.getAnnotations()) if (isOwn(annot)) copy.deleteAnnotation(annot);
  copy.update();
  copy.destroy();
  return { markups, hasText, stripped: save(out) };
}

function annotate(src: Mupdf.PDFDocument, index: number, markups: Markup[], replace: boolean) {
  const { out, page } = copyPage(src, index);
  // Regravando: as marcações antigas do app saem (a lista já inclui as que ficam).
  if (replace)
    for (const annot of page.getAnnotations()) if (isOwn(annot)) page.deleteAnnotation(annot);
  const now = new Date();
  for (const m of markups) {
    let annot: Mupdf.PDFAnnotation;
    switch (m.kind) {
      case "highlight":
      case "underline":
      case "strike":
        annot = page.createAnnotation(TEXT_MARKS[m.kind]);
        annot.setQuadPoints(m.quads);
        break;
      case "ink":
        annot = page.createAnnotation("Ink");
        annot.setInkList(m.paths);
        annot.setBorderWidth(m.width);
        if (m.opacity < 1) annot.setOpacity(m.opacity);
        break;
      case "rect":
      case "ellipse":
        annot = page.createAnnotation(m.kind === "rect" ? "Square" : "Circle");
        annot.setRect(m.rect);
        annot.setBorderWidth(m.width);
        if (m.fill) annot.setInteriorColor(rgb(m.fill));
        break;
      case "line":
      case "arrow":
        annot = page.createAnnotation("Line");
        annot.setLine(m.a, m.b);
        annot.setBorderWidth(m.width);
        if (m.kind === "arrow") annot.setLineEndingStyles("None", "OpenArrow");
        break;
      case "textbox":
        annot = page.createAnnotation("FreeText");
        annot.setRect(m.rect);
        annot.setContents(m.text);
        annot.setDefaultAppearance("Helv", m.size, rgb(m.color));
        annot.setBorderWidth(0);
        break;
      case "note":
        annot = page.createAnnotation("Text");
        annot.setRect([m.at[0], m.at[1], m.at[0] + NOTE_SIZE, m.at[1] + NOTE_SIZE]);
        annot.setContents(m.text);
        annot.setIcon("Comment");
        break;
    }
    if (m.kind !== "textbox") annot.setColor(rgb(m.color));
    annot.setAuthor(AUTHOR);
    annot.setCreationDate(now);
    annot.setModificationDate(now);
    annot.update();
    // Guarda a marcação para poder editá-la de novo no app.
    annot
      .getObject()
      .put(DATA_KEY, out.newString(JSON.stringify({ ...m, bounds: annot.getBounds() })));
  }
  page.update();
  page.destroy();
  return save(out);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  let res: WorkerResponse;
  try {
    await ready;
    const doc = openDoc(req.docId, req.bytes);
    let result: PageText | Uint8Array | Quad[] | PageMarkups;
    switch (req.op) {
      case "extract":
        result = extract(doc, req.index);
        break;
      case "redact":
        result = redact(doc, req.index, req.rects);
        break;
      case "select":
        result = select(req.docId, doc, req.index, req.a, req.b);
        break;
      case "annotate":
        result = annotate(doc, req.index, req.markups, req.replace);
        break;
      case "markups":
        result = readMarkups(doc, req.index);
        break;
    }
    res = { id: req.id, ok: true, result };
  } catch (error) {
    res = {
      id: req.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      ...(error instanceof CodedError ? { code: error.code } : {}),
    };
  }
  if (res.ok && res.result instanceof Uint8Array) {
    self.postMessage(res, { transfer: [res.result.buffer] });
  } else if (res.ok && "stripped" in res.result && res.result.stripped) {
    self.postMessage(res, { transfer: [res.result.stripped.buffer] });
  } else self.postMessage(res);
};
