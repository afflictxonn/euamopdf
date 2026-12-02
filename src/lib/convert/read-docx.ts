// Lê um .docx (Word) e monta o modelo de documento: textos com negrito,
// itálico, tamanhos e cores, títulos, listas, tabelas, imagens, quebras de
// página e o tamanho/margens da página. Cabeçalhos, rodapés, notas e formas
// desenhadas não são convertidos.
import {
  mergeRuns,
  type Block,
  type Doc,
  type ImageBlock,
  type ListFormat,
  type PageSetup,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
} from "./model";
import {
  attr,
  decodeUtf8,
  find,
  imageMimeFromName,
  kid,
  kids,
  parseXml,
  toPngOrJpeg,
  UserError,
} from "./util";

type RunProps = Omit<Run, "text" | "link">;

type Style = {
  name: string;
  basedOn?: string | undefined;
  pPr?: Element | undefined;
  rPr?: Element | undefined;
};

const TWIP = 1 / 20; // pontos
const EMU = 1 / 12700; // pontos

/** Propriedade liga/desliga (w:b, w:i…): presente = ligada, salvo val="0"/"false". */
function toggle(el: Element | undefined) {
  if (!el) return undefined;
  const val = attr(el, "val");
  return !(val === "0" || val === "false" || val === "none");
}

function readRPr(rPr: Element | undefined): RunProps {
  if (!rPr) return {};
  const props: RunProps = {};
  const set = <K extends keyof RunProps>(key: K, value: RunProps[K] | undefined) => {
    if (value !== undefined) props[key] = value;
  };
  set("bold", toggle(kid(rPr, "b")));
  set("italic", toggle(kid(rPr, "i")));
  const u = kid(rPr, "u");
  if (u) set("underline", attr(u, "val") !== "none");
  set("strike", toggle(kid(rPr, "strike")) ?? toggle(kid(rPr, "dstrike")));
  const sz = Number(attr(kid(rPr, "sz"), "val"));
  if (sz > 0) props.size = sz / 2;
  const color = attr(kid(rPr, "color"), "val");
  if (color && /^[0-9a-f]{6}$/i.test(color)) props.color = color.toUpperCase();
  else if (color === "auto") props.color = undefined;
  const font = attr(kid(rPr, "rFonts"), "ascii") ?? attr(kid(rPr, "rFonts"), "hAnsi");
  if (font) props.code = /courier|consolas|mono|menlo|code/i.test(font);
  return props;
}

const merge = (...items: RunProps[]): RunProps => Object.assign({}, ...items);

class DocxReader {
  private styles = new Map<string, Style>();
  private defaultRun: RunProps = {};
  private defaultParagraphStyle?: string;
  private numbering = new Map<
    string,
    { abstract: Element | undefined; overrides: Map<number, number> }
  >();
  private rels = new Map<string, { target: string; external: boolean }>();
  /** Imagens sendo decodificadas, indexadas pelo bloco provisório que ocupa o lugar delas. */
  private pendingImages = new Map<Block, Promise<ImageBlock | null>>();

  constructor(private files: Record<string, Uint8Array>) {}

  private xml(path: string) {
    const bytes = this.files[path];
    return bytes ? parseXml(decodeUtf8(bytes)) : undefined;
  }

  async read(): Promise<Doc> {
    const main = this.mainDocumentPath();
    const doc = this.xml(main);
    if (!doc) throw new UserError("Documento do Word não encontrado no arquivo.");
    const dir = main.slice(0, main.lastIndexOf("/") + 1);
    this.readRels(`${dir}_rels/${main.slice(dir.length)}.rels`, dir);
    this.readStyles(`${dir}styles.xml`);
    this.readNumbering(`${dir}numbering.xml`);

    const body = kid(doc.documentElement, "body");
    const blocks: Block[] = [];
    this.walk(body, blocks);
    // Imagens são decodificadas em paralelo e depois encaixadas no lugar.
    const images = new Map<Block, ImageBlock | null>();
    for (const [placeholder, promise] of this.pendingImages) images.set(placeholder, await promise);
    const resolved = blocks.flatMap((block): Block[] => {
      if (!images.has(block)) return [block];
      const image = images.get(block);
      return image ? [image] : [];
    });

    const core = this.xml("docProps/core.xml");
    const title = core ? find(core.documentElement, "title")?.textContent?.trim() : undefined;
    return {
      title: title || undefined,
      blocks: resolved,
      page: this.pageSetup(kid(body, "sectPr")),
    };
  }

