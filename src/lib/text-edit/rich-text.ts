// Texto rico das caixas editáveis (contentEditable): HTML a partir dos
// parágrafos, leitura de volta para parágrafos e formatação da seleção.
// Dentro da página, 1 px de CSS = 1 ponto do PDF (a escala do zoom é um
// transform no contêiner), então tamanhos lidos em px já estão em pontos.
import { CSS_FONTS } from "./layout";
import type { FontFamily, Paragraph, Rect, TextAlign, TextRun, TextStyle } from "./types";

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function styleCss(style: TextStyle) {
  return [
    `font-family:${CSS_FONTS[style.family].replace(/"/g, "'")}`,
    `font-size:${style.size}px`,
    `color:${style.color}`,
    style.bold ? "font-weight:700" : "font-weight:400",
    style.italic ? "font-style:italic" : "font-style:normal",
    style.underline ? "text-decoration:underline" : "",
  ]
    .filter(Boolean)
    .join(";");
}

export function paragraphsToHtml(paragraphs: Paragraph[], fallback: TextStyle) {
  return paragraphs
    .map((paragraph) => {
      const runs = paragraph.filter((run) => run.text);
      if (!runs.length)
        return `<div><span style="${styleCss(paragraph[0] ?? fallback)}"><br></span></div>`;
      const html = runs
        .map((run) => `<span style="${styleCss(run)}">${escapeHtml(run.text)}</span>`)
        .join("");
      return `<div>${html}</div>`;
    })
    .join("");
}

