// Word → PDF com a aparência do original. O .docx é renderizado pelo próprio
// navegador (docx-preview) num iframe isolado do CSS do app, com as quebras de
// página que o Word gravou no arquivo. Cada página vira uma imagem (via SVG
// foreignObject) e recebe por cima uma camada de texto invisível, para o PDF
// continuar pesquisável e com texto selecionável; links continuam clicáveis.
import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";
import {
  fixFloatingTables,
  fixRenderedDrawings,
  keepDrawingsInCells,
  prepareDocx,
} from "./docx-fixups";
import { yieldToUi } from "./model";
import { canvasToBytes, UserError } from "./util";
import { makeSanitizer, textWidth } from "./write-pdf";

type Progress = (message: string) => void;

/** Pixels de imagem por pixel CSS (2 ≈ 192 dpi). */
const SCALE = 2;
const PX_TO_PT = 0.75;
/** Altura de uma página A4 em pixels CSS, para documentos sem tamanho de página. */
const A4_HEIGHT_PX = 1122.5;

/**
 * Fontes comuns do Office que muitas vezes não estão instaladas (a Aptos, padrão
 * do Word atual, vem da nuvem do Office; a Calibri não existe fora do Windows).
 * Sem elas o navegador cairia na Times New Roman: troca por fontes parecidas
 * na largura, usando a original quando ela existe.
 */
const FONT_FALLBACKS: [string, string[]][] = [
  ["Aptos", ["Aptos", "Arial", "Liberation Sans", "Arimo", "Helvetica"]],
  ["Aptos Display", ["Aptos Display", "Aptos", "Arial", "Liberation Sans", "Helvetica"]],
  ["Aptos Narrow", ["Aptos Narrow", "Arial Narrow", "Liberation Sans Narrow", "Arial"]],
  ["Calibri", ["Calibri", "Carlito", "Arial", "Liberation Sans", "Helvetica"]],
  ["Calibri Light", ["Calibri Light", "Calibri", "Carlito", "Arial", "Helvetica"]],
  ["Cambria", ["Cambria", "Caladea", "Times New Roman", "Liberation Serif", "Tinos", "Times"]],
];

function fontAliasCss() {
  const faces: string[] = [];
  const variants: [number, string, string][] = [
    [400, "normal", ""],
    [700, "normal", " Bold"],
    [400, "italic", " Italic"],
    [700, "italic", " Bold Italic"],
  ];
  for (const [family, sources] of FONT_FALLBACKS) {
    for (const [weight, style, suffix] of variants) {
      const src = sources.map((name) => `local("${name}${suffix}")`).join(", ");
      faces.push(
        `@font-face { font-family: "${family}"; font-weight: ${weight}; font-style: ${style}; src: ${src}; }`,
      );
    }
  }
  return faces.join("\n");
}

/** Ajustes sobre o CSS do docx-preview para ficar mais próximo do Word. */
const EXTRA_CSS = `
${fontAliasCss()}
html, body { margin: 0; padding: 0; background: #fff; }
.docx { hyphens: manual; -webkit-hyphens: manual; }
section.docx { background: #fff; margin: 0; box-shadow: none; isolation: isolate; }
`;

type Rect = { x: number; y: number; w: number; h: number };
type Word = Rect & { text: string; size: number };
type Link = Rect & { url: string };
/** Faixa vertical da seção copiada para a página: [src, src + h) vai para `dst`. */
type Band = { src: number; h: number; dst: number };
type PageSlice = { bands: Band[] };

type SectionLayout = {
  el: HTMLElement;
  width: number;
  height: number;
  pageHeight: number;
  counters: string;
  words: Word[];
  links: Link[];
  pages: PageSlice[];
};