  private mainDocumentPath() {
    const rels = this.xml("_rels/.rels");
    for (const rel of kids(rels?.documentElement, "Relationship")) {
      if (attr(rel, "Type")?.endsWith("/officeDocument")) {
        return (attr(rel, "Target") ?? "").replace(/^\//, "");
      }
    }
    return "word/document.xml";
  }

  private readRels(path: string, dir: string) {
    const rels = this.xml(path);
    for (const rel of kids(rels?.documentElement, "Relationship")) {
      const target = attr(rel, "Target") ?? "";
      const external = attr(rel, "TargetMode") === "External";
      this.rels.set(attr(rel, "Id") ?? "", {
        target: external
          ? target
          : target.startsWith("/")
            ? target.slice(1)
            : normalizePath(dir + target),
        external,
      });
    }
  }

  private readStyles(path: string) {
    const doc = this.xml(path);
    if (!doc) return;
    const defaults = kid(kid(kid(doc.documentElement, "docDefaults"), "rPrDefault"), "rPr");
    this.defaultRun = readRPr(defaults);
    for (const style of kids(doc.documentElement, "style")) {
      const id = attr(style, "styleId");
      if (!id) continue;
      this.styles.set(id, {
        name: (attr(kid(style, "name"), "val") ?? id).toLowerCase(),
        basedOn: attr(kid(style, "basedOn"), "val"),
        pPr: kid(style, "pPr"),
        rPr: kid(style, "rPr"),
      });
      const isDefault = attr(style, "default");
      if (attr(style, "type") === "paragraph" && (isDefault === "1" || isDefault === "true")) {
        this.defaultParagraphStyle = id;
      }
    }
  }

  private readNumbering(path: string) {
    const doc = this.xml(path);
    if (!doc) return;
    const abstracts = new Map<string, Element>();
    for (const el of kids(doc.documentElement, "abstractNum")) {
      abstracts.set(attr(el, "abstractNumId") ?? "", el);
    }
    for (const num of kids(doc.documentElement, "num")) {
      const overrides = new Map<number, number>();
      for (const o of kids(num, "lvlOverride")) {
        const start = attr(kid(o, "startOverride"), "val");
        if (start) overrides.set(Number(attr(o, "ilvl") ?? 0), Number(start));
      }
      this.numbering.set(attr(num, "numId") ?? "", {
        abstract: abstracts.get(attr(kid(num, "abstractNumId"), "val") ?? ""),
        overrides,
      });
    }
  }

  /** Cadeia de estilos, do mais básico ao mais específico. */
  private styleChain(id: string | undefined) {
    const chain: Style[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      seen.add(id);
      const style = this.styles.get(id);
      if (!style) break;
      chain.unshift(style);
      id = style.basedOn;
    }
    return chain;
  }

  private pageSetup(sectPr: Element | undefined): PageSetup | undefined {
    const size = kid(sectPr, "pgSz");
    const w = Number(attr(size, "w"));
    const h = Number(attr(size, "h"));
    if (!(w > 0 && h > 0)) return undefined;
    const mar = kid(sectPr, "pgMar");
    const m = (name: string) => {
      const value = Math.abs(Number(attr(mar, name)));
      return Number.isFinite(value) && value > 0 ? Math.min(value * TWIP, 144) : 56.7;
    };
    return {
      width: w * TWIP,
      height: h * TWIP,
      margin: { top: m("top"), right: m("right"), bottom: m("bottom"), left: m("left") },
    };
  }

  /** Percorre blocos (parágrafos, tabelas, controles de conteúdo). */
  private walk(container: Element | undefined, out: Block[]) {
    for (const el of kids(container)) {
      switch (el.localName) {
        case "p":
          this.paragraph(el, out);
          break;
        case "tbl":
          out.push(this.table(el));
          break;
        case "sdt":
          this.walk(kid(el, "sdtContent"), out);
          break;
        case "customXml":
        case "ins":
        case "moveTo":
          this.walk(el, out);
          break;
        case "AlternateContent":
          this.walk(kids(el)[0], out);
          break;
      }
    }
  }

  private paragraph(el: Element, out: Block[]) {
    const pPr = kid(el, "pPr");
    const styleId = attr(kid(pPr, "pStyle"), "val") ?? this.defaultParagraphStyle;
    const chain = this.styleChain(styleId);
    const base: Omit<Paragraph, "runs" | "kind"> = {};

    // Título: pelo nome do estilo ("heading 1", "title") ou nível de tópico.
    for (const style of chain) {
      const match = /^heading (\d)$/.exec(style.name);
      if (match) base.heading = Math.min(6, Number(match[1]));
      else if (style.name === "title") base.heading = 1;
      const outline = attr(kid(style.pPr, "outlineLvl"), "val");
      if (outline !== undefined && Number(outline) < 6) base.heading = Number(outline) + 1;
      if (/quote|citação|citacao/.test(style.name)) base.quote = true;
    }
    const outline = attr(kid(pPr, "outlineLvl"), "val");
    if (outline !== undefined && Number(outline) < 6) base.heading = Number(outline) + 1;

    let jc: string | undefined;
    let numPr: Element | undefined;
    for (const pr of [...chain.map((s) => s.pPr), pPr]) {
      jc = attr(kid(pr, "jc"), "val") ?? jc;
      numPr = kid(pr, "numPr") ?? numPr;
    }
    if (jc === "center") base.align = "center";
    else if (jc === "right" || jc === "end") base.align = "right";
    else if (jc === "both" || jc === "distribute") base.align = "justify";

    const list = this.listInfo(numPr);
    if (list) {
      base.list = list;
      delete base.heading;
    }

    const paragraphRun = merge(this.defaultRun, ...chain.map((style) => readRPr(style.rPr)));
    let runs: Run[] = [];
    let emitted = false;
    const after: Block[] = [];
    const flush = () => {
      out.push({ kind: "paragraph", ...base, runs: mergeRuns(runs) });
      runs = [];
    };
    if (kid(pPr, "pageBreakBefore") && toggle(kid(pPr, "pageBreakBefore")))
      out.push({ kind: "pageBreak" });

    this.inline(el, paragraphRun, undefined, {
      text: (run) => runs.push(run),
      pageBreak: () => {
        emitted = true;
        if (runs.length) flush();
        out.push({ kind: "pageBreak" });
      },
      block: (block) => {
        if (block.kind === "image") {
          emitted = true;
          if (runs.length) flush();
        }
        (block.kind === "image" ? out : after).push(block);
      },
    });
    // Parágrafo só com imagem ou quebra de página não gera um parágrafo vazio extra.
    if (runs.length || !emitted) flush();
    out.push(...after);
  }

  private listInfo(numPr: Element | undefined): Paragraph["list"] {
    const numId = attr(kid(numPr, "numId"), "val");
    if (!numId || numId === "0") return undefined;
    const level = Math.min(8, Number(attr(kid(numPr, "ilvl"), "val") ?? 0));
    const num = this.numbering.get(numId);
    const lvl = kids(num?.abstract, "lvl").find((l) => Number(attr(l, "ilvl")) === level);
    const fmt = attr(kid(lvl, "numFmt"), "val") ?? "bullet";
    const formats: Record<string, ListFormat> = {
      decimal: "decimal",
      decimalZero: "decimal",
      lowerLetter: "lowerLetter",
      upperLetter: "upperLetter",
      lowerRoman: "lowerRoman",
      upperRoman: "upperRoman",
    };
    const start = num?.overrides.get(level) ?? Number(attr(kid(lvl, "start"), "val") ?? 1);
    return { id: `docx-${numId}`, level, format: formats[fmt] ?? "bullet", start };
  }

  /** Conteúdo de um parágrafo: runs, links, imagens, caixas de texto. */
  private inline(
    container: Element,
    props: RunProps,
    link: string | undefined,
    emit: { text: (run: Run) => void; pageBreak: () => void; block: (block: Block) => void },
  ) {
    for (const el of kids(container)) {
      switch (el.localName) {
        case "r":
          this.run(el, props, link, emit);
          break;
        case "hyperlink": {
          const rel = this.rels.get(attr(el, "id") ?? "");
          const anchor = attr(el, "anchor");
          this.inline(el, props, rel?.external ? rel.target : anchor ? undefined : link, emit);
          break;
        }
        case "ins":
        case "moveTo":
        case "smartTag":
        case "customXml":
        case "fldSimple":
        case "bdo":
        case "dir":
          this.inline(el, props, link, emit);
          break;
        case "sdt":
          this.inline(kid(el, "sdtContent") ?? el, props, link, emit);
          break;
        case "AlternateContent":
          this.inline(kids(el)[0] ?? el, props, link, emit);
          break;
      }
    }
  }

  private run(
    el: Element,
    paragraphProps: RunProps,
    link: string | undefined,
    emit: { text: (run: Run) => void; pageBreak: () => void; block: (block: Block) => void },
  ) {
    const rPr = kid(el, "rPr");
    const charStyle = attr(kid(rPr, "rStyle"), "val");
    const props = merge(
      paragraphProps,
      ...this.styleChain(charStyle).map((style) => readRPr(style.rPr)),
      readRPr(rPr),
    );
    if (toggle(kid(rPr, "vanish"))) return; // texto oculto
    const push = (text: string) => {
      const run: Run = { text, ...props };
      if (link) run.link = link;
      emit.text(run);
    };
    for (const child of kids(el)) {
      switch (child.localName) {
        case "t":
          push(child.textContent ?? "");
          break;
        case "tab":
        case "ptab":
          push("\t");
          break;
        case "br":
        case "cr":
          if (attr(child, "type") === "page") emit.pageBreak();
          else push("\n");
          break;
        case "noBreakHyphen":
          push("-");
          break;
        case "sym": {
          const code = parseInt(attr(child, "char") ?? "", 16);
          if (code) push(String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code));
          break;
        }
        case "drawing":
        case "pict":
        case "object":
          this.drawing(child, emit.block);
          break;
        case "AlternateContent": {
          const choice = kids(child)[0];
          if (choice) this.run(choice, props, link, emit);
          break;
        }
      }
    }
  }

