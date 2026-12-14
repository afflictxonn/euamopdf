// Conversor de arquivos: decide o caminho de cada conversão. Tudo roda no
// navegador; os módulos de cada formato são carregados só quando usados.
import { PasswordCancelledError } from "@/lib/pdf";
import type { Doc } from "./model";
import type { PageSize } from "./images";
import { baseName, decodeText, encodeText, imageMimeFromName, UserError } from "./util";

export type SourceKind = "pdf" | "docx" | "txt" | "md" | "html" | "image" | "csv" | "xlsx";
export type Target =
  "pdf" | "docx" | "txt" | "md" | "html" | "jpg" | "png" | "webp" | "csv" | "xlsx";

export const TARGET_INFO: Record<
  Target,
  { label: string; ext: string; mime: string; description: string }
> = {
  pdf: {
    label: "PDF",
    ext: "pdf",
    mime: "application/pdf",
    description: "Documento para compartilhar e imprimir",
  },
  docx: {
    label: "Word",
    ext: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    description: "Documento editável (.docx)",
  },
  txt: {
    label: "Texto",
    ext: "txt",
    mime: "text/plain;charset=utf-8",
    description: "Somente o texto (.txt)",
  },
  md: {
    label: "Markdown",
    ext: "md",
    mime: "text/markdown;charset=utf-8",
    description: "Texto com formatação simples (.md)",
  },
  html: {
    label: "HTML",
    ext: "html",
    mime: "text/html;charset=utf-8",
    description: "Página para abrir no navegador",
  },
  jpg: {
    label: "JPG",
    ext: "jpg",
    mime: "image/jpeg",
    description: "Imagem leve, ideal para fotos",
  },
  png: {
    label: "PNG",
    ext: "png",
    mime: "image/png",
    description: "Imagem sem perda, com transparência",
  },
  webp: {
    label: "WebP",
    ext: "webp",
    mime: "image/webp",
    description: "Imagem moderna e leve para a web",
  },
  csv: {
    label: "CSV",
    ext: "csv",
    mime: "text/csv;charset=utf-8",
    description: "Tabela em texto (uma por aba)",
  },
  xlsx: {
    label: "Excel",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    description: "Planilha do Excel (.xlsx)",
  },
};

export const SOURCE_LABEL: Record<SourceKind, string> = {
  pdf: "PDF",
  docx: "Word",
  txt: "Texto",
  md: "Markdown",
  html: "HTML",
  image: "Imagem",
  csv: "CSV",
  xlsx: "Excel",
};

/** Saídas possíveis para cada tipo de arquivo de entrada. */
export const TARGETS: Record<SourceKind, Target[]> = {
  pdf: ["docx", "jpg", "png", "txt", "html", "md"],
  docx: ["pdf", "txt", "html", "md"],
  txt: ["pdf", "docx", "html"],
  md: ["pdf", "docx", "html", "txt"],
  html: ["pdf", "docx", "md", "txt"],
  image: ["pdf", "jpg", "png", "webp", "docx"],
  csv: ["xlsx", "pdf", "docx", "html"],
  xlsx: ["csv", "pdf", "docx", "html"],
};

export const ACCEPTED_CONVERT_FILES = [
  ".pdf",
  ".docx",
  ".txt",
  ".md",
  ".markdown",
  ".html",
  ".htm",
  ".csv",
  ".xlsx",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".bmp",
  ".avif",
  ".svg",
  ".heic",
  ".heif",
].join(",");

export function detectKind(file: File): SourceKind | undefined {
  const name = file.name.toLowerCase();
  const ext = name.split(".").pop() ?? "";
  if (ext === "pdf" || file.type === "application/pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "xlsx") return "xlsx";
  if (ext === "csv" || file.type === "text/csv") return "csv";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "html" || ext === "htm" || file.type === "text/html") return "html";
  if (ext === "txt" || file.type === "text/plain") return "txt";
  if (imageMimeFromName(name) || file.type.startsWith("image/")) return "image";
  return undefined;
}

export type ConvertOptions = {
  /** Resolução de PDF → imagem. */
  dpi: number;
  /** Qualidade de JPG/WebP (0 a 1). */
  quality: number;
  /** Imagem → PDF: página do tamanho da imagem ou A4. */
  pageSize: PageSize;
  /** PDF → Word/HTML: texto editável ou páginas como imagem. */
  pdfMode: "text" | "images";
  /** Word → PDF: páginas iguais às do Word ou só o texto (arquivo leve). */
  docxMode: "layout" | "text";
  /** Separador do CSV gerado (";" abre direto no Excel em português). */
  csvDelimiter: ";" | ",";
  /** Juntar vários arquivos num único PDF. */
  mergePdf: boolean;
};

export const DEFAULT_CONVERT_OPTIONS: ConvertOptions = {
  dpi: 150,
  quality: 0.9,
  pageSize: "a4",
  pdfMode: "text",
  docxMode: "layout",
  csvDelimiter: ";",
  mergePdf: false,
};

