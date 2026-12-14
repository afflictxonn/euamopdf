// Correções para o docx-preview desenhar o documento mais perto do Word.
//
// Antes da renderização, ajusta o XML do .docx onde o docx-preview ignora
// informações de posição:
// - recuo de tabela (w:tblInd), comum em cabeçalhos com tabela mais larga que
//   a área de texto: sem ele a tabela "vaza" pela margem direita;
// - tabelas flutuantes (w:tblpPr): viram tabelas normais, recuadas pela
//   posição horizontal (o "float" do HTML empurrava o texto para o lado);
// - imagens "na frente/atrás do texto" (wp:anchor + wrapNone) alinhadas à
//   página ou à margem (papel timbrado, logotipos, marcas d'água).
// Depois da renderização, impede que essas imagens empurrem o texto.
import { decodeUtf8, parseXml } from "./util";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const EMU_PER_TWIP = 635;

type PageMetrics = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  header: number;
};

const byName = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS("*", name));
const child = (el: Element, name: string) =>
  Array.from(el.children).find((c) => c.localName === name);
const num = (el: Element | undefined, name: string) => {
  const value = el?.getAttributeNS(W_NS, name) ?? el?.getAttribute(name);
  return value != null && value !== "" && Number.isFinite(Number(value))
    ? Number(value)
    : undefined;
};

/** Tamanho e margens (em twips) da última seção do documento. */
function pageMetrics(documentXml: Document | undefined): PageMetrics {
  const sections = documentXml ? byName(documentXml, "sectPr") : [];
  const sectPr = sections[sections.length - 1];
  const size = sectPr && child(sectPr, "pgSz");
  const mar = sectPr && child(sectPr, "pgMar");
  return {
    width: num(size, "w") ?? 11906,
    height: num(size, "h") ?? 16838,
    left: num(mar, "left") ?? 1440,
    right: num(mar, "right") ?? 1440,
    top: num(mar, "top") ?? 1440,
    header: num(mar, "header") ?? 720,
  };
}

/** Tabela flutuante que continua flutuando (posições em twips, a partir da coluna). */
export type FloatingTable = { x: number; y: number; width: number; contentWidth: number };

function tableWidth(tblPr: Element) {
  const tblW = child(tblPr, "tblW");
  const type = tblW?.getAttributeNS(W_NS, "type");
  const w = num(tblW, "w");
  if (w && (!type || type === "dxa")) return w;
  const grid = tblPr.parentElement && child(tblPr.parentElement, "tblGrid");
  const sum = grid ? Array.from(grid.children).reduce((t, c) => t + (num(c, "w") ?? 0), 0) : 0;
  return sum || undefined;
}

function fixTables(doc: Document, page: PageMetrics, floats: FloatingTable[] | undefined) {
  let changed = false;
  const contentWidth = page.width - page.left - page.right;
  for (const pos of byName(doc, "tblpPr")) {
    const tblPr = pos.parentElement;
    if (!tblPr) continue;
    const anchor = pos.getAttributeNS(W_NS, "horzAnchor");
    const x = (num(pos, "tblpX") ?? 0) - (anchor === "page" ? page.left : 0);
    const width = tableWidth(tblPr);
    // Estreita, no corpo do documento: continua flutuando, com o texto ao lado
    // (o lado e a posição são acertados depois de desenhar).
    if (floats && width && width < contentWidth * 0.8) {
      const vert = pos.getAttributeNS(W_NS, "vertAnchor");
      const y = vert === "text" || !vert ? Math.max(0, num(pos, "tblpY") ?? 0) : 0;
      floats.push({ x, y, width, contentWidth });
      continue;
    }
    // Larga (ou em cabeçalho/rodapé): vira uma tabela normal, recuada pela posição.
    if (!child(tblPr, "tblInd")) {
      const prefix = pos.prefix ?? "w";
      const ind = doc.createElementNS(W_NS, `${prefix}:tblInd`);
      ind.setAttributeNS(W_NS, `${prefix}:w`, String(x));
      ind.setAttributeNS(W_NS, `${prefix}:type`, "dxa");
      tblPr.appendChild(ind);
    }
    pos.remove();
    changed = true;
  }
  for (const ind of byName(doc, "tblInd")) {
    // O docx-preview lê o recuo como o de parágrafo (w:left/w:start).
    const type = ind.getAttributeNS(W_NS, "type");
    const value = num(ind, "w");
    if (value === undefined || (type && type !== "dxa") || num(ind, "left") !== undefined) continue;
    ind.setAttributeNS(W_NS, `${ind.prefix ?? "w"}:left`, String(value));
    changed = true;
  }
  return changed;
}

