// Gera um .docx (Word) a partir do modelo de documento.
import {
  A4_PAGE,
  type Block,
  type Doc,
  type ImageBlock,
  type ListFormat,
  type Paragraph,
  type Run,
  type Table,
} from "./model";
import { escapeXml as x } from "./util";

const TWIP = 20; // por ponto
const EMU = 12700; // por ponto
const HEADING_SIZES = [22, 18, 15, 13, 12, 11];

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

class DocxWriter {
  rels: string[] = [];
  media: Record<string, Uint8Array> = {};
  /** Uma definição de numeração por lista (para a contagem recomeçar em cada uma). */
  lists = new Map<
    string,
    { num: number; levels: Map<number, { format: ListFormat; start: number }> }
  >();
  private nextRel = 10;
  private nextImage = 1;
  private links = new Map<string, string>();

  constructor(
    private contentWidth: number,
    private contentHeight: number,
  ) {}

  rel(type: string, target: string, external = false) {
    const id = `rId${this.nextRel++}`;
    this.rels.push(
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${x(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    );
    return id;
  }

  linkRel(url: string) {
    let id = this.links.get(url);
    if (!id) {
      id = this.rel("hyperlink", url, true);
      this.links.set(url, id);
    }
    return id;
  }

  run(run: Run) {
    const props: string[] = [];
    if (run.link) props.push('<w:rStyle w:val="Hyperlink"/>');
    if (run.code)
      props.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>');
    if (run.bold) props.push("<w:b/>");
    if (run.italic) props.push("<w:i/>");
    if (run.strike) props.push("<w:strike/>");
    if (run.color) props.push(`<w:color w:val="${x(run.color)}"/>`);
    if (run.size) props.push(`<w:sz w:val="${Math.round(run.size * 2)}"/>`);
    if (run.underline && !run.link) props.push('<w:u w:val="single"/>');
    const rPr = props.length ? `<w:rPr>${props.join("")}</w:rPr>` : "";
    const content = run.text
      .replace(/\r\n?/g, "\n")
      .split(/(\n|\t)/)
      .map((part) =>
        part === "\n"
          ? "<w:br/>"
          : part === "\t"
            ? "<w:tab/>"
            : part
              ? `<w:t xml:space="preserve">${x(part)}</w:t>`
              : "",
      )
      .join("");
    return `<w:r>${rPr}${content}</w:r>`;
  }

  runs(runs: Run[]) {
    let out = "";
    for (let i = 0; i < runs.length;) {
      const link = runs[i]!.link;
      if (!link) {
        out += this.run(runs[i]!);
        i += 1;
        continue;
      }
      // Runs seguidos com o mesmo link ficam num único hyperlink.
      let inner = "";
      while (i < runs.length && runs[i]!.link === link) inner += this.run(runs[i++]!);
      out += /^(https?:|mailto:)/i.test(link)
        ? `<w:hyperlink r:id="${this.linkRel(link)}">${inner}</w:hyperlink>`
        : inner;
    }
    return out;
  }

  paragraph(p: Paragraph) {
    const pPr: string[] = [];
    if (p.heading) pPr.push(`<w:pStyle w:val="Heading${Math.min(6, Math.max(1, p.heading))}"/>`);
    else if (p.code) pPr.push('<w:pStyle w:val="Code"/>');
    else if (p.quote) pPr.push('<w:pStyle w:val="Quote"/>');
    else if (p.list) pPr.push('<w:pStyle w:val="ListParagraph"/>');
    if (p.list) {
      let list = this.lists.get(p.list.id);
      if (!list) {
        list = { num: this.lists.size + 1, levels: new Map() };
        this.lists.set(p.list.id, list);
      }
      const level = Math.min(8, p.list.level);
      if (!list.levels.has(level))
        list.levels.set(level, { format: p.list.format, start: p.list.start ?? 1 });
      pPr.push(`<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list.num}"/></w:numPr>`);
    }
    if (p.spaceAfter !== undefined)
      pPr.push(`<w:spacing w:after="${Math.round(p.spaceAfter * TWIP)}"/>`);
    if (p.align)
      pPr.push(
        `<w:jc w:val="${{ left: "left", center: "center", right: "right", justify: "both" }[p.align]}"/>`,
      );
    return `<w:p>${pPr.length ? `<w:pPr>${pPr.join("")}</w:pPr>` : ""}${this.runs(p.runs)}</w:p>`;
  }

  image(block: ImageBlock) {
    const n = this.nextImage++;
    const ext = block.mime === "image/png" ? "png" : "jpeg";
    const file = `image${n}.${ext}`;
    this.media[`word/media/${file}`] = block.data;
    const id = this.rel("image", `media/${file}`);
    // Um pouco menor que a área útil: imagem do tamanho exato da página empurraria uma página em branco.
    const k = Math.min(1, this.contentWidth / block.width, (this.contentHeight - 4) / block.height);
    const cx = Math.max(1, Math.round(block.width * k * EMU));
    const cy = Math.max(1, Math.round(block.height * k * EMU));
    return (
      `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
      `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Imagem ${n}"/>` +
      `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
      `<pic:nvPicPr><pic:cNvPr id="${n}" name="${file}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    );
  }

  table(table: Table) {
    const columns = Math.max(
      table.widths?.length ?? 0,
      ...table.rows.map((row) => row.reduce((sum, cell) => sum + (cell.span ?? 1), 0)),
    );
    if (!columns) return "";
    const rel = Array.from({ length: columns }, (_, i) => Math.max(0.01, table.widths?.[i] ?? 1));
    const total = rel.reduce((a, b) => a + b, 0);
    const widths = rel.map((w) => Math.round((w / total) * this.contentWidth * TWIP));
    const rows = table.rows
      .map((row, rowIndex) => {
        const header = !!table.header && rowIndex === 0;
        let col = 0;
        const cells = row
          .map((cell) => {
            const span = Math.min(cell.span ?? 1, columns - col);
            const width = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
            col += span;
            const paragraphs = cell.blocks.length
              ? cell.blocks
              : [{ kind: "paragraph" as const, runs: [] }];
            const body = paragraphs
              .map((p) => {
                const runs = p.runs.map((run) => ({
                  ...run,
                  bold: run.bold ?? (header || undefined),
                  size: run.size ?? table.fontSize,
                }));
                return this.paragraph({ ...p, runs, spaceAfter: p.spaceAfter ?? 0 });
              })
              .join("");
            const tcPr =
              `<w:tcW w:w="${width}" w:type="dxa"/>` +
              (span > 1 ? `<w:gridSpan w:val="${span}"/>` : "") +
              (header ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F0F0"/>' : "");
            return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${body}</w:tc>`;
          })
          .join("");
        // Completa linhas com menos células que o total de colunas.
        const missing = columns - col;
        const filler =
          missing > 0
            ? `<w:tc><w:tcPr><w:tcW w:w="${widths.slice(col).reduce((a, b) => a + b, 0)}" w:type="dxa"/>${missing > 1 ? `<w:gridSpan w:val="${missing}"/>` : ""}</w:tcPr><w:p/></w:tc>`
            : "";
        return `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells}${filler}</w:tr>`;
      })
      .join("");
    return (
      `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
      `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>` +
      // Parágrafo depois da tabela: separa tabelas vizinhas (o Word as juntaria).
      `<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>`
    );
  }

  block(block: Block) {
    switch (block.kind) {
      case "paragraph":
        return this.paragraph(block);
      case "table":
        return this.table(block);
      case "image":
        return this.image(block);
      case "pageBreak":
        return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      case "rule":
        return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
    }
  }

  numberingXml() {
    const lvlText = (format: ListFormat, level: number) =>
      format === "bullet"
        ? ["•", "–", "•"][level % 3]!
        : format === "lowerLetter" || format === "upperLetter"
          ? `%${level + 1})`
          : `%${level + 1}.`;
    const abstracts: string[] = [];
    const nums: string[] = [];
    for (const { num, levels } of this.lists.values()) {
      const lvls = Array.from({ length: 9 }, (_, level) => {
        const { format, start } = levels.get(level) ?? { format: "bullet" as ListFormat, start: 1 };
        return (
          `<w:lvl w:ilvl="${level}"><w:start w:val="${start}"/><w:numFmt w:val="${format}"/>` +
          `<w:lvlText w:val="${lvlText(format, level)}"/><w:lvlJc w:val="left"/>` +
          `<w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
        );
      }).join("");
      abstracts.push(
        `<w:abstractNum w:abstractNumId="${num}"><w:multiLevelType w:val="hybridMultilevel"/>${lvls}</w:abstractNum>`,
      );
      nums.push(`<w:num w:numId="${num}"><w:abstractNumId w:val="${num}"/></w:num>`);
    }
    return `${XML_HEAD}<w:numbering ${NS}>${abstracts.join("")}${nums.join("")}</w:numbering>`;
  }
}

function stylesXml() {
  const heading = (n: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:spacing w:before="${n <= 2 ? 360 : 240}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${HEADING_SIZES[n - 1]! * 2}"/></w:rPr></w:style>`;
  return (
    `${XML_HEAD}<w:styles ${NS}>` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    [1, 2, 3, 4, 5, 6].map(heading).join("") +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="CCCCCC"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="595959"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="19"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
    `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>` +
    ["top", "left", "bottom", "right", "insideH", "insideV"]
      .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`)
      .join("") +
    `</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    `</w:styles>`
  );
}

export async function docToDocx(doc: Doc): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import("fflate");
  const page = doc.page ?? A4_PAGE;
  const contentWidth = page.width - page.margin.left - page.margin.right;
  const contentHeight = page.height - page.margin.top - page.margin.bottom;
  const writer = new DocxWriter(contentWidth, contentHeight);
  writer.rel("styles", "styles.xml");
  const body = doc.blocks.map((block) => writer.block(block)).join("");
  if (writer.lists.size) writer.rel("numbering", "numbering.xml");

  const t = (pt: number) => Math.round(pt * TWIP);
  const landscape = page.width > page.height;
  const sectPr =
    `<w:sectPr><w:pgSz w:w="${t(page.width)}" w:h="${t(page.height)}"${landscape ? ' w:orient="landscape"' : ""}/>` +
    `<w:pgMar w:top="${t(page.margin.top)}" w:right="${t(page.margin.right)}" w:bottom="${t(page.margin.bottom)}" w:left="${t(page.margin.left)}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;

  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    "[Content_Types].xml": strToU8(
      `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>` +
        `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
        (writer.lists.size
          ? `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>`
          : "") +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `</Types>`,
    ),
    "_rels/.rels": strToU8(
      `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `</Relationships>`,
    ),
    "docProps/core.xml": strToU8(
      `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
        (doc.title ? `<dc:title>${x(doc.title)}</dc:title>` : "") +
        `<dc:creator>EuAmoPDF</dc:creator>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
        `</cp:coreProperties>`,
    ),
    "word/document.xml": strToU8(
      `${XML_HEAD}<w:document ${NS}><w:body>${body}${sectPr}</w:body></w:document>`,
    ),
    "word/styles.xml": strToU8(stylesXml()),
    "word/_rels/document.xml.rels": strToU8(
      `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${writer.rels.join("")}</Relationships>`,
    ),
  };
  if (writer.lists.size) files["word/numbering.xml"] = strToU8(writer.numberingXml());
  // Imagens já são comprimidas: guarda sem recomprimir.
  for (const [path, data] of Object.entries(writer.media)) files[path] = [data, { level: 0 }];
  return zipSync(files, { level: 6 });
}
