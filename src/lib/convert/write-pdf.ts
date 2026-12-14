// Gera um PDF a partir do modelo de documento, com texto selecionável.
// Usa as fontes padrão do PDF (Helvetica/Courier), que cobrem o português;
// caracteres fora dessa tabela são aproximados ou trocados por "?".
import type { PDFDocument, PDFFont, PDFImage, PDFPage, RGB } from "pdf-lib";
import {
  A4_PAGE,
  numberLists,
  type Doc,
  type ImageBlock,
  type PageSetup,
  type Paragraph,
  type Run,
  type Table,
} from "./model";

type PdfLib = typeof import("pdf-lib");

const BODY_SIZE = 11;
const LINE_FACTOR = 1.25;
const HEADING_SIZES = [22, 18, 15, 13, 12, 11];
const CODE_SIZE = 9.5;
const LIST_INDENT = 18;
const CELL_PAD = 4;

type FontSet = {
  sans: [PDFFont, PDFFont, PDFFont, PDFFont];
  mono: [PDFFont, PDFFont, PDFFont, PDFFont];
};

type Style = {
  font: PDFFont;
  size: number;
  color: RGB;
  underline: boolean;
  strike: boolean;
  link?: string | undefined;
};

type Piece = Style & { text: string; width: number; space: boolean };
type Line = {
  pieces: Piece[];
  width: number;
  height: number;
  size: number;
  endsParagraph: boolean;
};

type Prepared = {
  lines: Line[];
  indent: number;
  width: number;
  marker?: { text: string; style: Style } | undefined;
  align: Paragraph["align"];
  spaceBefore: number;
  spaceAfter: number;
  code: boolean;
  quote: boolean;
};

const REPLACEMENTS: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "⇒": "=>",
  "≤": "<=",
  "≥": ">=",
  "≠": "!=",
  "−": "-",
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "―": "—",
  "⁃": "-",
  "●": "•",
  "▪": "•",
  "◦": "•",
  "‣": "•",
  "■": "•",
  "✓": "v",
  "✔": "v",
  "✗": "x",
  "✘": "x",
  ﬁ: "fi",
  ﬂ: "fl",
  "\u2002": " ",
  "\u2003": " ",
  "\u2009": " ",
  "\u202f": " ",
  "\u2007": " ",
  "\u00a0": " ",
  // Marcadores do Word desenhados com a fonte Symbol/Wingdings (área privada).
  "\uf0b7": "•",
  "\uf0a7": "•",
  "\uf076": "•",
  "\uf0d8": ">",
  "\uf0fc": "v",
};
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;

const charWidths = new WeakMap<PDFFont, Map<string, number>>();

/**
 * Largura do texto SEM kerning. O `widthOfTextAtSize` do pdf-lib desconta o
 * kerning (ex.: "Te"), mas o `drawText` desenha sem ele — medir com kerning
 * faria o trecho seguinte começar por cima do anterior.
 */
export function textWidth(font: PDFFont, text: string, size: number) {
  let cache = charWidths.get(font);
  if (!cache) charWidths.set(font, (cache = new Map()));
  let units = 0;
  for (const char of text) {
    let w = cache.get(char);
    if (w === undefined) cache.set(char, (w = font.widthOfTextAtSize(char, 1000)));
    units += w;
  }
  return (units * size) / 1000;
}

/** Rede de segurança: troca o que a fonte padrão não consegue desenhar. */
export function makeSanitizer(font: PDFFont) {
  const supported = new Set(font.getCharacterSet());
  const cache = new Map<string, string>();
  return (text: string) =>
    Array.from(text.normalize("NFC").replace(INVISIBLE, ""))
      .map((char) => {
        // Quebras de linha são tratadas pelo layout, não desenhadas.
        if (char === "\n" || supported.has(char.codePointAt(0)!)) return char;
        let out = cache.get(char);
        if (out === undefined) {
          out = REPLACEMENTS[char];
          if (out === undefined) {
            // "ő" → "o": tira acentos que a tabela não tem.
            const base = char.normalize("NFD").replace(/[̀-ͯ]/g, "");
            out =
              base && Array.from(base).every((c) => supported.has(c.codePointAt(0)!)) ? base : "?";
          }
          cache.set(char, out);
        }
        return out;
      })
      .join("");
}

