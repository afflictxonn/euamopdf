// Uma página na edição de texto: a imagem renderizada e, por cima, as caixas
// de texto (pontilhadas) que viram editáveis ao clicar. Dentro da página,
// 1 px de CSS = 1 ponto do PDF; o zoom e o giro são um transform.
import { memo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { GripVertical, Loader2, MoveHorizontal, Trash2 } from "lucide-react";
import type { PdfPage } from "@/lib/pdf";
import { CSS_FONTS } from "@/lib/text-edit/layout";
import type { Rect, TextAlign, TextBlock, TextStyle } from "@/lib/text-edit/types";
import { pageImageProps } from "@/components/app/page-image";

export type Draft = {
  id: string;
  /** Bloco original (ausente em parágrafos novos). */
  origin?: TextBlock;
  x: number;
  top: number;
  /** Largura fixa ou, com autoWidth, a largura mínima. */
  width: number;
  /**
   * Caixa que cresce para o lado enquanto se digita, até essa largura
   * (linhas soltas e parágrafos novos); depois quebra a linha.
   */
  autoWidth?: number | undefined;
  align: TextAlign;
  lineHeight: number;
  /** Estilo base da caixa (define a altura mínima das linhas). */
  base: TextStyle;
  /** HTML inicial da caixa editável. */
  html: string;
  /** Cor que cobre o texto antigo na tela. */
  cover: string;
  deleted: boolean;
  dirty: boolean;
};

export type PageStatus =
  | { status: "loading" }
  | { status: "ready"; blocks: TextBlock[] }
  | { status: "error"; message: string };

type Props = {
  page: PdfPage;
  number: number;
  scale: number;
  state: PageStatus | undefined;
  drafts: Record<string, Draft> | undefined;
  activeId: string | undefined;
  adding: boolean;
  registerEditable: (key: string, el: HTMLDivElement | null) => void;
  onActivateBlock: (page: PdfPage, block: TextBlock, point: { x: number; y: number }) => void;
  onAddAt: (page: PdfPage, x: number, y: number) => void;
  onFocusDraft: (pageId: string, draftId: string) => void;
  onBlurDraft: (pageId: string, draftId: string) => void;
  onInputDraft: (pageId: string, draftId: string) => void;
  onChangeDraft: (pageId: string, draftId: string, patch: Partial<Draft>) => void;
  onDeleteDraft: (pageId: string, draftId: string) => void;
};

const grow = ([x0, y0, x1, y1]: Rect, by: number): Rect => [x0 - by, y0 - by, x1 + by, y1 + by];

/** Ponto do ponteiro (px na tela) → pontos da página, desfazendo zoom e giro. */
function clientToPage(
  e: { clientX: number; clientY: number },
  outer: HTMLElement,
  page: PdfPage,
  scale: number,
) {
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

/** Deslocamento na tela → deslocamento na página (só o giro). */
function deltaToPage(du: number, dv: number, rotation: number) {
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

function innerTransform(page: PdfPage, scale: number) {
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

export const TextPage = memo(function TextPage({
  page,
  number,
  scale,
  state,
  drafts,
  activeId,
  adding,
  registerEditable,
  onActivateBlock,
  onAddAt,
  onFocusDraft,
  onBlurDraft,
  onInputDraft,
  onChangeDraft,
  onDeleteDraft,
}: Props) {
  const outerRef = useRef<HTMLDivElement>(null);
  const sideways = page.rotation % 180 !== 0;
  const outerW = (sideways ? page.height : page.width) * scale;
  const outerH = (sideways ? page.width : page.height) * scale;
  const blocks = state?.status === "ready" ? state.blocks : [];
  const ui = 1 / scale; // 1 px de tela, em pontos

  /** Arrasta (mover ou alargar) a caixa ativa. */
  function startDrag(e: ReactPointerEvent, draft: Draft, kind: "move" | "resize") {
    e.preventDefault();
    e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY };
    const target = e.currentTarget as HTMLElement;
    // Largura atual na tela (a caixa automática pode ter crescido).
    const width = draft.autoWidth
      ? (target.parentElement?.offsetWidth ?? draft.width)
      : draft.width;
    const from = { x: draft.x, top: draft.top, width };
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const { dx, dy } = deltaToPage(
        (ev.clientX - start.x) / scale,
        (ev.clientY - start.y) / scale,
        page.rotation,
      );
      onChangeDraft(
        page.id,
        draft.id,
        kind === "move"
          ? { x: from.x + dx, top: from.top + dy, dirty: true }
          : { width: Math.max(24, from.width + dx), autoWidth: undefined, dirty: true },
      );
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  return (
    <div
      ref={outerRef}
      data-page-number={number}
      className={`relative shrink-0 bg-white shadow-lg ring-1 ring-black/10 ${adding ? "cursor-crosshair" : ""}`}
      style={{ width: outerW, height: outerH }}
      onPointerDown={(e) => {
        if (!adding || e.button !== 0 || !outerRef.current) return;
        e.preventDefault();
        const p = clientToPage(e, outerRef.current, page, scale);
        onAddAt(page, p.x, p.y);
      }}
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

        {/* Caixas originais ainda não editadas. */}
        {!adding &&
          blocks
            .filter((block) => !drafts?.[block.id])
            .map((block) => {
              const [x0, y0, x1, y1] = grow(block.bbox, 1.5);
              return (
                <button
                  key={block.id}
                  type="button"
                  tabIndex={-1}
                  aria-label="Editar este texto"
                  title={
                    block.fontName
                      ? `Editar texto · fonte original: ${block.fontName}`
                      : "Editar texto"
                  }
                  className="absolute cursor-text rounded-[1px] outline-dotted outline-1 outline-sky-500/50 transition hover:bg-sky-500/10 hover:outline-sky-500"
                  style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, outlineWidth: ui }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    if (!outerRef.current) return;
                    onActivateBlock(page, block, { x: e.clientX, y: e.clientY });
                  }}
                />
              );
            })}

        {/* Caixas em edição: cobre o texto antigo e mostra o editável. */}
        {Object.values(drafts ?? {}).map((draft) => {
          const active = draft.id === activeId;
          const key = `${page.id}/${draft.id}`;
          const cover = draft.origin ? grow(draft.origin.bbox, 1) : undefined;
          return (
            <div key={draft.id}>
              {cover && (
                <div
                  className="pointer-events-none absolute"
                  style={{
                    left: cover[0],
                    top: cover[1],
                    width: cover[2] - cover[0],
                    height: cover[3] - cover[1],
                    background: draft.cover,
                  }}
                />
              )}
              {!draft.deleted && (
                <div
                  className="absolute"
                  style={
                    draft.autoWidth
                      ? {
                          left: draft.x,
                          top: draft.top,
                          width: "max-content",
                          minWidth: draft.width,
                          maxWidth: draft.autoWidth,
                        }
                      : { left: draft.x, top: draft.top, width: draft.width }
                  }
                >
                  <div
                    ref={(el) => {
                      if (el && el.dataset["ready"] !== "1") {
                        el.innerHTML = draft.html;
                        el.dataset["ready"] = "1";
                      }
                      registerEditable(key, el);
                    }}
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck
                    role="textbox"
                    aria-multiline
                    aria-label="Texto da página"
                    className={`min-h-[1em] cursor-text outline-1 ${active ? "outline outline-primary" : draft.dirty ? "outline-dashed outline-primary/40 hover:outline-primary" : "outline-dotted outline-sky-500"}`}
                    style={{
                      outlineWidth: ui,
                      outlineOffset: 1.5,
                      lineHeight: draft.lineHeight,
                      fontFamily: CSS_FONTS[draft.base.family],
                      fontSize: draft.base.size,
                      color: draft.base.color,
                      textAlign: draft.align,
                      whiteSpace: "pre-wrap",
                      overflowWrap: "break-word",
                      fontKerning: "none",
                      fontVariantLigatures: "none",
                    }}
                    onFocus={() => onFocusDraft(page.id, draft.id)}
                    onBlur={() => onBlurDraft(page.id, draft.id)}
                    onInput={() => onInputDraft(page.id, draft.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") (e.currentTarget as HTMLElement).blur();
                    }}
                  />
                  {active && (
                    <>
                      <button
                        type="button"
                        title="Arrastar para mover"
                        aria-label="Mover caixa de texto"
                        className="absolute flex cursor-move touch-none items-center justify-center rounded-sm bg-primary text-primary-foreground shadow"
                        style={{ left: -22 * ui, top: -2 * ui, width: 18 * ui, height: 22 * ui }}
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={(e) => startDrag(e, draft, "move")}
                      >
                        <GripVertical style={{ width: 14 * ui, height: 14 * ui }} />
                      </button>
                      <button
                        type="button"
                        title="Arrastar para mudar a largura"
                        aria-label="Mudar a largura da caixa"
                        className="absolute flex cursor-ew-resize touch-none items-center justify-center rounded-sm border border-primary bg-card text-primary shadow"
                        style={{
                          right: -14 * ui,
                          top: "50%",
                          width: 12 * ui,
                          height: 22 * ui,
                          transform: "translateY(-50%)",
                        }}
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={(e) => startDrag(e, draft, "resize")}
                      >
                        <MoveHorizontal style={{ width: 10 * ui, height: 10 * ui }} />
                      </button>
                      <button
                        type="button"
                        title="Apagar esta caixa de texto"
                        aria-label="Apagar caixa de texto"
                        className="absolute flex items-center justify-center rounded-sm bg-destructive text-white shadow"
                        style={{ right: -2 * ui, top: -26 * ui, width: 22 * ui, height: 22 * ui }}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onDeleteDraft(page.id, draft.id)}
                      >
                        <Trash2 style={{ width: 13 * ui, height: 13 * ui }} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {state?.status === "loading" && (
        <span className="absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-semibold text-muted-foreground shadow">
          <Loader2 size={12} className="animate-spin" /> Lendo o texto…
        </span>
      )}
      {state?.status === "error" && (
        <span className="absolute inset-x-2 top-2 rounded-md bg-destructive/90 px-3 py-1.5 text-center text-[11px] font-semibold text-white shadow">
          {state.message}
        </span>
      )}
      {state?.status === "ready" && !blocks.length && !Object.keys(drafts ?? {}).length && (
        <span className="absolute inset-x-2 top-2 rounded-md bg-card/95 px-3 py-1.5 text-center text-[11px] font-semibold text-muted-foreground shadow">
          Nenhum texto editável nesta página (pode ser digitalizada). Use “Adicionar parágrafo”.
        </span>
      )}
      <span className="pointer-events-none absolute -bottom-6 left-1/2 -translate-x-1/2 text-[11px] font-semibold text-muted-foreground">
        {number}
      </span>
    </div>
  );
});