export function familyFromCss(fontFamily: string): FontFamily {
  const first = (fontFamily.split(",")[0] ?? "").replace(/['"]/g, "").trim().toLowerCase();
  if (/courier|mono|consolas/.test(first)) return "mono";
  if (/times|georgia|serif/.test(first) && !/sans/.test(first)) return "serif";
  return "sans";
}

function hexFromCss(color: string) {
  const m = color.match(/\d+(\.\d+)?/g);
  if (!m) return "#000000";
  return `#${m
    .slice(0, 3)
    .map((v) => Math.round(Number(v)).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Estilo efetivo de um elemento dentro da caixa editável. */
export function styleOf(el: Element, root: Element): TextStyle {
  const cs = getComputedStyle(el);
  let underline = false;
  for (
    let node: Element | null = el;
    node && node !== root.parentElement;
    node = node.parentElement
  ) {
    if (getComputedStyle(node).textDecorationLine.includes("underline")) {
      underline = true;
      break;
    }
    if (node === root) break;
  }
  return {
    family: familyFromCss(cs.fontFamily),
    size: Math.round(parseFloat(cs.fontSize) * 10) / 10,
    color: hexFromCss(cs.color),
    bold: Number(cs.fontWeight) >= 600 || cs.fontWeight === "bold",
    italic: cs.fontStyle === "italic" || cs.fontStyle.startsWith("oblique"),
    underline,
  };
}

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6"]);

/** Lê a caixa editável de volta como parágrafos de trechos. */
export function domToParagraphs(root: HTMLElement): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let current: Paragraph = [];
  const breakLine = () => {
    paragraphs.push(current);
    current = [];
  };
  const add = (run: TextRun) => {
    const last = current[current.length - 1];
    if (
      last &&
      last.family === run.family &&
      last.size === run.size &&
      last.color === run.color &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      last.underline === run.underline
    )
      last.text += run.text;
    else current.push(run);
  };
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.textContent ?? "").replace(/\u00a0/g, " ").replace(/[\r\n]+/g, " ");
        if (text) add({ ...styleOf(child.parentElement ?? root, root), text });
      } else if (child.nodeName === "BR") {
        // <br> no fim de um bloco é só o "marcador" de linha vazia.
        if (child.nextSibling || !BLOCK_TAGS.has(node.nodeName) || !current.length) breakLine();
      } else if (BLOCK_TAGS.has(child.nodeName)) {
        if (current.length) breakLine();
        const before = paragraphs.length;
        walk(child);
        if (current.length || paragraphs.length === before) breakLine();
      } else walk(child);
    }
  };
  walk(root);
  if (current.length) breakLine();
  // Tira linhas vazias do fim.
  while (paragraphs.length && !paragraphs[paragraphs.length - 1]!.some((r) => r.text.trim()))
    paragraphs.pop();
  return paragraphs;
}

/** Estilo do primeiro trecho (ou o padrão), para medidas da caixa. */
export const firstStyle = (paragraphs: Paragraph[], fallback: TextStyle): TextStyle =>
  paragraphs.find((p) => p.length)?.[0] ?? fallback;

// --- Formatação da seleção ----------------------------------------------------

export type Command =
  | { kind: "bold" | "italic" | "underline" }
  | { kind: "color"; value: string }
  | { kind: "family"; value: FontFamily }
  | { kind: "size"; value: number };

/**
 * Aplica um comando à seleção dentro de `root`; sem seleção (só o cursor),
 * vale para a caixa inteira.
 */
export function applyCommand(root: HTMLElement, command: Command, saved?: Range | null) {
  const selection = window.getSelection();
  if (!selection) return;
  root.focus({ preventScroll: true });
  if (saved && root.contains(saved.commonAncestorContainer)) {
    selection.removeAllRanges();
    selection.addRange(saved);
  }
  let whole = false;
  if (!selection.rangeCount || selection.isCollapsed || !root.contains(selection.anchorNode)) {
    const range = document.createRange();
    range.selectNodeContents(root);
    selection.removeAllRanges();
    selection.addRange(range);
    whole = true;
  }
  document.execCommand("styleWithCSS", false, "true");
  switch (command.kind) {
    case "bold":
    case "italic":
    case "underline":
      document.execCommand(command.kind);
      break;
    case "color":
      document.execCommand("foreColor", false, command.value);
      break;
    case "family":
      document.execCommand("fontName", false, CSS_FONTS[command.value]);
      break;
    case "size": {
      // execCommand só conhece tamanhos 1–7: marca com 7 e troca pelo valor real.
      document.execCommand("fontSize", false, "7");
      for (const el of Array.from(
        root.querySelectorAll<HTMLElement>("[style*='font-size'], font[size]"),
      )) {
        if (
          el.style.fontSize === "xxx-large" ||
          el.style.fontSize === "-webkit-xxx-large" ||
          el.getAttribute("size") === "7"
        ) {
          el.removeAttribute("size");
          el.style.fontSize = `${command.value}px`;
        }
      }
      break;
    }
  }
  if (whole) selection.collapseToEnd();
}

/** Estado da formatação no cursor, para a barra de ferramentas. */
export function selectionStyle(root: HTMLElement): TextStyle | null {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!node || !root.contains(node)) return null;
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
  return el ? styleOf(el, root) : null;
}

// --- Cor de fundo -------------------------------------------------------------

/**
 * Cor do fundo em volta de uma área (amostra a imagem da página fora da caixa):
 * cobre o texto antigo na tela enquanto ele é editado.
 */
export function sampleBackground(data: ImageData, pxPerPt: number, [x0, y0, x1, y1]: Rect): string {
  const counts = new Map<string, number>();
  const pick = (xPt: number, yPt: number) => {
    const x = Math.round(xPt * pxPerPt);
    const y = Math.round(yPt * pxPerPt);
    if (x < 0 || y < 0 || x >= data.width || y >= data.height) return;
    const i = (y * data.width + x) * 4;
    // Arredonda para juntar tons quase iguais (ruído do JPEG).
    const key = [0, 1, 2].map((k) => Math.round(data.data[i + k]! / 8) * 8).join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  const pad = 1.5;
  const steps = 12;
  for (let s = 0; s <= steps; s += 1) {
    const x = x0 + ((x1 - x0) * s) / steps;
    const y = y0 + ((y1 - y0) * s) / steps;
    pick(x, y0 - pad);
    pick(x, y1 + pad);
    pick(x0 - pad, y);
    pick(x1 + pad, y);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!best) return "#ffffff";
  const [r, g, b] = best.split(",").map((v) => Math.min(255, Number(v)));
  return `rgb(${r}, ${g}, ${b})`;
}

export type { TextAlign };