function replacePosition(doc: Document, pos: Element, relativeFrom: string, offset: number) {
  pos.setAttribute("relativeFrom", relativeFrom);
  while (pos.firstChild) pos.removeChild(pos.firstChild);
  const el = doc.createElementNS(WP_NS, `${pos.prefix ?? "wp"}:posOffset`);
  el.textContent = String(Math.round(offset));
  pos.appendChild(el);
}

function fixAnchors(doc: Document, page: PageMetrics, isHeader: boolean) {
  let changed = false;
  const contentWidth = page.width - page.left - page.right;
  for (const anchor of byName(doc, "anchor")) {
    if (anchor.namespaceURI !== WP_NS || anchor.getAttribute("simplePos") === "1") continue;
    if (!child(anchor, "wrapNone")) continue;
    const extent = child(anchor, "extent");
    const cx = Number(extent?.getAttribute("cx")) || 0;
    const cy = Number(extent?.getAttribute("cy")) || 0;

    // Horizontal: o docx-preview desloca a partir da coluna de texto e ignora o
    // alinhamento. Converte qualquer referência para um deslocamento da coluna.
    const posH = child(anchor, "positionH");
    const relH = posH?.getAttribute("relativeFrom") ?? "column";
    if (posH && relH !== "character") {
      const [base, size] =
        relH === "page"
          ? [0, page.width]
          : relH === "leftMargin" || relH === "insideMargin"
            ? [0, page.left]
            : relH === "rightMargin" || relH === "outsideMargin"
              ? [page.width - page.right, page.right]
              : [page.left, contentWidth];
      const align = child(posH, "align")?.textContent?.trim();
      const offset = Number(child(posH, "posOffset")?.textContent) || 0;
      const sizeEmu = size * EMU_PER_TWIP;
      const x =
        base * EMU_PER_TWIP +
        (align === "right" || align === "outside"
          ? sizeEmu - cx
          : align === "center"
            ? (sizeEmu - cx) / 2
            : align
              ? 0
              : offset);
      replacePosition(doc, posH, "column", x - page.left * EMU_PER_TWIP);
      changed = true;
    }

    // Vertical: no cabeçalho, o parágrafo começa na distância do cabeçalho,
    // então dá para converter a posição na página para relativa ao parágrafo.
    const posV = child(anchor, "positionV");
    const relV = posV?.getAttribute("relativeFrom");
    if (isHeader && posV && (relV === "page" || relV === "margin" || relV === "topMargin")) {
      const align = child(posV, "align")?.textContent?.trim();
      const offset = Number(child(posV, "posOffset")?.textContent) || 0;
      const [base, size] =
        relV === "margin"
          ? [page.top, page.height - page.top * 2]
          : relV === "topMargin"
            ? [0, page.top]
            : [0, page.height];
      const sizeEmu = size * EMU_PER_TWIP;
      const y =
        base * EMU_PER_TWIP +
        (align === "bottom"
          ? sizeEmu - cy
          : align === "center"
            ? (sizeEmu - cy) / 2
            : align
              ? 0
              : offset);
      replacePosition(doc, posV, "paragraph", y - page.header * EMU_PER_TWIP);
      changed = true;
    }
  }
  return changed;
}

/**
 * Devolve o .docx com as correções aplicadas (ou o original, se nada mudou) e
 * as tabelas flutuantes do corpo, na ordem do documento.
 */
