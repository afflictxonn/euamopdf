// Ponte com o worker do MuPDF. O worker (e o WebAssembly) só é carregado na
// primeira vez que a edição de texto é usada.
import { getSourceBytes } from "@/lib/pdf";
import type { WorkerRequest, WorkerResponse } from "./mupdf.worker";
import type { Markup, Point, Quad, PageMarkups } from "@/lib/markup/types";
import type { PageText, Rect } from "./types";

export class TextEditError extends Error {
  code: "password" | "missing" | "failed";
  constructor(message: string, code: TextEditError["code"]) {
    super(message);
    this.code = code;
  }
}

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
/** Documentos que o worker já tem abertos. */
const loaded = new Set<string>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./mupdf.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const call = pending.get(res.id);
      if (!call) return;
      pending.delete(res.id);
      if (res.ok) call.resolve(res.result);
      else call.reject(new TextEditError(res.error, res.code ?? "failed"));
    };
    worker.onerror = (event) => {
      // Falha ao carregar o worker/WebAssembly: rejeita tudo e recomeça na próxima.
      for (const call of pending.values())
        call.reject(new TextEditError(event.message || "Falha no editor de texto", "failed"));
      pending.clear();
      loaded.clear();
      worker?.terminate();
      worker = undefined;
    };
  }
  return worker;
}

type Request = WorkerRequest extends infer R
  ? R extends unknown
    ? Omit<R, "id" | "bytes">
    : never
  : never;

function send<T>(req: Request): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  let bytes: Uint8Array | undefined;
  if (!loaded.has(req.docId)) {
    bytes = getSourceBytes(req.docId);
    if (!bytes) return Promise.reject(new TextEditError("Origem não encontrada", "missing"));
    loaded.add(req.docId);
  }
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: resolve as (v: unknown) => void,
      reject: (error) => {
        // Se o documento não abriu, tenta mandar de novo na próxima vez.
        loaded.delete(req.docId);
        reject(error);
      },
    });
    // Manda uma cópia: o original continua guardado para a exportação.
    w.postMessage({ ...req, id, ...(bytes ? { bytes: bytes.slice() } : {}) });
  });
}

export function extractText(docId: string, index: number) {
  return send<PageText>({ op: "extract", docId, index });
}

/** Áreas do texto entre os pontos a e b (como uma seleção com o mouse). */
export function selectText(docId: string, index: number, a: Point, b: Point) {
  return send<Quad[]>({ op: "select", docId, index, a, b });
}

/**
 * PDF de uma página: a página `index` com as marcações como anotações.
 * Com `replace`, as marcações do app que já estavam na página saem antes.
 */
export function annotatePage(docId: string, index: number, markups: Markup[], replace: boolean) {
  return send<Uint8Array>({ op: "annotate", docId, index, markups, replace });
}

/** Marcações do app já gravadas na página, para editar de novo. */
export function readMarkups(docId: string, index: number) {
  return send<PageMarkups>({ op: "markups", docId, index });
}

/** PDF de uma página: a página `index` sem o texto das áreas dadas. */
export function redactPage(docId: string, index: number, rects: Rect[]) {
  return send<Uint8Array>({ op: "redact", docId, index, rects });
}
