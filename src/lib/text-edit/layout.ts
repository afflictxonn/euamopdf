// Quebra de linhas do texto editado, igual na tela e no PDF gravado.
// O texto novo usa as fontes padrão do PDF (Helvetica, Times, Courier), que
// têm as mesmas larguras de Arial, Times New Roman e Courier New — as fontes
// usadas na tela. Assim o que se vê ao editar é o que sai no arquivo.
import type { FontFamily, Paragraph, TextAlign, TextStyle } from "./types";

export const CSS_FONTS: Record<FontFamily, string> = {
  sans: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", serif',
  mono: '"Courier New", Courier, "Liberation Mono", "Nimbus Mono PS", monospace',
};

export const FAMILY_LABELS: Record<FontFamily, string> = {
  sans: "Sem serifa (Helvetica)",
  serif: "Com serifa (Times)",
  mono: "Monoespaçada (Courier)",
};

/** Ascendente e descendente (em ems) das fontes de tela, como o navegador as usa. */
const METRICS: Record<FontFamily, { ascent: number; descent: number }> = {
  sans: { ascent: 0.905, descent: 0.212 },
  serif: { ascent: 0.891, descent: 0.216 },
  mono: { ascent: 0.833, descent: 0.3 },
};

/** Distância do topo da linha (CSS) até a linha de base. */
export function baselineOffset(style: Pick<TextStyle, "family" | "size">, lineHeight: number) {
  const m = METRICS[style.family];
  return ((lineHeight - (m.ascent + m.descent)) / 2 + m.ascent) * style.size;
}

/** Mede um trecho de texto num estilo, em pontos. */
export type Measure = (text: string, style: TextStyle) => number;

export type Piece = { text: string; style: TextStyle; x: number; width: number };
export type LaidLine = { pieces: Piece[]; width: number; size: number; family: FontFamily };

type Token = { text: string; style: TextStyle; space: boolean };

function tokenize(paragraph: Paragraph): Token[] {
  const tokens: Token[] = [];
  for (const run of paragraph) {
    const { text, ...style } = run;
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      tokens.push({ text: part.replace(/[\t\r\n]/g, " "), style, space: /^\s+$/.test(part) });
    }
  }
  return tokens;
}

/** Quebra os parágrafos em linhas de até `width` pontos. */
export function layoutParagraphs(
  paragraphs: Paragraph[],
  width: number,
  measure: Measure,
  fallback: TextStyle,
) {
  const lines: (LaidLine & { last: boolean })[] = [];
  for (const paragraph of paragraphs) {
    const tokens = tokenize(paragraph);
    const first = paragraph[0] ?? fallback;
    let line: Token[] = [];
    let lineWidth = 0;
    const flush = (last: boolean) => {
      while (line.length && line[line.length - 1]!.space) line.pop();
      let x = 0;
      const pieces: Piece[] = [];
      for (const token of line) {
        const w = measure(token.text, token.style);
        pieces.push({ text: token.text, style: token.style, x, width: w });
        x += w;
      }
      const sizes = line.map((t) => t.style.size);
      lines.push({
        pieces,
        width: x,
        size: sizes.length ? Math.max(...sizes) : first.size,
        family: line[0]?.style.family ?? first.family,
        last,
      });
      line = [];
      lineWidth = 0;
    };
    for (const token of tokens) {
      if (token.space && !line.length) continue;
      let w = measure(token.text, token.style);
      if (!token.space && lineWidth + w > width + 0.01 && line.length) flush(false);
      if (token.space && !line.length) continue;
      // Palavra maior que a linha inteira: quebra no meio.
      if (!token.space && w > width) {
        let rest = token.text;
        while (rest && measure(rest, token.style) > width) {
          let n = rest.length - 1;
          while (n > 1 && measure(rest.slice(0, n), token.style) > width) n -= 1;
          line.push({ ...token, text: rest.slice(0, n) });
          flush(false);
          rest = rest.slice(n);
        }
        if (!rest) continue;
        token.text = rest;
        w = measure(rest, token.style);
      }
      line.push(token);
      lineWidth += w;
    }
    flush(true);
  }
  return lines;
}

/** Posição x (relativa à caixa) e espaço extra por espaço, para o alinhamento. */
export function alignLine(line: LaidLine & { last: boolean }, width: number, align: TextAlign) {
  const free = Math.max(0, width - line.width);
  if (align === "center") return { offset: free / 2, extraSpace: 0 };
  if (align === "right") return { offset: free, extraSpace: 0 };
  if (align === "justify" && !line.last) {
    const spaces = line.pieces.filter((p) => !p.text.trim()).length;
    return { offset: 0, extraSpace: spaces ? free / spaces : 0 };
  }
  return { offset: 0, extraSpace: 0 };
}
