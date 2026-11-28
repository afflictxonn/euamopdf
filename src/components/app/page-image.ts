import type { CSSProperties } from "react";
import type { PdfPage } from "@/lib/pdf";

/**
 * Props para um <img> que mostra a página com suas anotações. Com anotação,
 * a imagem exibida é a camada (PNG transparente) e a página vira o fundo do
 * próprio elemento — as duas têm o mesmo tamanho, então ficam alinhadas em
 * qualquer escala ou rotação.
 */
export function pageImageProps(page: PdfPage, style: CSSProperties = {}) {
  if (!page.overlay) return { src: page.dataUrl, style };
  return {
    src: page.overlay,
    style: {
      ...style,
      backgroundColor: "#fff",
      backgroundImage: `url(${page.dataUrl})`,
      backgroundSize: "100% 100%",
    },
  };
}