function hexColor(lib: PdfLib, hex: string | undefined, fallback: RGB) {
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return fallback;
  const n = parseInt(hex, 16);
  return lib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

class PdfWriter {
  page!: PDFPage;
  /** Posição vertical do cursor (de baixo para cima, como no PDF). */
  y = 0;
  empty = true;
  private sanitize: (text: string) => string;
  private images = new Map<Uint8Array, PDFImage>();
  private black: RGB;
  private gray: RGB;
  private linkBlue: RGB;

  constructor(
    private lib: PdfLib,
    private out: PDFDocument,
    private fonts: FontSet,
    private setup: PageSetup,
  ) {
    this.sanitize = makeSanitizer(fonts.sans[0]);
    this.black = lib.rgb(0.1, 0.1, 0.1);
    this.gray = lib.rgb(0.42, 0.42, 0.42);
    this.linkBlue = lib.rgb(0.07, 0.33, 0.8);
    this.newPage();
  }

  get contentWidth() {
    return this.setup.width - this.setup.margin.left - this.setup.margin.right;
  }
  get contentHeight() {
    return this.setup.height - this.setup.margin.top - this.setup.margin.bottom;
  }
  get left() {
    return this.setup.margin.left;
  }
  get bottom() {
    return this.setup.margin.bottom;
  }
  get room() {
    return this.y - this.bottom;
  }

  newPage() {
    this.page = this.out.addPage([this.setup.width, this.setup.height]);
    this.y = this.setup.height - this.setup.margin.top;
    this.empty = true;
  }

  /** Começa uma página nova se `height` não couber no espaço restante. */
  ensure(height: number) {
    if (!this.empty && height > this.room) this.newPage();
  }

  font(bold: boolean, italic: boolean, mono: boolean) {
    const set = mono ? this.fonts.mono : this.fonts.sans;
    return set[(bold ? 1 : 0) + (italic ? 2 : 0)]!;
  }

  runStyle(
    run: Run,
    base: {
      size: number;
      bold: boolean;
      italic: boolean;
      color?: RGB | undefined;
      mono?: boolean | undefined;
    },
  ): Style {
    const mono = !!(run.code || base.mono);
    return {
      font: this.font(!!(run.bold ?? base.bold), !!(run.italic ?? base.italic), mono),
      size: Math.min(
        96,
        Math.max(4, run.size ?? (mono && !base.mono ? base.size * 0.92 : base.size)),
      ),
      color:
        run.link && !run.color
          ? this.linkBlue
          : hexColor(this.lib, run.color, base.color ?? this.black),
      underline: !!(run.underline || run.link),
      strike: !!run.strike,
      link: run.link,
    };
  }

  /** Quebra os runs em linhas de no máximo `maxWidth` pontos. */
  layoutRuns(runs: Run[], maxWidth: number, base: Parameters<PdfWriter["runStyle"]>[1]): Line[] {
    const lines: Line[] = [];
    let current: Piece[] = [];
    let width = 0;
    const baseHeight = base.size;

    const pushLine = (endsParagraph: boolean) => {
      while (current.length && current[current.length - 1]!.space) {
        width -= current.pop()!.width;
      }
      const size = current.reduce(
        (max, piece) => Math.max(max, piece.size),
        current.length ? 0 : baseHeight,
      );
      lines.push({ pieces: current, width, size, height: size * LINE_FACTOR, endsParagraph });
      current = [];
      width = 0;
    };

    // Palavras: sequências sem espaço, que podem misturar estilos ("**ne**grito").
    let word: Piece[] = [];
    const flushWord = () => {
      if (!word.length) return;
      const wordWidth = word.reduce((sum, piece) => sum + piece.width, 0);
      if (current.length && width + wordWidth > maxWidth) pushLine(false);
      if (wordWidth <= maxWidth) {
        current.push(...word);
        width += wordWidth;
      } else {
        // Palavra maior que a linha (URLs, códigos): quebra por caractere.
        for (const piece of word) {
          for (const char of Array.from(piece.text)) {
            const w = textWidth(piece.font, char, piece.size);
            if (current.length && width + w > maxWidth) pushLine(false);
            current.push({ ...piece, text: char, width: w });
            width += w;
          }
        }
      }
      word = [];
    };

    for (const run of runs) {
      const style = this.runStyle(run, base);
      const text = this.sanitize(run.text.replace(/\r\n?/g, "\n").replace(/\t/g, "    "));
      for (const token of text.match(/\n| +|[^ \n]+/g) ?? []) {
        if (token === "\n") {
          flushWord();
          pushLine(true);
        } else if (token.startsWith(" ")) {
          flushWord();
          if (current.length || base.mono) {
            const w = textWidth(style.font, token, style.size);
            current.push({ ...style, text: token, width: w, space: true });
            width += w;
          }
        } else {
          word.push({
            ...style,
            text: token,
            width: textWidth(style.font, token, style.size),
            space: false,
          });
        }
      }
    }
    flushWord();
    pushLine(true);
    return lines;
  }

  prepareParagraph(
    p: Paragraph,
    maxWidth: number,
    marker: string | undefined,
    baseSize = BODY_SIZE,
  ): Prepared {
    const heading = p.heading ? Math.min(6, Math.max(1, p.heading)) : 0;
    const size = p.code
      ? CODE_SIZE
      : heading
        ? HEADING_SIZES[heading - 1]! * (baseSize / BODY_SIZE)
        : baseSize;
    const base = {
      size,
      bold: heading > 0,
      italic: !!p.quote,
      color: p.quote ? this.gray : undefined,
      mono: !!p.code,
    };
    let indent = 0;
    if (p.list) indent = LIST_INDENT * (p.list.level + 1);
    if (p.quote) indent += 14;
    if (p.code) indent += 6;
    const width = Math.max(40, maxWidth - indent - (p.code ? 6 : 0));
    const runs = p.runs.length ? p.runs : [{ text: "" }];
    return {
      lines: this.layoutRuns(runs, width, base),
      indent,
      width,
      marker: marker
        ? {
            text: marker,
            style: this.runStyle(p.runs[0] ?? { text: "" }, { ...base, mono: false }),
          }
        : undefined,
      align: p.align,
      spaceBefore: heading ? size * 0.7 : p.code ? 2 : 0,
      spaceAfter: p.spaceAfter ?? (heading ? size * 0.35 : p.list ? 3 : p.code ? 2 : 7),
      code: !!p.code,
      quote: !!p.quote,
    };
  }

  /** Desenha uma linha de texto com a base em `baseline`. */
  drawLine(line: Line, x: number, baseline: number, maxWidth: number, align: Paragraph["align"]) {
    let offset = 0;
    let extra = 0;
    const spaces = line.pieces.filter((piece) => piece.space).length;
    if (align === "center") offset = (maxWidth - line.width) / 2;
    else if (align === "right") offset = maxWidth - line.width;
    else if (align === "justify" && !line.endsParagraph && spaces)
      extra = (maxWidth - line.width) / spaces;
    offset = Math.max(0, offset);

    // Agrupa pedaços vizinhos de mesmo estilo num único texto.
    let cursor = x + offset;
    let group: Piece[] = [];
    let groupX = cursor;
    const flush = () => {
      if (!group.length) return;
      const first = group[0]!;
      const text = group.map((piece) => piece.text).join("");
      const w = group.reduce((sum, piece) => sum + piece.width + (piece.space ? extra : 0), 0);
      if (text.trim()) {
        this.page.drawText(text, {
          x: groupX,
          y: baseline,
          size: first.size,
          font: first.font,
          color: first.color,
        });
      }
      const thickness = Math.max(0.5, first.size / 18);
      if (first.underline) {
        this.page.drawLine({
          start: { x: groupX, y: baseline - first.size * 0.12 },
          end: { x: groupX + w, y: baseline - first.size * 0.12 },
          thickness,
          color: first.color,
        });
      }
      if (first.strike) {
        this.page.drawLine({
          start: { x: groupX, y: baseline + first.size * 0.3 },
          end: { x: groupX + w, y: baseline + first.size * 0.3 },
          thickness,
          color: first.color,
        });
      }
      if (first.link)
        this.addLink(first.link, groupX, baseline - first.size * 0.25, w, first.size * 1.1);
      group = [];
    };
    for (const piece of line.pieces) {
      const prev = group[0];
      const same =
        prev &&
        prev.font === piece.font &&
        prev.size === piece.size &&
        prev.color === piece.color &&
        prev.underline === piece.underline &&
        prev.strike === piece.strike &&
        prev.link === piece.link &&
        !(extra && (piece.space || group[group.length - 1]!.space));
      if (!same) {
        flush();
        groupX = cursor;
      }
      group.push(piece);
      cursor += piece.width + (piece.space ? extra : 0);
    }
    flush();
  }

  addLink(url: string, x: number, y: number, width: number, height: number) {
    if (!/^(https?:|mailto:)/i.test(url)) return;
    const { context } = this.out;
    const annot = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [x, y, x + width, y + height],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: this.lib.PDFString.of(url) },
      }),
    );
    this.page.node.addAnnot(annot);
  }

  /** Desenha linhas preparadas a partir de `top` (sem quebrar página). */
  drawPrepared(prep: Prepared, x: number, top: number) {
    let y = top - prep.spaceBefore;
    prep.lines.forEach((line, index) => {
      this.drawPreparedLine(prep, line, index, x, y);
      y -= line.height;
    });
    return top - y + prep.spaceAfter;
  }

  drawPreparedLine(prep: Prepared, line: Line, index: number, x: number, top: number) {
    const baseline = top - line.height + (line.height - line.size) / 2 + line.size * 0.22;
    if (prep.code) {
      this.page.drawRectangle({
        x: x + prep.indent - 6,
        y: top - line.height,
        width: prep.width + 12,
        height: line.height,
        color: this.lib.rgb(0.95, 0.95, 0.95),
      });
    }
    if (prep.quote) {
      this.page.drawRectangle({
        x: x + prep.indent - 12,
        y: top - line.height,
        width: 2.5,
        height: line.height,
        color: this.lib.rgb(0.8, 0.8, 0.8),
      });
    }
    if (index === 0 && prep.marker) {
      const { text, style } = prep.marker;
      const markerText = this.sanitize(text);
      const w = textWidth(style.font, markerText, style.size);
      this.page.drawText(markerText, {
        x: x + prep.indent - Math.max(w + 5, 12),
        y: baseline,
        size: style.size,
        font: style.font,
        color: style.color,
      });
    }
    this.drawLine(line, x + prep.indent, baseline, prep.width, prep.align);
  }

  paragraph(p: Paragraph, marker: string | undefined) {
    const prep = this.prepareParagraph(p, this.contentWidth, marker);
    if (p.heading) {
      // Não deixa título sozinho no fim da página.
      this.ensure(prep.spaceBefore + prep.lines[0]!.height * 3);
    }
    if (!this.empty) this.y -= prep.spaceBefore;
    prep.lines.forEach((line, index) => {
      this.ensure(line.height);
      this.drawPreparedLine(prep, line, index, this.left, this.y);
      this.y -= line.height;
      this.empty = false;
    });
    this.y -= prep.spaceAfter;
  }

  async image(block: ImageBlock) {
    let image = this.images.get(block.data);
    if (!image) {
      image =
        block.mime === "image/png"
          ? await this.out.embedPng(block.data)
          : await this.out.embedJpg(block.data);
      this.images.set(block.data, image);
    }
    const k = Math.min(1, this.contentWidth / block.width, (this.contentHeight - 1) / block.height);
    const width = block.width * k;
    const height = block.height * k;
    this.ensure(height);
    this.page.drawImage(image, {
      x: this.left + (this.contentWidth - width) / 2,
      y: this.y - height,
      width,
      height,
    });
    this.y -= height + 8;
    this.empty = false;
  }

  rule() {
    this.ensure(14);
    this.page.drawLine({
      start: { x: this.left, y: this.y - 6 },
      end: { x: this.left + this.contentWidth, y: this.y - 6 },
      thickness: 0.75,
      color: this.lib.rgb(0.75, 0.75, 0.75),
    });
    this.y -= 14;
    this.empty = false;
  }

  table(table: Table) {
    const columns = Math.max(
      table.widths?.length ?? 0,
      ...table.rows.map((row) => row.reduce((sum, cell) => sum + (cell.span ?? 1), 0)),
    );
    if (!columns) return;
    const rel = Array.from({ length: columns }, (_, i) => Math.max(0.01, table.widths?.[i] ?? 1));
    const total = rel.reduce((a, b) => a + b, 0);
    const colWidths = rel.map((w) => (w / total) * this.contentWidth);
    const fontSize = table.fontSize ?? 10;
    const border = this.lib.rgb(0.7, 0.7, 0.7);
    const headerFill = this.lib.rgb(0.94, 0.94, 0.94);

    const prepareRow = (cells: Table["rows"][number], header: boolean) => {
      let col = 0;
      const prepared = cells.map((cell) => {
        const span = Math.min(cell.span ?? 1, columns - col);
        const x = colWidths.slice(0, col).reduce((a, b) => a + b, 0);
        const width = colWidths.slice(col, col + span).reduce((a, b) => a + b, 0);
        col += span;
        const markers = numberLists(cell.blocks);
        const blocks = cell.blocks.map((p) =>
          this.prepareParagraph(
            header ? { ...p, runs: p.runs.map((run) => ({ ...run, bold: run.bold ?? true })) } : p,
            width - CELL_PAD * 2,
            markers.get(p),
            fontSize,
          ),
        );
        for (const prep of blocks) prep.spaceAfter = Math.min(prep.spaceAfter, 3);
        const lastBlock = blocks[blocks.length - 1];
        if (lastBlock) lastBlock.spaceAfter = 0;
        const height = blocks.reduce(
          (sum, b) =>
            sum + b.spaceBefore + b.spaceAfter + b.lines.reduce((h, l) => h + l.height, 0),
          0,
        );
        return { x, width, blocks, height };
      });
      const height =
        Math.max(fontSize * LINE_FACTOR, ...prepared.map((c) => c.height)) + CELL_PAD * 2;
      return { cells: prepared, height, header };
    };

    const drawRow = (row: ReturnType<typeof prepareRow>) => {
      const top = this.y;
      const height = Math.min(row.height, this.room);
      for (const cell of row.cells) {
        const x = this.left + cell.x;
        if (row.header)
          this.page.drawRectangle({
            x,
            y: top - height,
            width: cell.width,
            height,
            color: headerFill,
          });
        let y = top - CELL_PAD;
        for (const prep of cell.blocks) {
          y -= prep.spaceBefore;
          prep.lines.forEach((line, index) => {
            if (y - line.height < top - height) return; // célula maior que a página: corta
            this.drawPreparedLine(prep, line, index, x + CELL_PAD, y);
            y -= line.height;
          });
          y -= prep.spaceAfter;
        }
        this.page.drawRectangle({
          x,
          y: top - height,
          width: cell.width,
          height,
          borderColor: border,
          borderWidth: 0.5,
        });
      }
      this.y -= height;
      this.empty = false;
    };

    const rows = table.rows.map((cells, index) => prepareRow(cells, !!table.header && index === 0));
    const headerRow = table.header ? rows[0] : undefined;
    this.y -= 2;
    rows.forEach((row, index) => {
      if (row.height > this.room && !this.empty) {
        this.newPage();
        if (headerRow && index > 0) drawRow(headerRow);
      }
      drawRow(row);
    });
    this.y -= 10;
  }
}

