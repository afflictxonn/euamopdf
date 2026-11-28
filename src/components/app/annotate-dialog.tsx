import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Eraser, Highlighter, Pencil, Save, Square, Trash2, Type, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadImage, type PdfPage } from "@/lib/pdf";

type Tool = "pen" | "highlight" | "rect" | "text" | "eraser";
const MAX_UNDO = 20;

/** Volta o canvas ao último snapshot do histórico. */
function restoreLast(history: ImageData[], canvas: HTMLCanvasElement | null) {
  const last = history.pop();
  if (last) canvas?.getContext("2d")?.putImageData(last, 0, 0);
}

/**
 * Editor de anotações. A página aparece como fundo do canvas e tudo o que é
 * desenhado fica numa camada transparente separada — assim a página original
 * (com texto selecionável) é preservada na exportação, e a borracha apaga só
 * as anotações.
 */
export function AnnotateDialog({
  page,
  onClose,
  onSave,
}: {
  page: PdfPage;
  onClose: () => void;
  /** Recebe a nova camada (PNG) ou undefined se ela ficou vazia. */
  onSave: (overlay: string | undefined) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const start = useRef<{ x: number; y: number; snap: ImageData; scale: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("#AA0000");
  const [size, setSize] = useState(4);
  const [text, setText] = useState("Texto");

  useEffect(() => {
    let active = true;
    (async () => {
      const base = await loadImage(page.dataUrl);
      const canvas = canvasRef.current;
      if (!active || !canvas) return;
      canvas.width = base.width;
      canvas.height = base.height;
      if (page.overlay) {
        const overlay = await loadImage(page.overlay);
        if (active) canvas.getContext("2d")!.drawImage(overlay, 0, 0, base.width, base.height);
      }
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [page.dataUrl, page.overlay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        restoreLast(history.current, canvasRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function context() {
    return canvasRef.current!.getContext("2d")!;
  }

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    // scale: pixels do canvas por pixel da tela — mantém traço e texto com o
    // mesmo tamanho visual, qualquer que seja a resolução da página.
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      scale: canvas.width / rect.width,
    };
  }

  function snapshot() {
    const canvas = canvasRef.current!;
    const snap = context().getImageData(0, 0, canvas.width, canvas.height);
    history.current.push(snap);
    // Cada snapshot ocupa vários MB; guarda só os últimos passos.
    if (history.current.length > MAX_UNDO) history.current.shift();
    return snap;
  }

  function down(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!ready || (tool === "text" && !text.trim())) return;
    const ctx = context();
    const p = point(event);
    const snap = snapshot();
    if (tool === "text") {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = color;
      ctx.font = `bold ${size * 6 * p.scale}px Manrope, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(text, p.x, p.y);
      return;
    }
    canvasRef.current!.setPointerCapture(event.pointerId);
    start.current = { ...p, snap };
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!start.current) return;
    const ctx = context();
    const p = point(event);
    const s = start.current;
    const lineWidth = size * s.scale;
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (tool === "rect") {
      ctx.putImageData(s.snap, 0, 0);
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(s.x, s.y, p.x - s.x, p.y - s.y);
      return;
    }
    if (tool === "highlight") {
      ctx.putImageData(s.snap, 0, 0);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = color;
      ctx.fillRect(s.x, s.y, p.x - s.x, p.y - s.y);
      ctx.globalAlpha = 1;
      return;
    }
    // Caneta e borracha (a borracha é mais grossa para facilitar).
    ctx.lineWidth = tool === "eraser" ? lineWidth * 4 : lineWidth;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function up() {
    start.current = null;
    context().globalCompositeOperation = "source-over";
  }

  function undo() {
    restoreLast(history.current, canvasRef.current);
  }

  function clearAll() {
    const canvas = canvasRef.current!;
    snapshot();
    context().clearRect(0, 0, canvas.width, canvas.height);
  }

  function save() {
    const canvas = canvasRef.current!;
    const { data } = context().getImageData(0, 0, canvas.width, canvas.height);
    let empty = true;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]) {
        empty = false;
        break;
      }
    }
    onSave(empty ? undefined : canvas.toDataURL("image/png"));
  }

  const tools: { id: Tool; label: string; icon: React.ReactNode }[] = [
    { id: "pen", label: "Caneta", icon: <Pencil /> },
    { id: "highlight", label: "Marca-texto", icon: <Highlighter /> },
    { id: "rect", label: "Retângulo", icon: <Square /> },
    { id: "text", label: "Texto", icon: <Type /> },
    { id: "eraser", label: "Borracha", icon: <Eraser /> },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Anotar ${page.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-card p-3">
        {tools.map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={tool === t.id ? "default" : "outline"}
            onClick={() => setTool(t.id)}
            title={t.label}
          >
            {t.icon}
            <span className="hidden sm:inline">{t.label}</span>
          </Button>
        ))}
        {tool === "text" && (
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Digite o texto e clique na página"
            className="h-9 w-48 rounded-md border border-input bg-background px-2 text-sm"
          />
        )}
        {tool !== "eraser" && (
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            aria-label="Cor"
            className="h-9 w-10 cursor-pointer rounded border border-input bg-background"
          />
        )}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Tamanho
          <input
            type="range"
            className="accent-primary"
            min={1}
            max={20}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
        <Button size="sm" variant="outline" onClick={undo} title="Desfazer (Ctrl+Z)">
          <Undo2 /> <span className="hidden sm:inline">Desfazer</span>
        </Button>
        <Button size="sm" variant="outline" onClick={clearAll} title="Apagar todas as anotações">
          <Trash2 /> <span className="hidden sm:inline">Limpar</span>
        </Button>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X /> Cancelar
          </Button>
          <Button size="sm" onClick={save} disabled={!ready}>
            <Save /> Salvar
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
        <canvas
          ref={canvasRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          className="max-h-full max-w-full touch-none rounded-md bg-white shadow-xl"
          style={{
            cursor: tool === "text" ? "text" : "crosshair",
            backgroundImage: `url(${page.dataUrl})`,
            backgroundSize: "100% 100%",
          }}
        />
      </div>
    </div>
  );
}