export async function docxToPdfLayout(bytes: Uint8Array, title: string, onProgress: Progress) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    left: "-20000px",
    top: "0",
    width: "1600px",
    height: "1200px",
    border: "0",
    pointerEvents: "none",
  });
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error("iframe sem documento");
    // Modo padrão (não "quirks"), sem lang: o Word não hifeniza por padrão.
    doc.open();
    doc.write("<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>");
    doc.close();

    onProgress("Montando as páginas do Word...");
    const { renderAsync } = await import("docx-preview");
    const prepared = await prepareDocx(bytes);
    await renderAsync(prepared.data, doc.body, doc.head, {
      inWrapper: false,
      ignoreLastRenderedPageBreak: false,
      useBase64URL: true,
      experimental: true,
      renderChanges: false,
      renderComments: false,
    });
    fixRenderedDrawings(doc);
    fixFloatingTables(doc, prepared.floats);
    const extra = doc.createElement("style");
    extra.textContent = EXTRA_CSS;
    doc.head.appendChild(extra);

    await doc.fonts.ready;
    await Promise.all(
      Array.from(doc.images, (img) => (img.complete ? undefined : img.decode().catch(() => {}))),
    );

    keepDrawingsInCells(doc);
    repaginate(doc);
    const sections = Array.from(doc.body.children).filter(
      (el): el is HTMLElement => el.localName === "section",
    );
    if (!sections.length) throw new UserError("O documento do Word está vazio.");

    const css = Array.from(doc.querySelectorAll("style"), (s) => s.textContent ?? "").join("\n");
    const counters = counterSnapshots(doc, sections);
    const layouts = sections.map((el, i) => measureSection(el, counters[i] ?? ""));

    const lib = await import("pdf-lib");
    const out = await lib.PDFDocument.create();
    out.setProducer("EuAmoPDF");
    out.setCreator("EuAmoPDF");
    out.setTitle(title);
    const font = await out.embedFont(lib.StandardFonts.Helvetica);
    const sanitize = makeSanitizer(font);

    const total = layouts.reduce((sum, l) => sum + l.pages.length, 0);
    let done = 0;
    for (const layout of layouts) {
      const image = await rasterize(layout, css);
      for (const slice of layout.pages) {
        done += 1;
        onProgress(`Gerando a página ${done} de ${total}...`);
        const jpg = await renderPage(image, layout, slice);
        const page = out.addPage([layout.width * PX_TO_PT, layout.pageHeight * PX_TO_PT]);
        const embedded = await out.embedJpg(jpg);
        page.drawImage(embedded, {
          x: 0,
          y: 0,
          width: page.getWidth(),
          height: page.getHeight(),
        });
        drawTextLayer(lib, page, font, sanitize, layout, slice);
        drawLinks(lib, out, page, layout, slice);
        await yieldToUi();
      }
    }
    return out.save();
  } finally {
    frame.remove();
  }
}

/* ------------------------------------------------------------------ */
/* Paginação                                                           */
/* ------------------------------------------------------------------ */

/**
 * O docx-preview só quebra a página onde o Word marcou ao salvar ou em quebras
 * explícitas. Se o conteúdo passar da altura da página (documento salvo por
 * outro programa, fonte substituta mais larga), os blocos que sobram vão para
 * uma página nova, com o mesmo cabeçalho e rodapé. Parágrafos vazios que
 * sobram no fim da página são descartados (não geram uma página em branco).
 */
function repaginate(doc: Document) {
  const view = doc.defaultView!;
  let section = doc.body.firstElementChild as HTMLElement | null;
  for (let guard = 0; section && guard < 5000; guard += 1) {
    if (section.localName === "section") {
      for (let again = 0; again < 50 && splitSection(section, view) === "again"; again += 1);
    }
    section = section.nextElementSibling as HTMLElement | null;
  }
}

/** Bloco sem nada visível: sem texto, imagem, tabela nem marcador de lista. */
function isBlank(el: Element, view: Window) {
  if (el.textContent?.trim() || el.querySelector("img, svg, canvas, table, hr")) return false;
  const marker = view.getComputedStyle(el, "::before").content;
  return !marker || marker === "none" || marker === "normal";
}

