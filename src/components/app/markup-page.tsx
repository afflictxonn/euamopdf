// Uma página na aba "Marcar": a imagem da página e, por cima, as marcações
// (SVG em pontos do PDF). Aqui ficam os gestos: selecionar texto para realçar,
// desenhar, criar formas, caixas de texto e comentários, mover e apagar.
import { memo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Loader2, MessageSquare, ScanText, Sparkles, Trash2 } from "lucide-react";
import type { OcrResult } from "@/lib/ocr";
import type { PdfPage } from "@/lib/pdf";
import { clientToPage, deltaToPage, type PagePoint } from "@/lib/page-geometry";
import { CSS_FONTS } from "@/lib/text-edit/layout";
import {
  markupBounds,
  moveMarkup,
  NOTE_SIZE,
  type Markup,
  type Point,
  type Quad,
  type Rect,
  type TextMarkKind,
} from "@/lib/markup/types";
import { PageFrame } from "@/components/app/viewer/page-frame";

export type Tool =
  | "select"
  | "highlight"
  | "underline"
  | "strike"
  | "pen"
  | "marker"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "textbox"
  | "note";

/** Estilo atual das ferramentas. */
export type ToolStyle = { color: string; width: number; fill: boolean; size: number };

/** Reconhecimento de texto (OCR) de uma página escaneada. */
export type OcrState =
  | { status: "running"; progress: number }
  | { status: "done"; result: OcrResult }
  | { status: "error" };

type Props = {
  /** Marcações já gravadas carregadas: dá para marcar. */
  ready: boolean;
  /** Página sem texto selecionável (imagem): realce só com OCR. */
  textless: boolean;
  ocr: OcrState | undefined;
  onOcr: (page: PdfPage) => void;
  page: PdfPage;
  number: number;
  scale: number;
  tool: Tool;
  style: ToolStyle;
  markups: Markup[];
  selectedId: string | undefined;
  editingId: string | undefined;
  onAdd: (pageId: string, markup: Markup, edit?: boolean) => void;
  onSelect: (pageId: string, id: string | null) => void;
  onMove: (pageId: string, id: string, dx: number, dy: number) => void;
  onRemove: (pageId: string, id: string) => void;
  onEdit: (pageId: string, id: string | null) => void;
  onText: (pageId: string, id: string, text: string, height?: number) => void;
  onSelectText: (page: PdfPage, a: Point, b: Point) => Promise<Quad[]>;
};

type Gesture =
  | { kind: "text"; mark: TextMarkKind; a: Point; b: Point; quads: Quad[] }
  | { kind: "place"; at: Point }
  | { kind: "ink"; points: Point[] }
  | { kind: "shape"; shape: "rect" | "ellipse" | "line" | "arrow"; a: Point; b: Point }
  | { kind: "move"; id: string; start: { x: number; y: number }; dx: number; dy: number };

const uid = () => Math.random().toString(36).slice(2, 10);
const pt = (p: PagePoint): Point => [p.x, p.y];
const normRect = (a: Point, b: Point): Rect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
];

/** Tira pontos quase repetidos do traço (deixa o PDF mais leve). */
function simplify(points: Point[], min = 0.75) {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= min) out.push(p);
  }
  const end = points[points.length - 1];
  if (end && out[out.length - 1] !== end) out.push(end);
  return out;
}

