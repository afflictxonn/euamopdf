// Marcações da aba "Marcar". Viram anotações de verdade do PDF (realce,
// desenho, formas, caixas de texto e comentários), visíveis em qualquer leitor.
// Coordenadas de tela, em pontos: origem no canto superior esquerdo da página
// já girada pelo /Rotate (o mesmo espaço do MuPDF e da renderização).

export type Point = [number, number];
export type Rect = [number, number, number, number];
/** Quadrilátero do MuPDF: sup. esq., sup. dir., inf. esq., inf. dir. */
export type Quad = [number, number, number, number, number, number, number, number];

export type TextMarkKind = "highlight" | "underline" | "strike";

export type Markup = { id: string; color: string } & (
  | { kind: TextMarkKind; quads: Quad[] }
  | { kind: "ink"; paths: Point[][]; width: number; opacity: number }
  | { kind: "rect" | "ellipse"; rect: Rect; width: number; fill: string | null }
  | { kind: "line" | "arrow"; a: Point; b: Point; width: number }
  | { kind: "textbox"; rect: Rect; text: string; size: number }
  | { kind: "note"; at: Point; text: string }
);

export type MarkupKind = Markup["kind"];

/** Tamanho do ícone de comentário, em pontos. */
export const NOTE_SIZE = 20;

/** Caixa que envolve a marcação (para selecionar e mover). */
export function markupBounds(m: Markup): Rect {
  switch (m.kind) {
    case "highlight":
    case "underline":
    case "strike": {
      const xs = m.quads.flatMap((q) => [q[0], q[2], q[4], q[6]]);
      const ys = m.quads.flatMap((q) => [q[1], q[3], q[5], q[7]]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    case "ink": {
      const pts = m.paths.flat();
      const pad = m.width / 2;
      return [
        Math.min(...pts.map((p) => p[0])) - pad,
        Math.min(...pts.map((p) => p[1])) - pad,
        Math.max(...pts.map((p) => p[0])) + pad,
        Math.max(...pts.map((p) => p[1])) + pad,
      ];
    }
    case "rect":
    case "ellipse":
    case "textbox":
      return m.rect;
    case "line":
    case "arrow": {
      const pad = m.width / 2 + 4;
      return [
        Math.min(m.a[0], m.b[0]) - pad,
        Math.min(m.a[1], m.b[1]) - pad,
        Math.max(m.a[0], m.b[0]) + pad,
        Math.max(m.a[1], m.b[1]) + pad,
      ];
    }
    case "note":
      return [m.at[0], m.at[1], m.at[0] + NOTE_SIZE, m.at[1] + NOTE_SIZE];
  }
}

/** A marcação deslocada de (dx, dy). */
export function moveMarkup(m: Markup, dx: number, dy: number): Markup {
  const p = (pt: Point): Point => [pt[0] + dx, pt[1] + dy];
  const r = (rc: Rect): Rect => [rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy];
  switch (m.kind) {
    case "highlight":
    case "underline":
    case "strike":
      return {
        ...m,
        quads: m.quads.map((q) => q.map((v, i) => v + (i % 2 ? dy : dx)) as Quad),
      };
    case "ink":
      return { ...m, paths: m.paths.map((path) => path.map(p)) };
    case "rect":
    case "ellipse":
    case "textbox":
      return { ...m, rect: r(m.rect) };
    case "line":
    case "arrow":
      return { ...m, a: p(m.a), b: p(m.b) };
    case "note":
      return { ...m, at: p(m.at) };
  }
}

/** Marcações do app lidas de uma página do PDF (para editar de novo). */
export type PageMarkups = {
  markups: Markup[];
  /** A página tem texto selecionável (senão, só com OCR). */
  hasText: boolean;
  /** A página sem as marcações do app (só quando há marcações). */
  stripped?: Uint8Array;
};
