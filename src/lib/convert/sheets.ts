// Planilhas: CSV e XLSX (Excel). Lê valores (com datas e porcentagens já
// formatadas), escreve CSV/XLSX e monta tabelas para PDF/Word/HTML.
import { A4_LANDSCAPE, A4_PAGE, type Block, type Doc } from "./model";
import { attr, decodeUtf8, escapeXml as x, kid, kids, parseXml, UserError } from "./util";

export type Sheet = { name: string; rows: string[][] };

// ---------------------------------------------------------------- CSV

export function detectDelimiter(text: string) {
  const sample = text.split(/\r?\n/).slice(0, 10).join("\n");
  const counts = [";", ",", "\t", "|"].map((d) => ({ d, n: sample.split(d).length - 1 }));
  return counts.sort((a, b) => b.n - a.n)[0]!.n > 0 ? counts[0]!.d : ",";
}

export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return trimSheet(rows);
}

export function writeCsv(rows: string[][], delimiter: string) {
  const needsQuotes = new RegExp(`["\\r\\n${delimiter === "\t" ? "\\t" : delimiter}]`);
  return rows
    .map((row) =>
      row
        .map((v) => (needsQuotes.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
        .join(delimiter),
    )
    .join("\r\n");
}

/** Tira linhas e colunas vazias do fim. */
function trimSheet(rows: string[][]) {
  while (rows.length && rows[rows.length - 1]!.every((v) => !v.trim())) rows.pop();
  const width = rows.reduce((max, row) => {
    let w = row.length;
    while (w && !row[w - 1]!.trim()) w -= 1;
    return Math.max(max, w);
  }, 0);
  return rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ""));
}

// ---------------------------------------------------------------- XLSX (leitura)

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
const TIME_FORMATS = new Set([18, 19, 20, 21, 45, 46, 47]);
const PERCENT_FORMATS = new Set([9, 10]);

type CellKind = "date" | "datetime" | "time" | "percent" | "number";

function formatKind(id: number, code: string | undefined): CellKind {
  if (DATE_FORMATS.has(id)) return id === 22 ? "datetime" : "date";
  if (TIME_FORMATS.has(id)) return "time";
  if (PERCENT_FORMATS.has(id)) return "percent";
  if (!code) return "number";
  // Ignora textos entre aspas, cores/condições entre colchetes e escapes.
  const clean = code.replace(/"[^"]*"|\\.|\[(?!h\]|m\]|s\])[^\]]*\]/gi, "").toLowerCase();
  if (clean.includes("%")) return "percent";
  const hasDate = /[dy]/.test(clean) || /m{3,}/.test(clean);
  const hasTime = /[hs]/.test(clean);
  if (hasDate && hasTime) return "datetime";
  if (hasDate) return "date";
  if (hasTime) return "time";
  return "number";
}

function formatNumber(value: number, decimalComma: boolean) {
  const text = String(Number(value.toPrecision(15)));
  return decimalComma ? text.replace(".", ",") : text;
}

