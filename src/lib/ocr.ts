// OCR (reconhecimento de texto) para páginas escaneadas, com o Tesseract
// rodando no navegador. Os arquivos (worker, motor e idioma português) vêm do
// próprio site — veja o plugin "ocr-assets" no vite.config.ts.
// O resultado são as palavras com suas caixas, em pontos da página; a seleção
// entre dois pontos funciona como a do texto de verdade do PDF.
import type { Worker as TesseractWorker } from "tesseract.js";
import { loadImage, type PdfPage } from "@/lib/pdf";
import type { Point, Quad } from "@/lib/markup/types";

export type OcrWord = { text: string; box: [number, number, number, number]; line: number };
export type OcrResult = { words: OcrWord[] };

declare global {
  interface ImportMetaEnv {
    readonly VITE_OCR_DIR: string;
  }
}

let worker: Promise<TesseractWorker> | null = null;
let onProgress: ((progress: number) => void) | null = null;
const cache = new Map<string, Promise<OcrResult>>();

function getWorker() {
  worker ??= (async () => {
    const { createWorker, OEM } = await import("tesseract.js");
    const dir = new URL(`${import.meta.env.BASE_URL}${import.meta.env.VITE_OCR_DIR}`, location.href)
      .href;
    return createWorker("por", OEM.LSTM_ONLY, {
      workerPath: `${dir}worker.min.js`,
      corePath: dir,
      langPath: dir.replace(/\/$/, ""),
      gzip: true,
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => {
        // Baixar o idioma e o motor conta como a primeira parte do progresso.
        const share = m.status === "recognizing text" ? 0.3 + m.progress * 0.7 : m.progress * 0.3;
        onProgress?.(share);
      },
    });
  })();
  // Se falhar (ex.: sem internet na primeira vez), tenta de novo depois.
  worker.catch(() => {
    worker = null;
  });
  return worker;
}

/** Reconhece o texto da página (uma por vez; resultados guardados por imagem). */
export function recognizePage(
  page: PdfPage,
  image: string,
  progress: (value: number) => void,
): Promise<OcrResult> {
  let result = cache.get(image);
  if (!result) {
    result = queue.then(() => run(page, image, progress));
    queue = result.catch(() => undefined);
    result.catch(() => cache.delete(image));
    cache.set(image, result);
  }
  return result;
}

let queue: Promise<unknown> = Promise.resolve();

async function run(page: PdfPage, image: string, progress: (value: number) => void) {
  onProgress = progress;
  try {
    const tesseract = await getWorker();
    const img = await loadImage(image);
    const k = page.width / img.naturalWidth;
    const { data } = await tesseract.recognize(image, {}, { blocks: true, text: false });
    const words: OcrWord[] = [];
    let line = 0;
    for (const block of data.blocks ?? [])
      for (const paragraph of block.paragraphs)
        for (const l of paragraph.lines) {
          line += 1;
          for (const word of l.words) {
            if (!word.text.trim() || word.confidence < 20) continue;
            const { x0, y0, x1, y1 } = word.bbox;
            words.push({ text: word.text, box: [x0 * k, y0 * k, x1 * k, y1 * k], line });
          }
        }
    progress(1);
    return { words };
  } finally {
    onProgress = null;
  }
}

/** Distância do ponto até a caixa (0 dentro dela); conta mais na vertical. */
function distance([x, y]: Point, [x0, y0, x1, y1]: OcrWord["box"]) {
  const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
  const dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
  return dx + dy * 3;
}

function nearest(words: OcrWord[], p: Point) {
  let best = 0;
  let bestDist = Infinity;
  words.forEach((word, i) => {
    const d = distance(p, word.box);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return { index: best, dist: bestDist };
}

/** Áreas das palavras entre os pontos a e b, em ordem de leitura (uma por linha). */
export function selectOcr({ words }: OcrResult, a: Point, b: Point): Quad[] {
  if (!words.length) return [];
  const start = nearest(words, a);
  const end = nearest(words, b);
  // Longe de qualquer palavra: não seleciona nada.
  if (Math.min(start.dist, end.dist) > 24) return [];
  const from = Math.min(start.index, end.index);
  const to = Math.max(start.index, end.index);
  const lines = new Map<number, [number, number, number, number]>();
  for (const word of words.slice(from, to + 1)) {
    const [x0, y0, x1, y1] = word.box;
    const box = lines.get(word.line);
    lines.set(
      word.line,
      box
        ? [Math.min(box[0], x0), Math.min(box[1], y0), Math.max(box[2], x1), Math.max(box[3], y1)]
        : [x0, y0, x1, y1],
    );
  }
  return [...lines.values()].map(([x0, y0, x1, y1]) => {
    // Um pouco de folga, como a seleção do texto do PDF.
    const pad = (y1 - y0) * 0.15;
    return [x0, y0 - pad, x1, y0 - pad, x0, y1 + pad, x1, y1 + pad] as Quad;
  });
}