export async function docToPdf(doc: Doc): Promise<Uint8Array> {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  if (doc.title) out.setTitle(doc.title);
  out.setProducer("EuAmoPDF");
  out.setCreator("EuAmoPDF");
  const F = lib.StandardFonts;
  const embed = (name: (typeof F)[keyof typeof F]) => out.embedFont(name);
  const fonts: FontSet = {
    sans: [
      await embed(F.Helvetica),
      await embed(F.HelveticaBold),
      await embed(F.HelveticaOblique),
      await embed(F.HelveticaBoldOblique),
    ],
    mono: [
      await embed(F.Courier),
      await embed(F.CourierBold),
      await embed(F.CourierOblique),
      await embed(F.CourierBoldOblique),
    ],
  };
  const writer = new PdfWriter(lib, out, fonts, doc.page ?? A4_PAGE);
  const markers = numberLists(doc.blocks);
  for (const [index, block] of doc.blocks.entries()) {
    switch (block.kind) {
      case "paragraph": {
        // Último item de uma lista: espaço normal antes do que vem depois.
        const next = doc.blocks[index + 1];
        const endsList = block.list && !(next?.kind === "paragraph" && next.list);
        const p = endsList && block.spaceAfter === undefined ? { ...block, spaceAfter: 7 } : block;
        writer.paragraph(p, markers.get(block));
        break;
      }
      case "table":
        writer.table(block);
        break;
      case "image":
        try {
          await writer.image(block);
        } catch (error) {
          console.warn("Imagem ignorada:", error);
        }
        break;
      case "pageBreak":
        if (!writer.empty) writer.newPage();
        break;
      case "rule":
        writer.rule();
        break;
    }
  }
  return out.save();
}