function formatSerial(serial: number, kind: CellKind, date1904: boolean) {
  const ms = Math.round((serial + (date1904 ? 1462 : 0)) * 86400000) + Date.UTC(1899, 11, 30);
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const seconds = d.getUTCSeconds();
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${seconds ? `:${pad(seconds)}` : ""}`;
  if (kind === "time") return time;
  if (kind === "datetime") return `${date} ${time}`;
  return date;
}

function columnIndex(ref: string) {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A";
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function richText(el: Element | undefined) {
  if (!el) return "";
  // <si>/<is>: texto simples (<t>) ou trechos formatados (<r><t>); ignora a fonética (<rPh>).
  const direct = kid(el, "t");
  if (direct) return direct.textContent ?? "";
  return kids(el, "r")
    .map((r) => kid(r, "t")?.textContent ?? "")
    .join("");
}

export async function readXlsx(bytes: Uint8Array, decimalComma: boolean): Promise<Sheet[]> {
  const { unzipSync } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new UserError(
      "O arquivo não é um .xlsx válido (planilhas .xls antigas não são suportadas).",
    );
  }
  const xml = (path: string) => (files[path] ? parseXml(decodeUtf8(files[path]!)) : undefined);
  const workbook = xml("xl/workbook.xml");
  if (!workbook) throw new UserError("Planilha do Excel não encontrada no arquivo.");
  const date1904 = ["1", "true"].includes(
    attr(kid(workbook.documentElement, "workbookPr"), "date1904") ?? "",
  );

  const rels = new Map<string, string>();
  for (const rel of kids(xml("xl/_rels/workbook.xml.rels")?.documentElement, "Relationship")) {
    const target = attr(rel, "Target") ?? "";
    rels.set(attr(rel, "Id") ?? "", target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  }

  const shared = kids(xml("xl/sharedStrings.xml")?.documentElement, "si").map(richText);

  const styles = xml("xl/styles.xml")?.documentElement;
  const customFormats = new Map<number, string>();
  for (const fmt of kids(kid(styles, "numFmts"), "numFmt")) {
    customFormats.set(Number(attr(fmt, "numFmtId")), attr(fmt, "formatCode") ?? "");
  }
  const cellKinds = kids(kid(styles, "cellXfs"), "xf").map((xf) => {
    const id = Number(attr(xf, "numFmtId") ?? 0);
    return formatKind(id, customFormats.get(id));
  });

  const sheets: Sheet[] = [];
  for (const sheetEl of kids(kid(workbook.documentElement, "sheets"), "sheet")) {
    if (attr(sheetEl, "state") === "hidden" || attr(sheetEl, "state") === "veryHidden") continue;
    const path = rels.get(attr(sheetEl, "id") ?? "");
    const doc = path ? xml(path) : undefined;
    if (!doc) continue;
    const rows: string[][] = [];
    for (const rowEl of kids(kid(doc.documentElement, "sheetData"), "row")) {
      const rowIndex = Number(attr(rowEl, "r") ?? rows.length + 1) - 1;
      const row: string[] = (rows[rowIndex] = rows[rowIndex] ?? []);
      let next = 0;
      for (const c of kids(rowEl, "c")) {
        const ref = attr(c, "r");
        const col = ref ? columnIndex(ref) : next;
        next = col + 1;
        const type = attr(c, "t") ?? "n";
        const v = kid(c, "v")?.textContent ?? "";
        let value = "";
        if (type === "s") value = shared[Number(v)] ?? "";
        else if (type === "inlineStr") value = richText(kid(c, "is"));
        else if (type === "str" || type === "e") value = v;
        else if (type === "b") value = v === "1" ? "VERDADEIRO" : "FALSO";
        else if (type === "d") value = v;
        else if (v !== "") {
          const n = Number(v);
          const kind = cellKinds[Number(attr(c, "s") ?? 0)] ?? "number";
          if (!Number.isFinite(n)) value = v;
          else if (kind === "percent") value = `${formatNumber(n * 100, decimalComma)}%`;
          else if (kind !== "number") value = formatSerial(n, kind, date1904);
          else value = formatNumber(n, decimalComma);
        }
        row[col] = value;
      }
    }
    const dense = Array.from(rows, (row) => Array.from(row ?? [], (v) => v ?? ""));
    sheets.push({
      name: attr(sheetEl, "name") ?? `Planilha${sheets.length + 1}`,
      rows: trimSheet(dense),
    });
  }
  return sheets;
}

// ---------------------------------------------------------------- XLSX (escrita)

function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Converte texto em número quando é um número "de verdade" (sem zeros à esquerda). */
function asNumber(value: string, decimalComma: boolean) {
  const v = value.trim();
  if (!v || v.length > 15 || /^-?0\d/.test(v)) return undefined;
  if (decimalComma) {
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(v)) return undefined;
    return Number(v.replace(/\./g, "").replace(",", "."));
  }
  if (!/^-?\d+(\.\d+)?$/.test(v)) return undefined;
  return Number(v);
}

export async function writeXlsx(sheets: Sheet[], decimalComma: boolean): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import("fflate");
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const used = new Set<string>();
  const names = sheets.map((sheet, i) => {
    let name =
      sheet.name
        .replace(/[\\/?*[\]:]/g, " ")
        .trim()
        .slice(0, 31) || `Planilha${i + 1}`;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${name.slice(0, 27)} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });

  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sheet, index) => {
    const widths: number[] = [];
    const rows = sheet.rows
      .map((row, r) => {
        const cells = row
          .map((value, c) => {
            widths[c] = Math.max(widths[c] ?? 8, Math.min(60, value.length + 2));
            if (value === "") return "";
            const ref = `${columnName(c)}${r + 1}`;
            const style = r === 0 ? ' s="1"' : "";
            const n = r === 0 ? undefined : asNumber(value, decimalComma);
            return n !== undefined
              ? `<c r="${ref}"${style}><v>${n}</v></c>`
              : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${x(value)}</t></is></c>`;
          })
          .join("");
        return `<row r="${r + 1}">${cells}</row>`;
      })
      .join("");
    const cols = widths.length
      ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
      : "";
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(
      `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetViews><sheetView workbookViewId="0"${index === 0 ? ' tabSelected="1"' : ""}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
        `${cols}<sheetData>${rows}</sheetData></worksheet>`,
    );
  });

  files["[Content_Types].xml"] = strToU8(
    `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      `</Types>`,
  );
  files["_rels/.rels"] = strToU8(
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );
  files["xl/workbook.xml"] = strToU8(
    `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${names.map((name, i) => `<sheet name="${x(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`,
  );
  // Estilo 1: negrito com fundo cinza (linha de cabeçalho).
  files["xl/styles.xml"] = strToU8(
    `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFF0F0F0"/><bgColor indexed="64"/></patternFill></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`,
  );
  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------- Planilha → documento

