// Quadro de uma página nos visualizadores: a imagem renderizada e, por cima,
// o conteúdo em pontos do PDF (`children`), já com zoom e giro aplicados.
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import type { PdfPage } from "@/lib/pdf";
import { frameSize, innerTransform } from "@/lib/page-geometry";
import { pageImageProps } from "@/components/app/page-image";

type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  page: PdfPage;
  number: number;
  scale: number;
  /** Conteúdo em pontos da página (caixas, marcações...). */
  children?: ReactNode;
  /** Avisos sobre a página, fora do giro (em px da tela). */
  badges?: ReactNode;
};

export const PageFrame = forwardRef<HTMLDivElement, Props>(function PageFrame(
  { page, number, scale, children, badges, className = "", style, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      data-page-number={number}
      className={`relative shrink-0 bg-white shadow-lg ring-1 ring-black/10 ${className}`}
      style={{ ...frameSize(page, scale), ...style }}
      {...rest}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{ width: page.width, height: page.height, transform: innerTransform(page, scale) }}
      >
        <img
          {...pageImageProps(page)}
          alt={`Página ${number}`}
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full select-none"
        />
        {children}
      </div>
      {badges}
      <span className="pointer-events-none absolute -bottom-6 left-1/2 -translate-x-1/2 text-[11px] font-semibold text-muted-foreground">
        {number}
      </span>
    </div>
  );
});
