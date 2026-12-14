// Grava as marcações de uma página como anotações do PDF (pelo MuPDF) e
// devolve a página atualizada, com nova origem e nova imagem.
import { addSource, renderPdfPage, type PdfPage } from "@/lib/pdf";
import { annotatePage } from "@/lib/text-edit/client";
import type { Markup } from "./types";

export async function applyMarkups(
  page: PdfPage,
  source: { docId: string; index: number },
  markups: Markup[],
  /** Troca as marcações do app que já estavam na página pelas de `markups`. */
  replace: boolean,
): Promise<PdfPage> {
  const bytes = await annotatePage(source.docId, source.index, markups, replace);
  const docId = addSource(bytes);
  const rendered = await renderPdfPage(bytes, 0);
  return { ...page, ...rendered, source: { docId, index: 0 } };
}
