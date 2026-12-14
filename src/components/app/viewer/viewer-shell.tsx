// Estrutura dos visualizadores (Editar texto, Marcar): barra de ferramentas,
// miniaturas à esquerda, páginas grandes no meio e zoom/navegação embaixo.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PdfPage } from "@/lib/pdf";
import { pageImageProps } from "@/components/app/page-image";

const PT_TO_PX = 96 / 72;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;

type Props = {
  pages: PdfPage[];
  toolbar: ReactNode;
  /** Avisos entre a barra e as páginas (erro, dica da ferramenta...). */
  banner?: ReactNode;
  /** Páginas com alterações não salvas (bolinha na miniatura). */
  dirtyPages: Set<string>;
  /** Uma página; `scale` = px na tela por ponto do PDF. */
  renderPage: (page: PdfPage, index: number, scale: number) => ReactNode;
  /** Página mostrada ao abrir. */
  startPageId?: string | undefined;
};

export function ViewerShell({
  pages,
  toolbar,
  banner,
  dirtyPages,
  renderPage,
  startPageId,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scale = zoom * PT_TO_PX;

  const fitWidth = useCallback(() => {
    const box = scrollRef.current;
    if (!box || !pages.length) return;
    const widest = Math.max(...pages.map((p) => (p.rotation % 180 ? p.height : p.width)));
    setZoom(Math.min(1.5, Math.max(ZOOM_MIN, (box.clientWidth - 64) / (widest * PT_TO_PX))));
  }, [pages]);
  const fitted = useRef(false);
  useLayoutEffect(() => {
    if (fitted.current || !pages.length) return;
    fitted.current = true;
    fitWidth();
  }, [fitWidth, pages.length]);

  // Ctrl + rodinha: zoom.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * Math.exp(-e.deltaY * 0.0015))));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  // Página atual: a que ocupa o terço de cima da área visível.
  const onScroll = () => {
    const box = scrollRef.current;
    if (!box) return;
    const mid = box.getBoundingClientRect().top + box.clientHeight / 3;
    let index = 0;
    box.querySelectorAll<HTMLElement>("[data-page-number]").forEach((el, i) => {
      if (el.getBoundingClientRect().top <= mid) index = i;
    });
    setCurrent(index);
  };

  const goTo = useCallback((index: number, behavior: ScrollBehavior = "smooth") => {
    const box = scrollRef.current;
    const el = box?.querySelectorAll<HTMLElement>("[data-page-number]")[index];
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - 24, behavior });
    setCurrent(index);
  }, []);

  // Abre já na página pedida (depois do ajuste de zoom).
  const start = useRef(startPageId);
  useEffect(() => {
    const index = pages.findIndex((p) => p.id === start.current);
    if (index <= 0) return;
    const frame = requestAnimationFrame(() => {
      start.current = undefined;
      goTo(index, "instant");
    });
    return () => cancelAnimationFrame(frame);
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toolbar}
      {banner}
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Páginas"
          className="hidden w-36 shrink-0 space-y-3 overflow-y-auto border-r border-border bg-card p-3 md:block"
        >
          {pages.map((page, index) => (
            <button
              key={page.id}
              type="button"
              onClick={() => goTo(index)}
              className={`block w-full rounded-md p-1.5 text-center transition ${index === current ? "bg-primary/10 ring-2 ring-primary" : "hover:bg-accent"}`}
              aria-current={index === current ? "page" : undefined}
            >
              <span className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded bg-muted">
                <img
                  {...pageImageProps(page, {
                    transform: `rotate(${page.rotation}deg)${page.rotation % 180 ? " scale(0.75)" : ""}`,
                  })}
                  alt=""
                  className="max-h-full max-w-full object-contain shadow-sm"
                />
              </span>
              <span className="mt-1 block text-[11px] font-semibold text-muted-foreground">
                {index + 1}
                {dirtyPages.has(page.id) && (
                  <span className="ml-1 text-primary" title="Alterações não salvas">
                    ●
                  </span>
                )}
              </span>
            </button>
          ))}
        </nav>

        <div className="relative min-w-0 flex-1">
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="h-full overflow-auto bg-muted/60 dark:bg-background"
          >
            <div className="flex min-w-fit flex-col items-center gap-10 px-8 pb-28 pt-8">
              {pages.map((page, index) => renderPage(page, index, scale))}
            </div>
          </div>

          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card/95 px-2 py-1 shadow-lg backdrop-blur">
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              title="Diminuir zoom"
              aria-label="Diminuir zoom"
              onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / 1.2))}
            >
              <Minus />
            </Button>
            <span className="w-12 text-center text-xs font-semibold tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              title="Aumentar zoom"
              aria-label="Aumentar zoom"
              onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * 1.2))}
            >
              <Plus />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              title="Ajustar à largura"
              aria-label="Ajustar à largura"
              onClick={fitWidth}
            >
              <Maximize2 />
            </Button>
            <span className="mx-1 h-5 w-px bg-border" />
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              title="Página anterior"
              aria-label="Página anterior"
              disabled={current === 0}
              onClick={() => goTo(current - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="text-xs font-semibold tabular-nums">
              {current + 1} / {pages.length}
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              title="Próxima página"
              aria-label="Próxima página"
              disabled={current >= pages.length - 1}
              onClick={() => goTo(current + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
