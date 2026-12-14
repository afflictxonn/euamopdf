import type { CSSProperties } from "react";
import type { PdfPage } from "@/lib/pdf";

/** Props para um <img> que mostra a página. */
export function pageImageProps(page: PdfPage, style: CSSProperties = {}) {
  return { src: page.dataUrl, style };
}