export function sheetsToDoc(sheets: Sheet[], title?: string): Doc {
  const blocks: Block[] = [];
  let maxColumns = 0;
  let wide = false;
  sheets.forEach((sheet, index) => {
    if (index > 0) blocks.push({ kind: "pageBreak" });
    if (sheets.length > 1)
      blocks.push({ kind: "paragraph", heading: 2, runs: [{ text: sheet.name }] });
    if (!sheet.rows.length) {
      blocks.push({ kind: "paragraph", runs: [{ text: "(planilha vazia)", italic: true }] });
      return;
    }
    const columns = sheet.rows[0]!.length;
    maxColumns = Math.max(maxColumns, columns);
    // Largura proporcional ao conteúdo (limitada para nenhuma coluna dominar).
    const widths = Array.from({ length: columns }, (_, c) =>
      Math.min(40, Math.max(4, ...sheet.rows.slice(0, 500).map((row) => (row[c] ?? "").length))),
    );
    const totalChars = widths.reduce((a, b) => a + b, 0);
    if (columns > 6 || totalChars > 90) wide = true;
    const fontSize = columns <= 6 ? 10 : columns <= 10 ? 8.5 : columns <= 16 ? 7 : 6;
    blocks.push({
      kind: "table",
      header: true,
      widths,
      fontSize,
      rows: sheet.rows.map((row) =>
        row.map((value) => ({
          blocks: [{ kind: "paragraph" as const, runs: value ? [{ text: value }] : [] }],
        })),
      ),
    });
  });
  const base = wide || maxColumns > 6 ? A4_LANDSCAPE : A4_PAGE;
  const margin = { top: 36, right: 36, bottom: 36, left: 36 };
  return { title, blocks, page: { ...base, margin } };
}