  private drawing(el: Element, emit: (block: Block) => void) {
    // Caixas de texto: o conteúdo entra como parágrafos depois deste.
    for (const box of Array.from(el.getElementsByTagName("*")).filter(
      (n) => n.localName === "txbxContent",
    )) {
      const blocks: Block[] = [];
      this.walk(box, blocks);
      blocks.forEach(emit);
    }
    const blip = find(el, "blip");
    const imageData = find(el, "imagedata");
    const relId = attr(blip, "embed") ?? attr(imageData, "id");
    const rel = relId ? this.rels.get(relId) : undefined;
    if (!rel || rel.external) return;
    const bytes = this.files[rel.target];
    if (!bytes) return;

    let width = 0;
    let height = 0;
    const extent = Array.from(el.getElementsByTagName("*")).find(
      (n) =>
        n.localName === "extent" &&
        (n.parentElement?.localName === "inline" || n.parentElement?.localName === "anchor"),
    );
    if (extent) {
      width = Number(attr(extent, "cx")) * EMU;
      height = Number(attr(extent, "cy")) * EMU;
    } else {
      const style = attr(find(el, "shape"), "style") ?? "";
      width = parsePt(/width:([\d.]+)(pt|in|px)/.exec(style));
      height = parsePt(/height:([\d.]+)(pt|in|px)/.exec(style));
    }
    const mime = imageMimeFromName(rel.target) ?? "";
    const placeholder: Block = {
      kind: "image",
      data: bytes,
      mime: "image/png",
      width: 0,
      height: 0,
    };
    this.pendingImages.set(
      placeholder,
      toPngOrJpeg(bytes, mime).then((img) => {
        if (!img) return null;
        const w = width > 0 ? width : img.width * 0.75;
        const h = height > 0 ? height : img.height * 0.75;
        return { kind: "image", data: img.data, mime: img.mime, width: w, height: h };
      }),
    );
    emit(placeholder);
  }

