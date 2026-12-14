// Origem em PDF de uma página. Páginas de imagem não têm PDF de origem: para
// editar texto ou marcar, elas viram um PDF de uma página (guardado aqui para
// não refazer a cada uso).
import { addSource, imagePageToPdf, type PdfPage } from "@/lib/pdf";

const fromImages = new Map<string, Promise<{ docId: string; index: number }>>();

export function ensurePdfSource(page: PdfPage): Promise<{ docId: string; index: number }> {
  if (page.source) return Promise.resolve(page.source);
  let source = fromImages.get(page.dataUrl);
  if (!source) {
    source = imagePageToPdf(page).then((bytes) => ({ docId: addSource(bytes), index: 0 }));
    // Se falhar, tenta de novo na próxima vez.
    source.catch(() => fromImages.delete(page.dataUrl));
    fromImages.set(page.dataUrl, source);
  }
  return source;
}
