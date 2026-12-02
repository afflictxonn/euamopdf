// Modelo de documento comum aos conversores: cada formato de entrada vira um
// `Doc` (leitores) e cada formato de saída é gerado a partir dele (escritores).

export type Run = {
  text: string;
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | undefined;
  strike?: boolean | undefined;
  /** Tamanho em pontos. */
  size?: number | undefined;
  /** Cor em hexadecimal, sem "#" (ex.: "AA0000"). */
  color?: string | undefined;
  /** Fonte monoespaçada. */
  code?: boolean | undefined;
  link?: string | undefined;
};

export type ListFormat =
  "bullet" | "decimal" | "lowerLetter" | "upperLetter" | "lowerRoman" | "upperRoman";

export type Paragraph = {
  kind: "paragraph";
  runs: Run[];
  /** Título de nível 1 a 6. */
  heading?: number | undefined;
  align?: "left" | "center" | "right" | "justify" | undefined;
  /** Item de lista: `id` separa listas diferentes (a numeração recomeça). */
  list?: { id: string; level: number; format: ListFormat; start?: number };
  quote?: boolean | undefined;
  /** Bloco de código (fonte monoespaçada, fundo cinza). */
  code?: boolean | undefined;
  /** Espaço depois do parágrafo, em pontos (padrão depende do tipo). */
  spaceAfter?: number | undefined;
};

export type TableCell = { blocks: Paragraph[]; span?: number };

export type Table = {
  kind: "table";
  rows: TableCell[][];
  /** Larguras relativas das colunas (qualquer unidade). */
  widths?: number[] | undefined;
  /** A primeira linha é cabeçalho (repetida a cada página no PDF). */
  header?: boolean | undefined;
  /** Tamanho da fonte das células, em pontos. */
  fontSize?: number | undefined;
};

export type ImageBlock = {
  kind: "image";
  /** PNG ou JPEG. */
  data: Uint8Array;
  mime: "image/png" | "image/jpeg";
  /** Tamanho de exibição desejado, em pontos. */
  width: number;
  height: number;
};

export type Block = Paragraph | Table | ImageBlock | { kind: "pageBreak" } | { kind: "rule" };

export type PageSetup = {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
};

export type Doc = { title?: string | undefined; blocks: Block[]; page?: PageSetup | undefined };

export const A4_PAGE: PageSetup = {
  width: 595.28,
  height: 841.89,
  margin: { top: 56.7, right: 56.7, bottom: 56.7, left: 56.7 },
};

export const A4_LANDSCAPE: PageSetup = { ...A4_PAGE, width: A4_PAGE.height, height: A4_PAGE.width };

export function paragraph(text: string, extra: Partial<Paragraph> = {}): Paragraph {
  return { kind: "paragraph", runs: text ? [{ text }] : [], ...extra };
}

export function paragraphText(p: Paragraph) {
  return p.runs.map((run) => run.text).join("");
}

/** Texto de exibição do marcador de lista (ex.: "3.", "c)", "•"). */
export function listMarker(format: ListFormat, n: number, level: number) {
  switch (format) {
    case "bullet":
      return ["•", "–", "·"][level % 3]!;
    case "decimal":
      return `${n}.`;
    case "lowerLetter":
      return `${toLetters(n)})`;
    case "upperLetter":
      return `${toLetters(n).toUpperCase()})`;
    case "lowerRoman":
      return `${toRoman(n).toLowerCase()}.`;
    case "upperRoman":
      return `${toRoman(n)}.`;
  }
}

function toLetters(n: number) {
  let out = "";
  for (let k = Math.max(1, n); k > 0; k = Math.floor((k - 1) / 26)) {
    out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  }
  return out;
}

function toRoman(n: number) {
  const table: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let out = "";
  let rest = Math.max(1, n);
  for (const [value, symbol] of table) {
    while (rest >= value) {
      out += symbol;
      rest -= value;
    }
  }
  return out;
}

/**
 * Percorre os blocos numerando os itens de lista: devolve, para cada
 * parágrafo de lista, o marcador já formatado. A numeração de um nível
 * recomeça quando um nível acima avança ou quando a lista muda.
 */
export function numberLists(blocks: Block[]) {
  const markers = new Map<Paragraph, string>();
  const counters = new Map<string, number[]>();
  for (const block of blocks) {
    if (block.kind !== "paragraph" || !block.list) continue;
    const { id, level, format, start = 1 } = block.list;
    const levels = counters.get(id) ?? [];
    levels.length = level + 1;
    levels[level] = levels[level] === undefined ? start : levels[level]! + 1;
    counters.set(id, levels);
    markers.set(block, listMarker(format, levels[level]!, level));
  }
  return markers;
}

/** Texto puro do documento (um parágrafo por linha; tabelas com tabulações). */
export function docToText(doc: Doc) {
  const markers = numberLists(doc.blocks);
  const lines: string[] = [];
  for (const block of doc.blocks) {
    if (block.kind === "paragraph") {
      const indent = block.list ? "  ".repeat(block.list.level) : "";
      const marker = markers.get(block);
      lines.push(`${indent}${marker ? `${marker} ` : ""}${paragraphText(block)}`);
    } else if (block.kind === "table") {
      for (const row of block.rows) {
        lines.push(
          row
            .map((cell) => cell.blocks.map(paragraphText).join(" ").replace(/\s+/g, " ").trim())
            .join("\t"),
        );
      }
      lines.push("");
    } else if (block.kind === "pageBreak") {
      lines.push("", "");
    } else if (block.kind === "rule") {
      lines.push("----------");
    }
  }
  return `${lines
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()}\n`;
}

/** Junta runs vizinhos com o mesmo estilo (deixa os arquivos gerados menores). */
export function mergeRuns(runs: Run[]) {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (
      last &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      last.underline === run.underline &&
      last.strike === run.strike &&
      last.size === run.size &&
      last.color === run.color &&
      last.code === run.code &&
      last.link === run.link
    ) {
      last.text += run.text;
    } else {
      out.push({ ...run });
    }
  }
  return out;
}

export const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