export async function prepareDocx(
  bytes: Uint8Array,
): Promise<{ data: Uint8Array; floats: FloatingTable[] }> {
  const floats: FloatingTable[] = [];
  const { unzipSync, zipSync } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return { data: bytes, floats }; // o docx-preview mostra o erro
  }
  const parse = (path: string) => {
    const data = files[path];
    if (!data) return undefined;
    try {
      return parseXml(decodeUtf8(data));
    } catch {
      return undefined;
    }
  };
  const page = pageMetrics(parse("word/document.xml"));
  let changed = false;
  for (const path of Object.keys(files)) {
    if (!/^word\/(document|header\d*|footer\d*|styles)\.xml$/.test(path)) continue;
    const text = decodeUtf8(files[path]!);
    if (!/tblInd|tblpPr|anchor/.test(text)) continue;
    const doc = parse(path);
    if (!doc) continue;
    const tables = fixTables(doc, page, path === "word/document.xml" ? floats : undefined);
    const anchors = fixAnchors(doc, page, path.startsWith("word/header"));
    if (tables || anchors) {
      files[path] = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
      changed = true;
    }
  }
  return { data: changed ? zipSync(files) : bytes, floats };
}

const twipsToPt = (twips: number) => `${twips / 20}pt`;

/**
 * Tabelas flutuantes: o docx-preview sempre as põe à esquerda. Aqui ficam na
 * posição do Word, flutuando para o lado mais próximo, com o texto do outro.
 */
export function fixFloatingTables(root: Document, floats: FloatingTable[]) {
  if (!floats.length) return;
  const tables = Array.from(root.querySelectorAll<HTMLElement>("section > article table")).filter(
    (t) => t.style.float === "left",
  );
  if (tables.length !== floats.length) return; // não dá para casar com segurança
  tables.forEach((table, i) => {
    const { x, y, width, contentWidth } = floats[i]!;
    if (x + width / 2 > contentWidth / 2) {
      table.style.float = "right";
      table.style.marginRight = twipsToPt(Math.max(0, contentWidth - x - width));
    } else {
      table.style.marginLeft = twipsToPt(x);
    }
    if (y) table.style.marginTop = twipsToPt(y);
  });
}

/**
 * Imagens "na frente/atrás do texto" ficam numa caixa de tamanho zero na linha
 * do texto: a linha de base da imagem empurrava o texto para baixo e o
 * deslocamento partia de onde a caixa caía na linha (num parágrafo
 * centralizado, do meio). No Word, a posição conta da borda do parágrafo:
 * a caixa passa a ser posicionada a partir dele, fora do fluxo do texto, e
 * fica atrás do texto (nunca esconde o conteúdo).
 */
export function fixRenderedDrawings(root: Document) {
  for (const img of Array.from(root.images)) {
    const box = img.parentElement;
    if (!box || box.style.width !== "0px" || box.style.height !== "0px") continue;
    img.style.display = "block";
    img.style.maxWidth = "none";
    box.style.position = "absolute";
    box.style.left ||= "0px";
    box.style.top ||= "0px";
    box.style.zIndex = "-1";
    const paragraph = box.closest("p");
    if (paragraph && !paragraph.style.position) paragraph.style.position = "relative";
  }
}

/**
 * No Word, uma imagem posicionada dentro de uma célula de tabela não sai dela.
 * Depois do layout, empurra para dentro as que passam da borda da célula.
 */
export function keepDrawingsInCells(root: Document) {
  for (const img of Array.from(root.images)) {
    const box = img.parentElement;
    const cell = box?.closest("td, th");
    if (!box || !cell || box.style.position !== "absolute") continue;
    const c = cell.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    const dy = r.bottom > c.bottom ? Math.max(c.top - r.top, c.bottom - r.bottom) : 0;
    const dx = r.right > c.right ? Math.max(c.left - r.left, c.right - r.right) : 0;
    if (dy) box.style.top = `${box.offsetTop + dy}px`;
    if (dx) box.style.left = `${box.offsetLeft + dx}px`;
  }
}
