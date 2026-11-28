import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { X } from "lucide-react";
import { loadImage, type PdfPage } from "@/lib/pdf";
import { pageImageProps } from "@/components/app/page-image";

const PREVIEW_MIN = 50;
const PREVIEW_MAX = 400;

export function PreviewDialog({ page, onClose }: { page: PdfPage; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(100);
  const anchorRef = useRef<{ dx: number; dy: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const draggedRef = useRef(false);
  const [base, setBase] = useState<{ w: number; h: number }>();
  const [zoom, setZoom] = useState(100);
  zoomRef.current = zoom;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let active = true;
    loadImage(page.dataUrl).then((img) => {
      if (!active) return;
      const rot = ((page.rotation % 360) + 360) % 360;
      const swap = rot === 90 || rot === 270;
      const w = swap ? img.height : img.width;
      const h = swap ? img.width : img.height;
      const fit = Math.min(box.clientWidth / w, box.clientHeight / h);
      setBase({ w: w * fit, h: h * fit });
    });
    return () => {
      active = false;
    };
  }, [page.dataUrl, page.rotation]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      const current = zoomRef.current;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const next = Math.min(PREVIEW_MAX, Math.max(PREVIEW_MIN, current * Math.exp(-dy * 0.0015)));
      if (next === current) return;
      e.preventDefault();
      const content = contentRef.current;
      const cRect = content?.getBoundingClientRect();
      if (cRect && cRect.width > 0) {
        const k = next / current;
        anchorRef.current = {
          dx: e.clientX - (e.clientX - cRect.left) * k - cRect.left,
          dy: e.clientY - (e.clientY - cRect.top) * k - cRect.top,
        };
      }
      setZoom(next);
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const box = boxRef.current;
    if (!anchor || !box) return;
    anchorRef.current = null;
    box.scrollLeft -= anchor.dx;
    box.scrollTop -= anchor.dy;
  }, [zoom]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const box = boxRef.current;
    if (!box || e.button !== 0) return;
    panRef.current = { x: e.clientX, y: e.clientY, sl: box.scrollLeft, st: box.scrollTop };
    draggedRef.current = false;
    box.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const box = boxRef.current;
    if (!pan || !box) return;
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) draggedRef.current = true;
    box.scrollLeft = pan.sl - dx;
    box.scrollTop = pan.st - dy;
  };

  const endPan = () => {
    panRef.current = null;
  };

  const rot = ((page.rotation % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const w = base ? Math.round(base.w * (zoom / 100)) : 1;
  const h = base ? Math.round(base.h * (zoom / 100)) : 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={page.name}
      className="fixed inset-0 z-50 bg-black/90 p-3 sm:p-5"
      onClick={() => {
        if (draggedRef.current) {
          draggedRef.current = false;
          return;
        }
        onClose();
      }}
    >
      <button
        onClick={onClose}
        aria-label="Fechar"
        className="absolute right-4 top-4 z-10 rounded-full bg-card/90 p-2 text-card-foreground shadow-sm transition hover:bg-card"
      >
        <X size={18} />
      </button>
      <div
        ref={boxRef}
        className="flex h-full cursor-grab touch-none overflow-auto active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
      >
        <div
          ref={contentRef}
          className="relative m-auto shrink-0"
          style={{ width: w, height: h }}
          onClick={(e) => e.stopPropagation()}
        >
          {base && (
            <img
              {...pageImageProps(
                page,
                swap
                  ? {
                      position: "absolute",
                      left: "50%",
                      top: "50%",
                      width: h,
                      height: w,
                      transform: `translate(-50%,-50%) rotate(${rot}deg)`,
                    }
                  : { position: "absolute", inset: 0, width: w, height: h },
              )}
              alt={page.name}
              draggable={false}
              className="rounded-lg bg-card shadow-xl"
            />
          )}
        </div>
      </div>
    </div>
  );
}