/** Desenho de uma marcação em SVG (pontos da página). */
function MarkupShape({ m, ghost = false }: { m: Markup; ghost?: boolean }) {
  const common = { opacity: ghost ? 0.7 : 1 };
  switch (m.kind) {
    case "highlight":
      return (
        <g style={{ mixBlendMode: "multiply" }} {...common}>
          {m.quads.map((q, i) => (
            <polygon
              key={i}
              points={`${q[0]},${q[1]} ${q[2]},${q[3]} ${q[6]},${q[7]} ${q[4]},${q[5]}`}
              fill={m.color}
              fillOpacity={0.6}
            />
          ))}
        </g>
      );
    case "underline":
    case "strike":
      return (
        <g {...common}>
          {m.quads.map((q, i) => {
            const h = Math.hypot(q[4] - q[0], q[5] - q[1]);
            const t = m.kind === "underline" ? 0.92 : 0.55;
            return (
              <line
                key={i}
                x1={q[0] + (q[4] - q[0]) * t}
                y1={q[1] + (q[5] - q[1]) * t}
                x2={q[2] + (q[6] - q[2]) * t}
                y2={q[3] + (q[7] - q[3]) * t}
                stroke={m.color}
                strokeWidth={Math.max(0.8, h * 0.07)}
              />
            );
          })}
        </g>
      );
    case "ink":
      return (
        <g {...common} opacity={(ghost ? 0.7 : 1) * m.opacity}>
          {m.paths.map((path, i) => (
            <polyline
              key={i}
              points={path.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={m.color}
              strokeWidth={m.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>
      );
    case "rect": {
      const [x0, y0, x1, y1] = m.rect;
      const inset = m.width / 2;
      return (
        <rect
          {...common}
          x={x0 + inset}
          y={y0 + inset}
          width={Math.max(0, x1 - x0 - m.width)}
          height={Math.max(0, y1 - y0 - m.width)}
          fill={m.fill ?? "none"}
          stroke={m.color}
          strokeWidth={m.width}
        />
      );
    }
    case "ellipse": {
      const [x0, y0, x1, y1] = m.rect;
      return (
        <ellipse
          {...common}
          cx={(x0 + x1) / 2}
          cy={(y0 + y1) / 2}
          rx={Math.max(0, (x1 - x0 - m.width) / 2)}
          ry={Math.max(0, (y1 - y0 - m.width) / 2)}
          fill={m.fill ?? "none"}
          stroke={m.color}
          strokeWidth={m.width}
        />
      );
    }
    case "line":
    case "arrow": {
      const [ax, ay] = m.a;
      const [bx, by] = m.b;
      const angle = Math.atan2(by - ay, bx - ax);
      const head = Math.max(6, m.width * 4);
      const wing = (side: number) =>
        `${bx - head * Math.cos(angle + side * 0.5)},${by - head * Math.sin(angle + side * 0.5)}`;
      return (
        <g {...common} stroke={m.color} strokeWidth={m.width} strokeLinecap="round" fill="none">
          <line x1={ax} y1={ay} x2={bx} y2={by} />
          {m.kind === "arrow" && <polyline points={`${wing(1)} ${bx},${by} ${wing(-1)}`} />}
        </g>
      );
    }
    default:
      return null;
  }
}

export const MarkupPage = memo(function MarkupPage({
  page,
  number,
  scale,
  tool,
  style,
  markups,
  selectedId,
  editingId,
  onAdd,
  onSelect,
  onMove,
  onRemove,
  onEdit,
  onText,
  onSelectText,
  ready,
  textless,
  ocr,
  onOcr,
}: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const gestureRef = useRef(gesture);
  gestureRef.current = gesture;
  const selecting = useRef<{ busy: boolean; next: Point | null }>({ busy: false, next: null });
  const ui = 1 / scale;

  const toPage = (e: { clientX: number; clientY: number }) =>
    clientToPage(e, frameRef.current!, page, scale);

  function hitTest(p: PagePoint) {
    for (let i = markups.length - 1; i >= 0; i -= 1) {
      const m = markups[i]!;
      const [x0, y0, x1, y1] = markupBounds(m);
      const pad = 3;
      if (p.x >= x0 - pad && p.x <= x1 + pad && p.y >= y0 - pad && p.y <= y1 + pad) return m;
    }
    return undefined;
  }

  /** Pede ao MuPDF as áreas de texto até o ponto b (uma consulta por vez). */
  function requestSelection(b: Point) {
    const state = selecting.current;
    if (state.busy) {
      state.next = b;
      return;
    }
    const g = gestureRef.current;
    if (g?.kind !== "text") return;
    state.busy = true;
    void onSelectText(page, g.a, b)
      .then((quads) => {
        setGesture((cur) => (cur?.kind === "text" ? { ...cur, quads } : cur));
      })
      .catch(() => {})
      .finally(() => {
        state.busy = false;
        const next = state.next;
        state.next = null;
        if (next) requestSelection(next);
      });
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !frameRef.current || !ready) return;
    if ((e.target as HTMLElement).closest("[data-markup-ui]")) return;
    const p = toPage(e);
    // Clicar fora do texto em edição só termina a edição (o blur grava).
    if (editingId) return;
    e.preventDefault();
    const capture = () => frameRef.current?.setPointerCapture(e.pointerId);
    switch (tool) {
      case "select": {
        const hit = hitTest(p);
        onSelect(page.id, hit?.id ?? null);
        if (hit) {
          setGesture({
            kind: "move",
            id: hit.id,
            start: { x: e.clientX, y: e.clientY },
            dx: 0,
            dy: 0,
          });
          capture();
        }
        break;
      }
      case "highlight":
      case "underline":
      case "strike":
        setGesture({ kind: "text", mark: tool, a: pt(p), b: pt(p), quads: [] });
        capture();
        break;
      case "pen":
      case "marker":
        setGesture({ kind: "ink", points: [pt(p)] });
        capture();
        break;
      case "rect":
      case "ellipse":
      case "line":
      case "arrow":
        setGesture({ kind: "shape", shape: tool, a: pt(p), b: pt(p) });
        capture();
        break;
      case "textbox":
      case "note":
        // Cria no "soltar": assim o foco não sai da caixa recém-aberta.
        setGesture({ kind: "place", at: pt(p) });
        capture();
        break;
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g || !frameRef.current) return;
    const p = toPage(e);
    switch (g.kind) {
      case "text":
        setGesture({ ...g, b: pt(p) });
        requestSelection(pt(p));
        break;
      case "place":
        break;
      case "ink":
        setGesture({ ...g, points: [...g.points, pt(p)] });
        break;
      case "shape": {
        let b = pt(p);
        // Shift: linha reta (0/45/90°) ou forma quadrada/redonda.
        if (e.shiftKey) {
          const dx = b[0] - g.a[0];
          const dy = b[1] - g.a[1];
          if (g.shape === "line" || g.shape === "arrow") {
            const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            const len = Math.hypot(dx, dy);
            b = [g.a[0] + len * Math.cos(angle), g.a[1] + len * Math.sin(angle)];
          } else {
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            b = [g.a[0] + Math.sign(dx || 1) * side, g.a[1] + Math.sign(dy || 1) * side];
          }
        }
        setGesture({ ...g, b });
        break;
      }
      case "move": {
        const { dx, dy } = deltaToPage(
          (e.clientX - g.start.x) / scale,
          (e.clientY - g.start.y) / scale,
          page.rotation,
        );
        setGesture({ ...g, dx, dy });
        break;
      }
    }
  }

  function onPointerUp() {
    const g = gestureRef.current;
    setGesture(null);
    if (!g) return;
    switch (g.kind) {
      case "text": {
        // Consulta final com o ponto onde soltou (a prévia pode estar atrasada).
        const color = style.color;
        void onSelectText(page, g.a, g.b)
          .catch(() => g.quads)
          .then((quads) => {
            if (quads.length) onAdd(page.id, { id: uid(), kind: g.mark, color, quads });
          });
        break;
      }
      case "place": {
        const [x, y] = g.at;
        if (tool === "textbox") {
          const height = style.size * 1.25;
          const width = Math.max(60, Math.min(220, page.width - x - 12));
          onAdd(
            page.id,
            {
              id: uid(),
              kind: "textbox",
              color: style.color,
              size: style.size,
              text: "",
              rect: [x, y - height / 2, x + width, y + height / 2],
            },
            true,
          );
        } else {
          onAdd(
            page.id,
            {
              id: uid(),
              kind: "note",
              color: style.color,
              text: "",
              at: [x - NOTE_SIZE / 2, y - NOTE_SIZE / 2],
            },
            true,
          );
        }
        break;
      }
      case "ink": {
        const points = simplify(g.points);
        if (points.length < 2) points.push([points[0]![0] + 0.5, points[0]![1] + 0.5]);
        const marker = tool === "marker";
        onAdd(page.id, {
          id: uid(),
          kind: "ink",
          color: style.color,
          width: marker ? Math.max(8, style.width * 4) : style.width,
          opacity: marker ? 0.4 : 1,
          paths: [points],
        });
        break;
      }
      case "shape": {
        const size = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
        if (size < 3) break;
        if (g.shape === "line" || g.shape === "arrow") {
          onAdd(page.id, {
            id: uid(),
            kind: g.shape,
            color: style.color,
            width: style.width,
            a: g.a,
            b: g.b,
          });
        } else {
          onAdd(page.id, {
            id: uid(),
            kind: g.shape,
            color: style.color,
            width: style.width,
            fill: style.fill ? style.color : null,
            rect: normRect(g.a, g.b),
          });
        }
        break;
      }
      case "move":
        if (Math.abs(g.dx) > 0.2 || Math.abs(g.dy) > 0.2) onMove(page.id, g.id, g.dx, g.dy);
        break;
    }
  }

  // Marcação em andamento (prévia).
  let preview: Markup | null = null;
  if (gesture?.kind === "text" && gesture.quads.length)
    preview = { id: "_", kind: gesture.mark, color: style.color, quads: gesture.quads };
  else if (gesture?.kind === "ink") {
    const marker = tool === "marker";
    preview = {
      id: "_",
      kind: "ink",
      color: style.color,
      width: marker ? Math.max(8, style.width * 4) : style.width,
      opacity: marker ? 0.4 : 1,
      paths: [gesture.points],
    };
  } else if (gesture?.kind === "shape") {
    preview =
      gesture.shape === "line" || gesture.shape === "arrow"
        ? {
            id: "_",
            kind: gesture.shape,
            color: style.color,
            width: style.width,
            a: gesture.a,
            b: gesture.b,
          }
        : {
            id: "_",
            kind: gesture.shape,
            color: style.color,
            width: style.width,
            fill: style.fill ? style.color : null,
            rect: normRect(gesture.a, gesture.b),
          };
  }

  const shown = markups.map((m) =>
    gesture?.kind === "move" && gesture.id === m.id ? moveMarkup(m, gesture.dx, gesture.dy) : m,
  );
  const selected = shown.find((m) => m.id === selectedId);

  const cursor =
    tool === "select"
      ? "cursor-default"
      : tool === "highlight" || tool === "underline" || tool === "strike"
        ? "cursor-text"
        : "cursor-crosshair";

  return (
    <PageFrame
      ref={frameRef}
      page={page}
      number={number}
      scale={scale}
      className={`${cursor} ${tool === "select" ? "" : "touch-none"}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setGesture(null)}
      badges={
        <PageBadges
          page={page}
          ready={ready}
          textTool={tool === "highlight" || tool === "underline" || tool === "strike"}
          textless={textless}
          ocr={ocr}
          onOcr={onOcr}
        />
      }
      onDoubleClick={(e) => {
        if (tool !== "select" || !frameRef.current) return;
        const hit = hitTest(toPage(e));
        if (hit?.kind === "textbox" || hit?.kind === "note") onEdit(page.id, hit.id);
      }}
    >
      <svg
        className="pointer-events-none absolute inset-0 overflow-visible"
        width={page.width}
        height={page.height}
        viewBox={`0 0 ${page.width} ${page.height}`}
      >
        {shown.map((m) => (
          <MarkupShape key={m.id} m={m} />
        ))}
        {preview && <MarkupShape m={preview} ghost />}
      </svg>

      {/* Caixas de texto e comentários (HTML, para editar o texto). */}
      {shown.map((m) => {
        if (m.kind === "textbox") {
          const [x0, y0, x1] = m.rect;
          const editing = m.id === editingId;
          const box = {
            left: x0,
            top: y0,
            width: x1 - x0,
            fontFamily: CSS_FONTS.sans,
            fontSize: m.size,
            lineHeight: 1.2,
            color: m.color,
          };
          return editing ? (
            <textarea
              key={m.id}
              data-markup-ui
              autoFocus
              defaultValue={m.text}
              placeholder="Digite o texto"
              className="absolute resize-none overflow-hidden bg-white/70 p-0 outline outline-1 outline-primary"
              style={{ ...box, outlineWidth: ui, minHeight: m.size * 1.2 }}
              rows={Math.max(1, m.text.split("\n").length)}
              onInput={(e) => {
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur();
              }}
              onBlur={(e) =>
                onText(page.id, m.id, e.currentTarget.value, e.currentTarget.scrollHeight)
              }
            />
          ) : (
            <div
              key={m.id}
              className="pointer-events-none absolute whitespace-pre-wrap break-words"
              style={box}
            >
              {m.text}
            </div>
          );
        }
        if (m.kind === "note") {
          const editing = m.id === editingId;
          return (
            <div key={m.id}>
              <div
                className="pointer-events-none absolute flex items-center justify-center rounded-[3px] text-white shadow"
                style={{
                  left: m.at[0],
                  top: m.at[1],
                  width: NOTE_SIZE,
                  height: NOTE_SIZE,
                  background: m.color,
                }}
                title={m.text}
              >
                <MessageSquare style={{ width: NOTE_SIZE * 0.6, height: NOTE_SIZE * 0.6 }} />
              </div>
              {editing && (
                <div
                  data-markup-ui
                  className="absolute rounded-md border border-border bg-card p-2 text-card-foreground shadow-xl"
                  style={{ left: m.at[0] + NOTE_SIZE + 6, top: m.at[1], width: 200 }}
                >
                  <textarea
                    autoFocus
                    defaultValue={m.text}
                    placeholder="Escreva o comentário"
                    rows={4}
                    className="w-full resize-none rounded bg-background p-1.5 text-[11px] leading-snug outline-none"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") e.currentTarget.blur();
                    }}
                    onBlur={(e) => onText(page.id, m.id, e.currentTarget.value)}
                  />
                </div>
              )}
            </div>
          );
        }
        return null;
      })}

      {/* Seleção: contorno e botão de apagar. */}
      {selected &&
        !editingId &&
        (() => {
          const [x0, y0, x1, y1] = markupBounds(selected);
          const pad = 3;
          return (
            <>
              <div
                className="pointer-events-none absolute rounded-sm outline-dashed outline-primary"
                style={{
                  left: x0 - pad,
                  top: y0 - pad,
                  width: x1 - x0 + pad * 2,
                  height: y1 - y0 + pad * 2,
                  outlineWidth: 1.5 * ui,
                }}
              />
              <button
                type="button"
                data-markup-ui
                title="Apagar marcação (Delete)"
                aria-label="Apagar marcação"
                className="absolute flex items-center justify-center rounded-sm bg-destructive text-white shadow"
                style={{
                  left: x1 + pad - 22 * ui,
                  top: y0 - pad - 26 * ui,
                  width: 22 * ui,
                  height: 22 * ui,
                }}
                onClick={() => onRemove(page.id, selected.id)}
              >
                <Trash2 style={{ width: 13 * ui, height: 13 * ui }} />
              </button>
            </>
          );
        })()}
    </PageFrame>
  );
});

/** Avisos sobre a página (em px da tela): carregando e OCR. */
function PageBadges({
  page,
  ready,
  textTool,
  textless,
  ocr,
  onOcr,
}: {
  page: PdfPage;
  ready: boolean;
  textTool: boolean;
  textless: boolean;
  ocr: OcrState | undefined;
  onOcr: (page: PdfPage) => void;
}) {
  if (!ready) {
    return (
      <span className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white">
        <Loader2 size={12} className="animate-spin" /> Carregando marcações...
      </span>
    );
  }
  if (!textless) return null;
  if (ocr?.status === "done") {
    return textTool ? (
      <span
        data-markup-ui
        className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-emerald-600/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow animate-in fade-in-0 zoom-in-95"
      >
        <Sparkles size={12} /> Texto reconhecido · {ocr.result.words.length} palavras
      </span>
    ) : null;
  }
  if (!textTool) return null;
  const running = ocr?.status === "running";
  const percent = running ? Math.round(ocr.progress * 100) : 0;
  return (
    <div
      data-markup-ui
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute left-1/2 top-4 z-10 w-[min(360px,calc(100%-2rem))] -translate-x-1/2 rounded-2xl border border-border bg-card/95 p-4 text-card-foreground shadow-2xl backdrop-blur animate-in fade-in-0 slide-in-from-top-2"
    >
      <div className="flex gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md">
          <ScanText size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Página escaneada</p>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
            {ocr?.status === "error"
              ? "Não foi possível reconhecer o texto. Tente de novo."
              : "O texto é uma imagem. Reconheça o texto (OCR) para poder realçar, sublinhar e tachar."}
          </p>
        </div>
      </div>
      {running ? (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-600 transition-[width] duration-300"
              style={{ width: `${Math.max(4, percent)}%` }}
            />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <Loader2 size={12} className="animate-spin" />
            {percent < 30 ? "Preparando o reconhecimento..." : `Reconhecendo texto... ${percent}%`}
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onOcr(page)}
          className="shine mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-600 text-sm font-bold text-white shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0"
        >
          <ScanText size={16} /> Reconhecer texto (OCR)
        </button>
      )}
      <p className="mt-2 text-center text-[10px] text-muted-foreground">
        Feito no seu navegador — a página não é enviada para nenhum servidor.
      </p>
    </div>
  );
}