  private table(el: Element): Table {
    const widths = kids(kid(el, "tblGrid"), "gridCol").map((col) => Number(attr(col, "w")) || 1);
    let header = false;
    const rows: TableCell[][] = [];
    kids(el, "tr").forEach((tr, index) => {
      if (index === 0 && toggle(kid(kid(tr, "trPr"), "tblHeader"))) header = true;
      const cells: TableCell[] = [];
      for (const tc of collectCells(tr)) {
        const tcPr = kid(tc, "tcPr");
        const span = Number(attr(kid(tcPr, "gridSpan"), "val")) || 1;
        const vMerge = kid(tcPr, "vMerge");
        const continued = vMerge && attr(vMerge, "val") !== "restart";
        const blocks: Block[] = [];
        if (!continued) this.walk(tc, blocks);
        const paragraphs = blocks.flatMap((block): Paragraph[] => {
          if (block.kind === "paragraph") return [block];
          if (block.kind === "table") {
            // Tabela dentro de tabela: vira linhas de texto.
            return block.rows.map((row) => ({
              kind: "paragraph",
              runs: [
                {
                  text: row
                    .map((c) => c.blocks.map((p) => p.runs.map((r) => r.text).join("")).join(" "))
                    .join(" | "),
                },
              ],
            }));
          }
          return [];
        });
        cells.push(span > 1 ? { blocks: paragraphs, span } : { blocks: paragraphs });
      }
      rows.push(cells);
    });
    return { kind: "table", rows, widths: widths.length ? widths : undefined, header };
  }
}

function collectCells(tr: Element): Element[] {
  return kids(tr).flatMap((el) => {
    if (el.localName === "tc") return [el];
    if (el.localName === "sdt") return collectCells(kid(el, "sdtContent") ?? el);
    if (el.localName === "customXml") return collectCells(el);
    return [];
  });
}

function parsePt(match: RegExpExecArray | null) {
  if (!match) return 0;
  const value = Number(match[1]);
  return match[2] === "in" ? value * 72 : match[2] === "px" ? value * 0.75 : value;
}

function normalizePath(path: string) {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

export async function readDocx(bytes: Uint8Array): Promise<Doc> {
  const { unzipSync } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new UserError(
      "O arquivo não é um .docx válido (documentos .doc antigos não são suportados).",
    );
  }
  return new DocxReader(files).read();
}