function splitSection(section: HTMLElement, view: Window): "again" | undefined {
  const style = view.getComputedStyle(section);
  const pageHeight = parseFloat(style.minHeight);
  const height = section.scrollHeight;
  if (!(pageHeight > 0) || height <= pageHeight + 2) return undefined;

  const box = section.getBoundingClientRect();
  const kids = Array.from(section.children) as HTMLElement[];
  const footer = kids.find((c) => c.localName === "footer");
  const padBottom = parseFloat(style.paddingBottom) || 0;
  const contentEnd = footer
    ? Math.min(footer.getBoundingClientRect().top - box.top, height - padBottom)
    : height - padBottom;
  // Onde o conteúdo tem de terminar numa página da altura certa.
  const limit = pageHeight - (height - contentEnd);
  const bottom = (el: Element) => el.getBoundingClientRect().bottom - box.top;

  const articles = kids.filter((c) => c.localName === "article");
  const blocks = articles.flatMap((a) => Array.from(a.children) as HTMLElement[]);
  const index = blocks.findIndex(
    (b) => b.getBoundingClientRect().height > 0 && bottom(b) > limit + 0.5,
  );
  if (index < 0) return undefined;
  let first = blocks[index]!;
  const rest = first.localName === "table" ? splitTable(first, limit, box.top) : undefined;
  if (rest) {
    first.after(rest);
    first = rest;
  } else {
    const moved = blocks.slice(index);
    if (moved.every((b) => isBlank(b, view))) {
      for (const b of moved) b.style.display = "none";
      return "again";
    }
    // Bloco que não cabe nem numa página vazia (ou nada antes dele na página):
    // mudar de página não resolve; fica para o fatiamento da imagem.
    const contentTop = articles[0]!.getBoundingClientRect().top - box.top;
    const tooTall = first.getBoundingClientRect().height > limit - contentTop;
    if (tooTall || blocks.slice(0, index).every((b) => isBlank(b, view))) return undefined;
  }

  const fresh = section.cloneNode(false) as HTMLElement;
  const header = kids.find((c) => c.localName === "header");
  if (header) fresh.appendChild(header.cloneNode(true));
  let moving = false;
  for (const article of articles) {
    const target = article.cloneNode(false) as HTMLElement;
    for (const block of Array.from(article.children)) {
      if (block === first) moving = true;
      if (moving) target.appendChild(block);
    }
    if (target.childNodes.length) fresh.appendChild(target);
  }
  if (footer) fresh.appendChild(footer.cloneNode(true));
  section.after(fresh);
  return undefined;
}

/** Divide a tabela antes da primeira linha que passa do limite; devolve a parte de baixo. */
function splitTable(table: HTMLElement, limit: number, top: number) {
  const rows = Array.from((table as HTMLTableElement).rows);
  const index = rows.findIndex((r) => r.getBoundingClientRect().bottom - top > limit + 0.5);
  const row = rows[index];
  if (index <= 0 || !row || row.parentElement !== rows[0]!.parentElement) return undefined;
  const clone = table.cloneNode(false) as HTMLElement;
  for (const col of Array.from(table.children)) {
    if (col.localName === "colgroup") clone.appendChild(col.cloneNode(true));
  }
  const body = row.parentElement!.cloneNode(false) as HTMLElement;
  for (const r of rows.slice(index)) if (r.parentElement === row.parentElement) body.appendChild(r);
  clone.appendChild(body);
  return clone;
}

/* ------------------------------------------------------------------ */
/* Contadores das listas numeradas                                     */
/* ------------------------------------------------------------------ */

/**
 * O docx-preview numera as listas com contadores CSS zerados na raiz do
 * documento. Como cada página é desenhada separadamente, a numeração
 * recomeçaria a cada página: aqui calculamos o valor dos contadores no
 * início de cada seção para reiniciá-los no ponto certo.
 */
