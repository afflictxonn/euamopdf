// Geometria das páginas nos visualizadores (Editar texto, Marcar). Dentro do
// quadro, 1 px de CSS = 1 ponto do PDF; o zoom e o giro feito no app são um
// transform. Estas funções levam pontos da tela para pontos da página.
import type { PdfPage } from "@/lib/pdf";

export type PagePoint = { x: number; y: number };

/** Ponto do ponteiro (px na tela) → pontos da página, desfazendo zoom e giro. */
export function clientToPage(
  e: { clientX: number; clientY: number },
  outer: HTMLElement,
  page: PdfPage,
  scale: number,
): PagePoint {
  const rect = outer.getBoundingClientRect();
  const u = (e.clientX - rect.left) / scale;
  const v = (e.clientY - rect.top) / scale;
  const { width: W, height: H } = page;
  switch (page.rotation) {
    case 90:
      return { x: v, y: H - u };
    case 180:
      return { x: W - u, y: H - v };
    case 270:
      return { x: W - v, y: u };
    default:
      return { x: u, y: v };
  }
}

/** Deslocamento na tela (já em pontos) → deslocamento na página (só o giro). */
export function deltaToPage(du: number, dv: number, rotation: number) {
  switch (rotation) {
    case 90:
      return { dx: dv, dy: -du };
    case 180:
      return { dx: -du, dy: -dv };
    case 270:
      return { dx: -dv, dy: du };
    default:
      return { dx: du, dy: dv };
  }
}

/** Transform do conteúdo da página (em pontos) para o quadro na tela. */
export function innerTransform(page: PdfPage, scale: number) {
  const { width: W, height: H } = page;
  const s = `scale(${scale})`;
  switch (page.rotation) {
    case 90:
      return `translate(${H * scale}px, 0) rotate(90deg) ${s}`;
    case 180:
      return `translate(${W * scale}px, ${H * scale}px) rotate(180deg) ${s}`;
    case 270:
      return `translate(0, ${W * scale}px) rotate(270deg) ${s}`;
    default:
      return s;
  }
}

/** Tamanho do quadro na tela, em px. */
export function frameSize(page: PdfPage, scale: number) {
  const sideways = page.rotation % 180 !== 0;
  return {
    width: (sideways ? page.height : page.width) * scale,
    height: (sideways ? page.width : page.height) * scale,
  };
}
