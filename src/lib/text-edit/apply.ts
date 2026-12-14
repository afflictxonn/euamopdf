// Grava as edições de texto de uma página: o MuPDF apaga o texto antigo, o
// pdf-lib escreve o novo no lugar e a página vira uma nova origem (um PDF de
// uma página), que a exportação copia como qualquer outra.
import type { PDFFont } from "pdf-lib";
import { addSource, renderPdfPage, type PdfPage } from "@/lib/pdf";
import { makeSanitizer, textWidth } from "@/lib/convert/write-pdf";
import { redactPage } from "./client";
import { alignLine, baselineOffset, layoutParagraphs } from "./layout";
import { DEFAULT_STYLE, type BlockEdit, type Matrix, type TextStyle } from "./types";

function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number) => ({
  x: a * x + c * y + e,
  y: b * x + d * y + f,
});

function rgb(lib: typeof import("pdf-lib"), hex: string) {
  const n = parseInt(hex.slice(1), 16) || 0;
  return lib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Aplica as edições à página e devolve a página atualizada (nova origem e
 * nova imagem). `source` é a origem a editar (para páginas de imagem, o PDF
 * criado a partir dela).
 */
export async function applyPageEdits(
  page: PdfPage,
  source: { docId: string; index: number },
  ctm: Matrix,
  edits: BlockEdit[],
): Promise<PdfPage> {
  const lib = await import("pdf-lib");
  const redacted = await redactPage(
    source.docId,
    source.index,
    edits.flatMap((edit) => edit.redact),
  );
  const doc = await lib.PDFDocument.load(redacted, { updateMetadata: false });
  const target = doc.getPage(0);
  const toPdf = invert(ctm);
  const angle = (Math.atan2(toPdf[1], toPdf[0]) * 180) / Math.PI;

  const F = lib.StandardFonts;
  const names = {
    sans: [F.Helvetica, F.HelveticaBold, F.HelveticaOblique, F.HelveticaBoldOblique],
    serif: [F.TimesRoman, F.TimesRomanBold, F.TimesRomanItalic, F.TimesRomanBoldItalic],
    mono: [F.Courier, F.CourierBold, F.CourierOblique, F.CourierBoldOblique],
  } as const;
  const fonts = new Map<string, { font: PDFFont; clean: (text: string) => string }>();
  const fontFor = async (style: TextStyle) => {
    const name = names[style.family][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)]!;
    let entry = fonts.get(name);
    if (!entry) {
      const font = await doc.embedFont(name);
      entry = { font, clean: makeSanitizer(font) };
      fonts.set(name, entry);
    }
    return entry;
  };
  // Embute antes as fontes usadas, para medir de forma síncrona.
  for (const edit of edits)
    for (const p of edit.paragraphs) for (const run of p) await fontFor(run);
  await fontFor(DEFAULT_STYLE);
  const measure = (text: string, style: TextStyle) => {
    const name = names[style.family][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)]!;
    const { font, clean } = fonts.get(name)!;
    return textWidth(font, clean(text), style.size);
  };

  for (const edit of edits) {
    const lines = layoutParagraphs(edit.paragraphs, edit.width, measure, DEFAULT_STYLE);
    let top = edit.top;
    for (const line of lines) {
      const baseline = top + baselineOffset(line, edit.lineHeight);
      const { offset, extraSpace } = alignLine(line, edit.width, edit.align);
      let shift = 0;
      for (const piece of line.pieces) {
        const isSpace = !piece.text.trim();
        const x = edit.x + offset + piece.x + shift;
        if (isSpace) shift += extraSpace;
        const width = piece.width + (isSpace ? extraSpace : 0);
        const { font, clean } = (await fontFor(piece.style))!;
        const color = rgb(lib, piece.style.color);
        const at = apply(toPdf, x, baseline);
        if (!isSpace) {
          target.drawText(clean(piece.text), {
            x: at.x,
            y: at.y,
            size: piece.style.size,
            font,
            color,
            rotate: lib.degrees(angle),
          });
        }
        if (piece.style.underline) {
          const y = baseline + piece.style.size * 0.12;
          target.drawLine({
            start: apply(toPdf, x, y),
            end: apply(toPdf, x + width, y),
            thickness: Math.max(0.5, piece.style.size * 0.06),
            color,
          });
        }
      }
      top += line.size * edit.lineHeight;
    }
  }

  const bytes = await doc.save();
  const docId = addSource(bytes);
  const rendered = await renderPdfPage(bytes, 0);
  return { ...page, ...rendered, source: { docId, index: 0 } };
}