export type OutputFile = { name: string; data: Uint8Array; mime: string };

type Progress = (message: string) => void;

async function readSheets(bytes: Uint8Array, kind: "csv" | "xlsx", decimalComma: boolean) {
  const sheets = await import("./sheets");
  if (kind === "xlsx") return sheets.readXlsx(bytes, decimalComma);
  return [{ name: "Planilha1", rows: sheets.parseCsv(decodeText(bytes)) }];
}

async function readDoc(
  file: File,
  bytes: Uint8Array,
  kind: SourceKind,
  options: ConvertOptions,
  onProgress: Progress,
): Promise<Doc> {
  const title = baseName(file.name);
  switch (kind) {
    case "docx":
      return { title, ...(await (await import("./read-docx")).readDocx(bytes)) };
    case "pdf":
      return {
        title,
        ...(await (
          await import("./read-pdf")
        ).pdfToDoc(bytes, file.name, { mode: options.pdfMode, imageFallback: true }, onProgress)),
      };
    case "txt":
      return (await import("./text-formats")).textToDoc(decodeText(bytes), title);
    case "md":
      return (await import("./text-formats")).markdownToDoc(decodeText(bytes), title);
    case "html":
      return (await import("./text-formats")).htmlToDoc(decodeText(bytes), title);
    case "csv":
    case "xlsx": {
      // Números do Excel aparecem no padrão brasileiro (vírgula decimal).
      const sheets = await readSheets(bytes, kind, true);
      return (await import("./sheets")).sheetsToDoc(sheets, title);
    }
    case "image": {
      const { toPngOrJpeg } = await import("./util");
      const img = await toPngOrJpeg(bytes, file.type || imageMimeFromName(file.name) || "");
      if (!img) throw new UserError("Não foi possível abrir a imagem.");
      return {
        title,
        blocks: [
          {
            kind: "image",
            data: img.data,
            mime: img.mime,
            width: img.width * 0.75,
            height: img.height * 0.75,
          },
        ],
      };
    }
  }
}

async function writeDoc(doc: Doc, target: Target): Promise<Uint8Array> {
  switch (target) {
    case "pdf":
      return (await import("./write-pdf")).docToPdf(doc);
    case "docx":
      return (await import("./write-docx")).docToDocx(doc);
    case "txt":
      return encodeText((await import("./model")).docToText(doc), true);
    case "md":
      return encodeText((await import("./text-formats")).docToMarkdown(doc));
    case "html":
      return encodeText((await import("./text-formats")).docToHtml(doc));
    default:
      throw new Error(`Saída ${target} não é um documento`);
  }
}