function counterSnapshots(doc: Document, sections: HTMLElement[]) {
  const increments = new Map<string, [string, number][]>();
  const sets = new Map<string, [string, number][]>();
  const values = new Map<string, number>();
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof (doc.defaultView as typeof window).CSSStyleRule)) continue;
      const selector = rule.selectorText.trim();
      const before = /^p\.([\w-]+)::?before$/.exec(selector);
      const own = /^p\.([\w-]+)$/.exec(selector);
      if (before && rule.style.counterIncrement) {
        increments.set(before[1]!, parseCounters(rule.style.counterIncrement, 1));
      } else if (own && rule.style.counterSet) {
        sets.set(own[1]!, parseCounters(rule.style.counterSet, 0));
      } else if (selector === ":root" && rule.style.counterReset) {
        for (const [name, value] of parseCounters(rule.style.counterReset, 0))
          values.set(name, value);
      }
    }
  }
  if (!increments.size) return sections.map(() => "");

  const snapshots: string[] = [];
  for (const section of sections) {
    snapshots.push(Array.from(values, ([name, value]) => `${name} ${value}`).join(" "));
    for (const p of Array.from(section.getElementsByTagName("p"))) {
      for (const cls of Array.from(p.classList)) {
        for (const [name, value] of sets.get(cls) ?? []) values.set(name, value);
      }
      for (const cls of Array.from(p.classList)) {
        for (const [name, value] of increments.get(cls) ?? [])
          values.set(name, (values.get(name) ?? 0) + value);
      }
    }
  }
  return snapshots;
}

