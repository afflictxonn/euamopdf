// TXT, Markdown e HTML: leitura para o modelo de documento e escrita a partir dele.
import {
  mergeRuns,
  numberLists,
  paragraph,
  paragraphText,
  type Block,
  type Doc,
  type ListFormat,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
} from "./model";
import { escapeHtml, toPngOrJpeg } from "./util";

// ---------------------------------------------------------------- TXT

export function textToDoc(text: string, title?: string): Doc {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  // Cada linha do arquivo vira uma linha do documento (mantém o texto como está).
  return { title, blocks: lines.map((line) => paragraph(line, { spaceAfter: 0 })) };
}

// ---------------------------------------------------------------- Markdown

type Style = Omit<Run, "text">;

const INLINE: { re: RegExp; make: (m: RegExpExecArray, style: Style) => Run[] }[] = [
  { re: /\\([\\`*_{}[\]()#+\-.!~|>])/, make: (m, s) => [{ ...s, text: m[1]! }] },
  { re: /`([^`]+)`/, make: (m, s) => [{ ...s, text: m[1]!, code: true }] },
  {
    re: /!\[([^\]]*)\]\([^)]*\)/,
    make: (m, s) => (m[1] ? [{ ...s, text: m[1], italic: true }] : []),
  },
  {
    re: /\[([^\]]+)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/,
    make: (m, s) => inlineMarkdown(m[1]!, { ...s, link: m[2]! }),
  },
  {
    re: /<((?:https?:\/\/|mailto:)[^>\s]+)>/,
    make: (m, s) => [{ ...s, text: m[1]!.replace(/^mailto:/, ""), link: m[1]! }],
  },
  {
    re: /(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1/,
    make: (m, s) => inlineMarkdown(m[2]!, { ...s, bold: true }),
  },
  {
    re: /~~(?=\S)([\s\S]+?)(?<=\S)~~/,
    make: (m, s) => inlineMarkdown(m[1]!, { ...s, strike: true }),
  },
  {
    re: /\*(?=\S)([\s\S]+?)(?<=\S)\*/,
    make: (m, s) => inlineMarkdown(m[1]!, { ...s, italic: true }),
  },
  {
    re: /(?<![\p{L}\p{N}])_(?=\S)([\s\S]+?)(?<=\S)_(?![\p{L}\p{N}])/u,
    make: (m, s) => inlineMarkdown(m[1]!, { ...s, italic: true }),
  },
  {
    re: /(?<![(<"])\b(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/,
    make: (m, s) => [{ ...s, text: m[1]!, link: m[1]! }],
  },
];

/** Formatação dentro da linha: **negrito**, *itálico*, `código`, [links](url)… */
export function inlineMarkdown(text: string, style: Style = {}): Run[] {
  const runs: Run[] = [];
  let rest = text;
  while (rest) {
    let best:
      { index: number; match: RegExpExecArray; make: (typeof INLINE)[number]["make"] } | undefined;
    for (const { re, make } of INLINE) {
      if (style.link && re.source.includes("http")) continue; // link dentro de link
      const match = re.exec(rest);
      if (match && (!best || match.index < best.index)) best = { index: match.index, match, make };
    }
    if (!best) {
      runs.push({ ...style, text: rest });
      break;
    }
    if (best.index) runs.push({ ...style, text: rest.slice(0, best.index) });
    runs.push(...best.make(best.match, style));
    rest = rest.slice(best.index + best.match[0].length);
  }
  return mergeRuns(runs);
}

function splitTableRow(line: string) {
  const trimmed = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

export function markdownToDoc(text: string, title?: string): Doc {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let buffer: string[] = [];
  let quote = false;
  let listId = 0;
  let inList = false;
  let indents: number[] = [];

  const flush = () => {
    if (!buffer.length) return;
    // Linha terminada em dois espaços ou "\" quebra a linha.
    const joined = buffer
      .map((line, i) =>
        i < buffer.length - 1
          ? /( {2,}|\\)$/.test(line)
            ? `${line.replace(/( +|\\)$/, "")}\n`
            : `${line} `
          : line,
      )
      .join("");
    blocks.push({
      kind: "paragraph",
      runs: inlineMarkdown(joined.trim()),
      ...(quote ? { quote: true } : {}),
    });
    buffer = [];
    quote = false;
  };
  const endList = () => {
    inList = false;
    indents = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      endList();
      const code: string[] = [];
      for (i += 1; i < lines.length && !lines[i]!.trim().startsWith(fence[1]!); i += 1)
        code.push(lines[i]!);
      blocks.push({ kind: "paragraph", code: true, runs: [{ text: code.join("\n") }] });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      endList();
      blocks.push({
        kind: "paragraph",
        heading: heading[1]!.length,
        runs: inlineMarkdown(heading[2]!),
      });
      continue;
    }
    // Título sublinhado (=== ou ---) logo abaixo de um parágrafo.
    if (buffer.length && /^\s{0,3}(=+|-+)\s*$/.test(line)) {
      const level = line.trim().startsWith("=") ? 1 : 2;
      const text = buffer.join(" ");
      buffer = [];
      blocks.push({ kind: "paragraph", heading: level, runs: inlineMarkdown(text) });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      endList();
      blocks.push({ kind: "rule" });
      continue;
    }
    if (
      /^\s*\|/.test(line) &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1]!)
    ) {
      flush();
      endList();
      const rows: TableCell[][] = [];
      const head = splitTableRow(line);
      rows.push(
        head.map((cell) => ({ blocks: [{ kind: "paragraph", runs: inlineMarkdown(cell) }] })),
      );
      for (i += 2; i < lines.length && /\|/.test(lines[i]!) && lines[i]!.trim(); i += 1) {
        rows.push(
          splitTableRow(lines[i]!).map((cell) => ({
            blocks: [{ kind: "paragraph", runs: inlineMarkdown(cell) }],
          })),
        );
      }
      i -= 1;
      blocks.push({ kind: "table", rows, header: true });
      continue;
    }
    const item = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const indent = item[1]!.replace(/\t/g, "    ").length;
      if (!inList) {
        listId += 1;
        inList = true;
      }
      while (indents.length && indents[indents.length - 1]! > indent) indents.pop();
      if (!indents.length || indents[indents.length - 1]! < indent) indents.push(indent);
      const level = indents.length - 1;
      const format: ListFormat = item[3] ? "decimal" : "bullet";
      let content = item[4]!;
      // Lista de tarefas: [ ] e [x].
      content = content.replace(/^\[ \]\s+/, "[  ] ").replace(/^\[[xX]\]\s+/, "[x] ");
      blocks.push({
        kind: "paragraph",
        list: {
          id: `md-${listId}-${level}-${format}`,
          level,
          format,
          start: item[3] ? Number(item[3]) : 1,
        },
        runs: inlineMarkdown(content),
      });
      continue;
    }
    const quoted = /^\s{0,3}>\s?(.*)$/.exec(line);
    if (quoted) {
      if (!quote) flush();
      endList();
      quote = true;
      buffer.push(quoted[1]!);
      continue;
    }
    // Continuação de item de lista (linha indentada logo depois do item).
    const last = blocks[blocks.length - 1];
    if (
      inList &&
      !buffer.length &&
      /^\s+\S/.test(line) &&
      last?.kind === "paragraph" &&
      last.list
    ) {
      last.runs = mergeRuns([...last.runs, { text: " " }, ...inlineMarkdown(line.trim())]);
      continue;
    }
    if (quote) flush();
    endList();
    buffer.push(line.trim());
  }
  flush();
  return { title, blocks };
}

// ---------------------------------------------------------------- HTML

const SKIP = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "head",
  "svg",
  "iframe",
  "object",
  "canvas",
  "select",
  "button",
  "input",
  "textarea",
  "video",
  "audio",
  "map",
]);
const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "nav",
  "aside",
  "figure",
  "figcaption",
  "address",
  "form",
  "fieldset",
  "details",
  "summary",
  "dl",
  "dt",
  "dd",
  "center",
  "body",
  "html",
]);

