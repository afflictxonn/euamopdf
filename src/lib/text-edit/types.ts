// Tipos da edição de texto, compartilhados entre a tela, o worker do MuPDF e a
// gravação do PDF. Coordenadas "de tela": pontos (1/72 pol.), origem no canto
// superior esquerdo da página já girada pelo /Rotate do PDF — o mesmo espaço
// em que a página é renderizada.

export type Rect = [number, number, number, number];
/** Matriz PDF [a b c d e f]: espaço do PDF → espaço de tela. */
export type Matrix = [number, number, number, number, number, number];

export type FontFamily = "sans" | "serif" | "mono";
export type TextAlign = "left" | "center" | "right" | "justify";

export type TextStyle = {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Tamanho em pontos. */
  size: number;
  /** Cor em "#rrggbb". */
  color: string;
};

export type TextRun = TextStyle & { text: string };
/** Um parágrafo é uma sequência de trechos; o bloco quebra linha entre parágrafos. */
export type Paragraph = TextRun[];

/** Parágrafo de texto encontrado na página (uma "caixa" editável). */
export type TextBlock = {
  id: string;
  /** Caixa que envolve o texto original. */
  bbox: Rect;
  /** Linha de base da primeira linha (y). */
  baseline: number;
  /** Áreas das linhas originais: é o que se apaga ao gravar a edição. */
  lineRects: Rect[];
  paragraphs: Paragraph[];
  align: TextAlign;
  /** Altura da linha, em múltiplos do tamanho da fonte. */
  lineHeight: number;
  /** Nome da fonte original (só para mostrar). */
  fontName: string;
};

export type PageText = {
  blocks: TextBlock[];
  /** Transformação do espaço do PDF para o de tela. */
  ctm: Matrix;
};

/** Bloco a gravar: o texto antigo (redact) sai e o novo é escrito no lugar. */
export type BlockEdit = {
  /** Canto superior esquerdo e largura da caixa, em coordenadas de tela. */
  x: number;
  top: number;
  width: number;
  paragraphs: Paragraph[];
  align: TextAlign;
  lineHeight: number;
  redact: Rect[];
};

export const DEFAULT_STYLE: TextStyle = {
  family: "sans",
  bold: false,
  italic: false,
  underline: false,
  size: 12,
  color: "#000000",
};