function parseCounters(text: string, fallback: number): [string, number][] {
  const out: [string, number][] = [];
  const tokens = text.trim().split(/\s+/);
  for (let i = 0; i < tokens.length; i += 1) {
    const name = tokens[i]!;
    if (!name || name === "none" || /^-?\d+$/.test(name)) continue;
    const next = tokens[i + 1];
    if (next !== undefined && /^-?\d+$/.test(next)) {
      out.push([name, Number(next)]);
      i += 1;
    } else {
      out.push([name, fallback]);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Medição: tamanho da página, palavras, links e onde quebrar          */
/* ------------------------------------------------------------------ */

function measureSection(el: HTMLElement, counters: string): SectionLayout {
  const box = el.getBoundingClientRect();
  const width = box.width;
  const height = el.scrollHeight;
  const view = el.ownerDocument.defaultView!;
  const minHeight = parseFloat(view.getComputedStyle(el).minHeight);
  const pageHeight = minHeight > 0 ? minHeight : A4_HEIGHT_PX;
  const rel = (r: DOMRect): Rect => ({
    x: r.left - box.left,
    y: r.top - box.top,
    w: r.width,
    h: r.height,
  });
  const visible = (r: Rect) =>
    r.w > 0.5 && r.h > 0.5 && r.x < width && r.x + r.w > 0 && r.y < height && r.y + r.h > 0;

  // Palavras com posição (camada de texto invisível).
  const words: Word[] = [];
  const sizes = new Map<Element, number>();
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = el.ownerDocument.createRange();
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data;
    const parent = node.parentElement;
    if (!parent || !/\S/.test(text) || parent.closest("style, script")) continue;
    let size = sizes.get(parent);
    if (size === undefined) {
      size = parseFloat(view.getComputedStyle(parent).fontSize) || 14.67;
      sizes.set(parent, size);
    }
    for (const match of text.matchAll(/\S+/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      // Palavra partida entre linhas: o texto inteiro vai no primeiro pedaço.
      const first = Array.from(range.getClientRects()).map(rel).find(visible);
      if (first) words.push({ ...first, text: match[0], size });
    }
  }

  const links: Link[] = [];
  for (const a of Array.from(el.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const url = a.getAttribute("href") ?? "";
    if (!/^(https?:|mailto:)/i.test(url)) continue;
    for (const r of Array.from(a.getClientRects()).map(rel).filter(visible))
      links.push({ ...r, url });
  }

  return {
    el,
    width,
    height,
    pageHeight,
    counters,
    words,
    links,
    pages: paginate(el, box, height, pageHeight, words),
  };
}

/**
 * Uma seção normalmente é uma página. Se o conteúdo passar da altura da
 * página (documento sem as marcas de quebra do Word, ou fonte substituta mais
 * larga), ela é fatiada entre linhas de texto: cada fatia repete a área do
 * cabeçalho e a do rodapé.
 */
function paginate(
  el: HTMLElement,
  box: DOMRect,
  height: number,
  pageHeight: number,
  words: Word[],
): PageSlice[] {
  if (height <= pageHeight + 2) return [{ bands: [{ src: 0, h: pageHeight, dst: 0 }] }];

  const view = el.ownerDocument.defaultView!;
  const style = view.getComputedStyle(el);
  const children = Array.from(el.children) as HTMLElement[];
  const article = children.find((c) => c.localName === "article");
  const footer = children.find((c) => c.localName === "footer");
  const top = (c: Element) => c.getBoundingClientRect().top - box.top;
  const padBottom = parseFloat(style.paddingBottom) || 0;
  const topArea = article ? Math.max(0, top(article)) : parseFloat(style.paddingTop) || 0;
  const contentEnd = footer ? Math.min(top(footer), height - padBottom) : height - padBottom;
  const bottomArea = Math.max(0, height - contentEnd);
  let capacity = pageHeight - topArea - bottomArea;
  if (capacity < pageHeight * 0.3) capacity = pageHeight * 0.8;

  // Faixas que não podem ser cortadas: linhas de texto e imagens.
  const blocked: [number, number][] = words.map((w) => [w.y, w.y + w.h]);
  for (const img of Array.from(el.querySelectorAll("img, svg, canvas"))) {
    const r = img.getBoundingClientRect();
    if (r.height > 0 && r.height < capacity) blocked.push([r.top - box.top, r.bottom - box.top]);
  }
  blocked.sort((a, b) => a[0] - b[0]);
  const isFree = (y: number) => !blocked.some(([a, b]) => a + 0.5 < y && y < b - 0.5);

  const pages: PageSlice[] = [];
  let pos = topArea;
  while (pos < contentEnd - 1) {
    const limit = pos + capacity;
    let cut = Math.min(limit, contentEnd);
    if (limit < contentEnd && !isFree(limit)) {
      // Maior ponto livre antes do limite (o início de alguma linha).
      const candidates = blocked
        .map(([a]) => a)
        .filter((y) => y > pos + capacity * 0.3 && y <= limit && isFree(y));
      cut = candidates.length ? Math.max(...candidates) : limit;
    }
    const bands: Band[] = [];
    if (topArea > 0) bands.push({ src: 0, h: topArea, dst: 0 });
    bands.push({ src: pos, h: cut - pos, dst: topArea });
    if (bottomArea > 0)
      bands.push({ src: contentEnd, h: bottomArea, dst: pageHeight - bottomArea });
    pages.push({ bands });
    pos = cut;
  }
  return pages.length ? pages : [{ bands: [{ src: 0, h: pageHeight, dst: 0 }] }];
}

/** Onde um retângulo da seção aparece numa fatia (ou undefined se não aparece). */
function place(r: Rect, slice: PageSlice): Rect | undefined {
  const center = r.y + r.h / 2;
  const band = slice.bands.find((b) => center >= b.src && center < b.src + b.h);
  return band ? { ...r, y: r.y - band.src + band.dst } : undefined;
}

/* ------------------------------------------------------------------ */
/* Rasterização                                                        */
/* ------------------------------------------------------------------ */

function escapeText(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Desenha a seção num SVG (foreignObject) que o navegador rasteriza como imagem. */
async function rasterize(layout: SectionLayout, css: string) {
  const { width, height } = layout;
  const html = new XMLSerializer().serializeToString(layout.el);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SCALE}" height="${height * SCALE}" ` +
    `viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;counter-reset:${layout.counters || "none"}">` +
    `<style>${escapeText(css)}</style>${html}</div></foreignObject></svg>`;
  const img = new Image();
  img.decoding = "sync";
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}

async function renderPage(image: HTMLImageElement, layout: SectionLayout, slice: PageSlice) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(layout.width * SCALE);
  canvas.height = Math.round(layout.pageHeight * SCALE);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const band of slice.bands) {
    const h = Math.min(band.h, layout.height - band.src);
    if (h <= 0) continue;
    ctx.drawImage(
      image,
      0,
      band.src * SCALE,
      layout.width * SCALE,
      h * SCALE,
      0,
      band.dst * SCALE,
      layout.width * SCALE,
      h * SCALE,
    );
  }
  return canvasToBytes(canvas, "image/jpeg", 0.92);
}

/* ------------------------------------------------------------------ */
/* Camada de texto e links                                             */
/* ------------------------------------------------------------------ */

type PdfLib = typeof import("pdf-lib");

/** Junta palavras vizinhas da mesma linha (o copiar/colar sai com espaços). */
function groupLines(words: Word[]) {
  const lines: Word[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (
      last &&
      Math.abs(last.y - word.y) < 2 &&
      Math.abs(last.size - word.size) < 0.5 &&
      word.x >= last.x + last.w - 1 &&
      word.x - (last.x + last.w) < word.size * 3
    ) {
      // Pedaços colados (a mesma palavra dividida em trechos do Word) não levam espaço.
      const gap = word.x - (last.x + last.w);
      last.text += gap < word.size * 0.12 ? word.text : ` ${word.text}`;
      last.w = word.x + word.w - last.x;
      last.h = Math.max(last.h, word.h);
    } else {
      lines.push({ ...word });
    }
  }
  return lines;
}

function drawTextLayer(
  lib: PdfLib,
  page: PDFPage,
  font: PDFFont,
  sanitize: (text: string) => string,
  layout: SectionLayout,
  slice: PageSlice,
) {
  const placed = layout.words.flatMap((w) => {
    const r = place(w, slice);
    return r ? [{ ...w, ...r }] : [];
  });
  if (!placed.length) return;
  const pageHeight = page.getHeight();
  page.pushOperators(
    lib.pushGraphicsState(),
    lib.setTextRenderingMode(lib.TextRenderingMode.Invisible),
  );
  for (const line of groupLines(placed)) {
    const text = sanitize(line.text);
    const size = Math.max(1, line.size * PX_TO_PT);
    const natural = textWidth(font, text, size);
    if (!text.trim() || natural <= 0) continue;
    const squeeze = ((line.w * PX_TO_PT) / natural) * 100;
    const baseline = line.y + (line.h - line.size) / 2 + line.size * 0.8;
    page.pushOperators(lib.setCharacterSqueeze(Math.min(1000, Math.max(1, squeeze))));
    page.drawText(text, {
      x: line.x * PX_TO_PT,
      y: pageHeight - baseline * PX_TO_PT,
      size,
      font,
    });
  }
  page.pushOperators(lib.popGraphicsState());
}

function drawLinks(
  lib: PdfLib,
  out: PDFDocument,
  page: PDFPage,
  layout: SectionLayout,
  slice: PageSlice,
) {
  const pageHeight = page.getHeight();
  for (const link of layout.links) {
    const r = place(link, slice);
    if (!r) continue;
    const x = r.x * PX_TO_PT;
    const y = pageHeight - (r.y + r.h) * PX_TO_PT;
    const annot = out.context.register(
      out.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [x, y, x + r.w * PX_TO_PT, y + r.h * PX_TO_PT],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: lib.PDFString.of(link.url) },
      }),
    );
    page.node.addAnnot(annot);
  }
}