/** Converte um arquivo. Pode gerar vários arquivos (ex.: uma imagem por página). */
export async function convertFile(
  file: File,
  target: Target,
  options: ConvertOptions,
  onProgress: Progress,
): Promise<OutputFile[]> {
  const kind = detectKind(file);
  if (!kind || !TARGETS[kind].includes(target))
    throw new UserError("Conversão não suportada para este arquivo.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = baseName(file.name);
  const info = TARGET_INFO[target];
  const single = (data: Uint8Array): OutputFile[] => [
    { name: `${base}.${info.ext}`, data, mime: info.mime },
  ];

  if (kind === "pdf" && (target === "jpg" || target === "png")) {
    const { pdfToImages } = await import("./read-pdf");
    const pages = await pdfToImages(
      bytes,
      file.name,
      { format: target, dpi: options.dpi },
      onProgress,
    );
    if (pages.length === 1) return single(pages[0]!);
    const pad = String(pages.length).length;
    return pages.map((data, i) => ({
      name: `${base}-pagina-${String(i + 1).padStart(Math.max(2, pad), "0")}.${info.ext}`,
      data,
      mime: info.mime,
    }));
  }

  if (kind === "image" && target !== "docx") {
    const images = await import("./images");
    const mime = file.type || imageMimeFromName(file.name) || "";
    if (target === "pdf")
      return single(
        await images.imagesToPdf([{ bytes, mime, name: file.name }], options.pageSize, onProgress),
      );
    return single(
      await images.convertImage(bytes, mime, target as "jpg" | "png" | "webp", options.quality),
    );
  }

  if ((kind === "csv" || kind === "xlsx") && (target === "csv" || target === "xlsx")) {
    const sheetsLib = await import("./sheets");
    const decimalComma = options.csvDelimiter === ";";
    if (target === "xlsx") {
      // CSV → Excel: números no padrão do separador do arquivo (";" = vírgula decimal).
      const text = decodeText(bytes);
      const delimiter = sheetsLib.detectDelimiter(text);
      const rows = sheetsLib.parseCsv(text, delimiter);
      return single(
        await sheetsLib.writeXlsx([{ name: base.slice(0, 31), rows }], delimiter === ";"),
      );
    }
    const sheets = await readSheets(bytes, kind, decimalComma);
    if (!sheets.length) throw new UserError("A planilha não tem abas visíveis.");
    const toCsv = (rows: string[][]) =>
      encodeText(sheetsLib.writeCsv(rows, options.csvDelimiter), true);
    if (sheets.length === 1) return single(toCsv(sheets[0]!.rows));
    return sheets.map((sheet) => ({
      name: `${base}-${sheet.name.replace(/[\\/:*?"<>|]+/g, "-")}.csv`,
      data: toCsv(sheet.rows),
      mime: info.mime,
    }));
  }

  if (kind === "docx" && target === "pdf" && options.docxMode === "layout") {
    try {
      return single(await (await import("./docx-layout")).docxToPdfLayout(bytes, base, onProgress));
    } catch (error) {
      // Sem a renderização fiel (navegador sem suporte, arquivo estranho):
      // cai para a conversão só com o texto e a formatação básica.
      console.warn("Conversão fiel do Word falhou; usando a simplificada.", error);
    }
  }

  onProgress("Lendo o arquivo...");
  const doc = await readDoc(file, bytes, kind, options, onProgress);
  onProgress(`Gerando ${info.label}...`);
  return single(await writeDoc(doc, target));
}

export type ConvertResult = {
  outputs: OutputFile[];
  failures: { name: string; reason: string }[];
};

/** Junta PDFs na ordem dada (para "um único PDF"). */
async function mergePdfs(files: OutputFile[], name: string): Promise<OutputFile> {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  for (const file of files) {
    const src = await lib.PDFDocument.load(file.data);
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  return { name, data: await out.save(), mime: TARGET_INFO.pdf.mime };
}

/** Evita dois arquivos com o mesmo nome (o .zip sobrescreveria um deles). */
function uniqueNames(files: OutputFile[]) {
  const seen = new Map<string, number>();
  return files.map((file) => {
    const key = file.name.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (!count) return file;
    const dot = file.name.lastIndexOf(".");
    return { ...file, name: `${file.name.slice(0, dot)} (${count + 1})${file.name.slice(dot)}` };
  });
}

export async function convertFiles(
  files: File[],
  target: Target,
  options: ConvertOptions,
  onProgress: Progress,
): Promise<ConvertResult> {
  const outputs: OutputFile[] = [];
  const failures: ConvertResult["failures"] = [];
  const compatible = files.filter((file) => {
    const kind = detectKind(file);
    return kind && TARGETS[kind].includes(target);
  });

  // Várias imagens → um PDF: caminho direto, sem um PDF intermediário por imagem.
  if (
    target === "pdf" &&
    options.mergePdf &&
    compatible.length > 1 &&
    compatible.every((f) => detectKind(f) === "image")
  ) {
    const { imagesToPdf } = await import("./images");
    const images = await Promise.all(
      compatible.map(async (file) => ({
        bytes: new Uint8Array(await file.arrayBuffer()),
        mime: file.type || imageMimeFromName(file.name) || "",
        name: file.name,
      })),
    );
    try {
      const data = await imagesToPdf(images, options.pageSize, onProgress);
      return {
        outputs: [
          { name: `${baseName(compatible[0]!.name)}.pdf`, data, mime: TARGET_INFO.pdf.mime },
        ],
        failures,
      };
    } catch (error) {
      return { outputs, failures: [{ name: "Imagens", reason: errorMessage(error) }] };
    }
  }

  for (const [index, file] of compatible.entries()) {
    const prefix =
      compatible.length > 1 ? `(${index + 1}/${compatible.length}) ${file.name}: ` : "";
    try {
      outputs.push(
        ...(await convertFile(file, target, options, (message) => onProgress(prefix + message))),
      );
    } catch (error) {
      console.error(error);
      failures.push({ name: file.name, reason: errorMessage(error) });
    }
  }

  if (target === "pdf" && options.mergePdf && outputs.length > 1) {
    onProgress("Juntando os PDFs...");
    return {
      outputs: [await mergePdfs(outputs, `${baseName(compatible[0]!.name)}-unido.pdf`)],
      failures,
    };
  }
  return { outputs: uniqueNames(outputs), failures };
}

function errorMessage(error: unknown) {
  if (error instanceof PasswordCancelledError) return "PDF protegido: a senha não foi informada.";
  if (error instanceof UserError) return error.message;
  return "Não foi possível converter este arquivo.";
}

/** Empacota vários arquivos num .zip. */
export async function zipOutputs(files: OutputFile[]) {
  const { zipSync } = await import("fflate");
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const file of files) {
    // Imagens, PDFs e arquivos Office já são comprimidos.
    const compressed = /^(image\/|application\/(pdf|vnd\.openxml))/.test(file.mime);
    entries[file.name] = [file.data, { level: compressed ? 0 : 6 }];
  }
  return zipSync(entries);
}