function cssColor(value: string | undefined) {
  if (!value) return undefined;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const h = hex[1]!;
    return (h.length === 3 ? h.replace(/./g, "$&$&") : h).toUpperCase();
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(value.trim());
  if (rgb)
    return [rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  return undefined;
}

function inlineStyle(el: HTMLElement, style: Style): Style {
  const next = { ...style };
  const tag = el.localName;
  if (tag === "b" || tag === "strong" || /^h[1-6]$/.test(tag) || tag === "th") next.bold = true;
  if (tag === "i" || tag === "em" || tag === "cite" || tag === "var" || tag === "dfn")
    next.italic = true;
  if (tag === "u" || tag === "ins") next.underline = true;
  if (tag === "s" || tag === "strike" || tag === "del") next.strike = true;
  if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt" || tag === "pre")
    next.code = true;
  if (tag === "a") {
    const href = el.getAttribute("href");
    if (href && /^(https?:|mailto:)/i.test(href)) next.link = href;
  }
  const css = el.style;
  if (css) {
    if (css.fontWeight === "bold" || Number(css.fontWeight) >= 600) next.bold = true;
    if (css.fontWeight === "normal" || (Number(css.fontWeight) > 0 && Number(css.fontWeight) < 600))
      next.bold = false;
    if (css.fontStyle === "italic" || css.fontStyle === "oblique") next.italic = true;
    if (css.textDecoration.includes("underline")) next.underline = true;
    if (css.textDecoration.includes("line-through")) next.strike = true;
    const color = cssColor(css.color);
    if (color) next.color = color;
    const size = /^([\d.]+)(px|pt)$/.exec(css.fontSize);
    if (size) next.size = Number(size[1]) * (size[2] === "px" ? 0.75 : 1);
  }
  return next;
}

function blockAlign(el: HTMLElement): Paragraph["align"] {
  const value = (el.style?.textAlign || el.getAttribute("align") || "").toLowerCase();
  if (value === "center" || el.localName === "center") return "center";
  if (value === "right" || value === "end") return "right";
  if (value === "justify") return "justify";
  return undefined;
}

class HtmlReader {
  blocks: Block[] = [];
  private runs: Run[] = [];
  private para: Omit<Paragraph, "kind" | "runs"> = {};
  /** Compartilhados com os leitores das células de tabela. */
  private images: Promise<void>[] = [];
  private lists = { count: 0 };

  flush() {
    const runs = mergeRuns(this.runs);
    // Tira espaços nas pontas do parágrafo (em <pre>, a indentação é conteúdo).
    if (runs.length && !this.para.code) {
      runs[0]!.text = runs[0]!.text.replace(/^[ \t]+/, "");
      runs[runs.length - 1]!.text = runs[runs.length - 1]!.text.replace(/[ \t\n]+$/, "");
    }
    const filtered = runs.filter((run) => run.text);
    if (filtered.length) this.blocks.push({ kind: "paragraph", ...this.para, runs: filtered });
    this.runs = [];
  }

  block(el: HTMLElement, props: Omit<Paragraph, "kind" | "runs">, style: Style, pre: boolean) {
    this.flush();
    const saved = this.para;
    this.para = { ...saved, ...props };
    const align = blockAlign(el);
    if (align) this.para.align = align;
    this.children(el, style, pre);
    this.flush();
    this.para = saved;
  }

  children(el: Node, style: Style, pre: boolean) {
    for (const node of Array.from(el.childNodes)) this.node(node, style, pre);
  }

  node(node: Node, style: Style, pre: boolean) {
    if (node.nodeType === Node.TEXT_NODE) {
      let text = node.textContent ?? "";
      if (!pre) {
        text = text.replace(/[ \t\r\n\f]+/g, " ");
        const prev = this.runs[this.runs.length - 1]?.text ?? "";
        if (text.startsWith(" ") && (!prev || /[ \n]$/.test(prev))) text = text.slice(1);
      }
      if (text) this.runs.push({ ...style, text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.localName;
    if (SKIP.has(tag) || el.hidden || el.style?.display === "none") return;
    const next = inlineStyle(el, style);

    const heading = /^h([1-6])$/.exec(tag);
    if (heading)
      return this.block(el, { heading: Number(heading[1]) }, { ...next, bold: style.bold }, pre);
    switch (tag) {
      case "br":
        this.runs.push({ ...style, text: "\n" });
        return;
      case "hr":
        this.flush();
        this.blocks.push({ kind: "rule" });
        return;
      case "img":
        return this.image(el as HTMLImageElement);
      case "pre":
        return this.block(el, { code: true }, { ...style }, true);
      case "blockquote":
        return this.block(el, { quote: true }, next, pre);
      case "ul":
      case "ol":
        return this.list(el, style);
      case "table":
        this.flush();
        this.blocks.push(this.table(el, style));
        return;
      case "li":
        return this.block(el, {}, next, pre);
    }
    if (BLOCK.has(tag) || /^(block|flex|grid|list-item|table)$/.test(el.style?.display ?? "")) {
      return this.block(el, {}, next, pre);
    }
    this.children(el, next, pre);
  }

  list(el: HTMLElement, style: Style) {
    this.flush();
    const ordered = el.localName === "ol";
    const parentLevel = this.para.list?.level ?? -1;
    const id = `html-${++this.lists.count}`;
    const type = el.getAttribute("type");
    const format: ListFormat = !ordered
      ? "bullet"
      : type === "a"
        ? "lowerLetter"
        : type === "A"
          ? "upperLetter"
          : type === "i"
            ? "lowerRoman"
            : type === "I"
              ? "upperRoman"
              : "decimal";
    const start = Number(el.getAttribute("start")) || 1;
    const saved = this.para;
    for (const child of Array.from(el.children)) {
      if (child.localName !== "li") {
        this.node(child, style, false);
        continue;
      }
      this.para = { ...saved, list: { id, level: Math.min(8, parentLevel + 1), format, start } };
      this.children(child, inlineStyle(child as HTMLElement, style), false);
      this.flush();
    }
    this.para = saved;
  }

  table(el: HTMLElement, style: Style): Table {
    const rows: TableCell[][] = [];
    let header = false;
    const trs = Array.from(el.querySelectorAll("tr")).filter((tr) => tr.closest("table") === el);
    trs.forEach((tr, index) => {
      const cells = Array.from(tr.children).filter(
        (c) => c.localName === "td" || c.localName === "th",
      ) as HTMLElement[];
      if (
        index === 0 &&
        (tr.parentElement?.localName === "thead" || cells.every((c) => c.localName === "th"))
      )
        header = true;
      rows.push(
        cells.map((cell) => {
          const sub = new HtmlReader();
          sub.images = this.images;
          sub.lists = this.lists;
          sub.block(cell, {}, inlineStyle(cell, style), false);
          const blocks = sub.blocks.filter((b): b is Paragraph => b.kind === "paragraph");
          const span = Number(cell.getAttribute("colspan")) || 1;
          return span > 1 ? { blocks, span } : { blocks };
        }),
      );
    });
    return { kind: "table", rows, header };
  }

  image(el: HTMLImageElement) {
    const src = el.getAttribute("src") ?? "";
    const data = /^data:(image\/[\w.+-]+);base64,(.*)$/i.exec(src);
    if (!data) {
      const alt = el.getAttribute("alt");
      if (alt) this.runs.push({ text: alt, italic: true });
      return;
    }
    this.flush();
    const placeholder: Block = {
      kind: "image",
      data: new Uint8Array(),
      mime: "image/png",
      width: 0,
      height: 0,
    };
    this.blocks.push(placeholder);
    const bytes = Uint8Array.from(atob(data[2]!), (c) => c.charCodeAt(0));
    const width = Number(el.getAttribute("width")) * 0.75;
    const height = Number(el.getAttribute("height")) * 0.75;
    this.images.push(
      toPngOrJpeg(bytes, data[1]!.toLowerCase()).then((img) => {
        if (!img) return;
        Object.assign(placeholder, {
          data: img.data,
          mime: img.mime,
          width: width || (height ? (img.width * height) / img.height : img.width * 0.75),
          height: height || (width ? (img.height * width) / img.width : img.height * 0.75),
        });
      }),
    );
  }

  async done() {
    this.flush();
    await Promise.all(this.images);
    return this.blocks.filter((b) => b.kind !== "image" || b.data.length);
  }
}

export async function htmlToDoc(html: string, fallbackTitle?: string): Promise<Doc> {
  const dom = new DOMParser().parseFromString(html, "text/html");
  const reader = new HtmlReader();
  reader.children(dom.body, {}, false);
  const blocks = await reader.done();
  return { title: dom.title.trim() || fallbackTitle, blocks };
}

// ---------------------------------------------------------------- Saída

function escapeMarkdown(text: string) {
  return text.replace(/([\\`*_[\]])/g, "\\$1");
}

function runsToMarkdown(runs: Run[]) {
  return runs
    .map((run) => {
      if (!run.text) return "";
      if (run.code) return `\`${run.text}\``;
      // Marcadores ficam colados ao texto; espaços nas pontas ficam de fora.
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!;
      if (!core) return run.text;
      let out = escapeMarkdown(core!).replace(/\n/g, "  \n");
      if (run.strike) out = `~~${out}~~`;
      if (run.italic) out = `*${out}*`;
      if (run.bold) out = `**${out}**`;
      if (run.link) out = `[${out}](${run.link})`;
      return `${lead}${out}${trail}`;
    })
    .join("");
}

export function docToMarkdown(doc: Doc) {
  const markers = numberLists(doc.blocks);
  const out: string[] = [];
  let prevList: string | undefined;
  for (const block of doc.blocks) {
    const list = block.kind === "paragraph" ? block.list : undefined;
    // Linha em branco ao sair de uma lista ou ao trocar de lista no primeiro nível.
    if (prevList && (!list || (list.level === 0 && list.id !== prevList))) out.push("");
    if (!list || list.level === 0) prevList = list?.id;
    if (block.kind === "paragraph") {
      if (block.code) {
        out.push("```", paragraphText(block), "```", "");
      } else if (block.heading) {
        // O título já é negrito: não repete os asteriscos.
        const runs = block.runs.map((run) => ({ ...run, bold: undefined }));
        out.push(
          `${"#".repeat(block.heading)} ${runsToMarkdown(runs).replace(/\s*\n\s*/g, " ")}`,
          "",
        );
      } else if (block.list) {
        const marker =
          block.list.format === "bullet" ? "-" : `${markers.get(block)?.replace(/\)$/, ".")}`;
        out.push(`${"   ".repeat(block.list.level)}${marker} ${runsToMarkdown(block.runs)}`);
      } else if (block.quote) {
        out.push(
          ...runsToMarkdown(block.runs)
            .split("\n")
            .map((line) => `> ${line}`),
          "",
        );
      } else {
        const text = runsToMarkdown(block.runs);
        // Linha que começaria um título/lista por engano.
        out.push(
          text.replace(/^(\s*)([#>]|[-+]\s)/, "$1\\$2").replace(/^(\s*\d+)\.(\s)/, "$1\\.$2"),
          "",
        );
      }
    } else if (block.kind === "table") {
      const columns = Math.max(
        ...block.rows.map((row) => row.reduce((sum, c) => sum + (c.span ?? 1), 0)),
        1,
      );
      const cell = (c: TableCell) =>
        c.blocks
          .map((p) => runsToMarkdown(p.runs))
          .join(" ")
          .replace(/\s*\n\s*/g, " ")
          .replace(/\|/g, "\\|")
          .trim();
      const row = (cells: TableCell[]) => {
        const values = cells.flatMap((c) => [
          cell(c),
          ...Array<string>((c.span ?? 1) - 1).fill(""),
        ]);
        while (values.length < columns) values.push("");
        return `| ${values.join(" | ")} |`;
      };
      const [first, ...rest] = block.rows;
      if (!first) continue;
      out.push(row(first), `|${" --- |".repeat(columns)}`, ...rest.map(row), "");
    } else if (block.kind === "rule") {
      out.push("---", "");
    } else if (block.kind === "pageBreak") {
      out.push("");
    }
  }
  return `${out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function runsToHtml(runs: Run[]) {
  return runs
    .map((run) => {
      let out = escapeHtml(run.text).replace(/\n/g, "<br>").replace(/\t/g, "&emsp;");
      if (run.code) out = `<code>${out}</code>`;
      if (run.strike) out = `<s>${out}</s>`;
      if (run.underline && !run.link) out = `<u>${out}</u>`;
      if (run.italic) out = `<em>${out}</em>`;
      if (run.bold) out = `<strong>${out}</strong>`;
      const css: string[] = [];
      if (run.color) css.push(`color:#${run.color}`);
      if (run.size) css.push(`font-size:${run.size}pt`);
      if (css.length) out = `<span style="${css.join(";")}">${out}</span>`;
      if (run.link) out = `<a href="${escapeHtml(run.link)}">${out}</a>`;
      return out;
    })
    .join("");
}

export function docToHtml(doc: Doc) {
  const parts: string[] = [];
  // Pilha de listas abertas: cada nível é um <ul>/<ol>.
  const open: { tag: string; id: string }[] = [];
  const closeLists = (level: number) => {
    while (open.length > level) parts.push(`</li></${open.pop()!.tag}>`);
  };
  const paraHtml = (p: Paragraph) => {
    const align = p.align && p.align !== "left" ? ` style="text-align:${p.align}"` : "";
    const content = runsToHtml(p.runs) || "<br>";
    if (p.heading) return `<h${p.heading}${align}>${content}</h${p.heading}>`;
    if (p.code) return `<pre><code>${escapeHtml(paragraphText(p))}</code></pre>`;
    if (p.quote) return `<blockquote${align}>${content}</blockquote>`;
    return `<p${align}>${content}</p>`;
  };
  for (const block of doc.blocks) {
    if (block.kind === "paragraph" && block.list) {
      const { level, format, id, start } = block.list;
      const tag = format === "bullet" ? "ul" : "ol";
      closeLists(level + 1);
      if (open.length === level + 1 && open[level]!.id !== id) closeLists(level);
      if (open.length === level + 1) parts.push("</li>");
      while (open.length <= level) {
        const typeAttr = { lowerLetter: "a", upperLetter: "A", lowerRoman: "i", upperRoman: "I" }[
          format as string
        ];
        parts.push(
          `<${tag}${typeAttr ? ` type="${typeAttr}"` : ""}${start && start !== 1 && tag === "ol" ? ` start="${start}"` : ""}>`,
        );
        open.push({ tag, id });
        if (open.length <= level) parts.push("<li>");
      }
      parts.push(`<li>${runsToHtml(block.runs)}`);
      continue;
    }
    closeLists(0);
    if (block.kind === "paragraph") parts.push(paraHtml(block));
    else if (block.kind === "table") {
      const rows = block.rows
        .map((row, index) => {
          const tag = block.header && index === 0 ? "th" : "td";
          return `<tr>${row
            .map(
              (cell) =>
                `<${tag}${cell.span && cell.span > 1 ? ` colspan="${cell.span}"` : ""}>${cell.blocks.map((p) => runsToHtml(p.runs)).join("<br>")}</${tag}>`,
            )
            .join("")}</tr>`;
        })
        .join("\n");
      parts.push(`<table>\n${rows}\n</table>`);
    } else if (block.kind === "image") {
      parts.push(
        `<p class="img"><img src="data:${block.mime};base64,${bytesToBase64(block.data)}" width="${Math.round(block.width / 0.75)}" alt=""></p>`,
      );
    } else if (block.kind === "rule") parts.push("<hr>");
    else if (block.kind === "pageBreak") parts.push('<div class="page-break"></div>');
  }
  closeLists(0);
  const title = escapeHtml(doc.title ?? "Documento");
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; line-height: 1.55; color: #1a1a1a; max-width: 820px; margin: 2rem auto; padding: 0 1.25rem; }
  img { max-width: 100%; height: auto; }
  .img { text-align: center; }
  table { border-collapse: collapse; margin: 1rem 0; width: 100%; }
  th, td { border: 1px solid #bbb; padding: .35rem .55rem; text-align: left; vertical-align: top; }
  th { background: #f0f0f0; }
  pre { background: #f3f3f3; padding: .75rem 1rem; overflow-x: auto; }
  code { font-family: ui-monospace, Consolas, "Courier New", monospace; font-size: .92em; }
  blockquote { border-left: 3px solid #ccc; margin-left: 0; padding-left: 1rem; color: #555; font-style: italic; }
  .page-break { break-after: page; height: 1px; }
</style>
</head>
<body>
${parts.join("\n")}
</body>
</html>
`;
}
