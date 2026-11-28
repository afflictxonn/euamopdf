import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Highlighter, Pencil, Save, Square, Type, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadImage, type PdfPage } from "@/lib/pdf";

type Tool = "pen" | "highlight" | "rect" | "text";
const MAX_UNDO = 20;

export function AnnotateDialog({
  page,
  onClose,
  onSave,
}: {
  page: PdfPage;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const start = useRef<{ x: number; y: number; snap: ImageData; scale: number } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("#AA0000");
  const [size, setSize] = useState(4);
  const [text, setText] = useState("Texto");

  useEffect(() => {
    loadImage(page.dataUrl).then((img) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext("2d")!.drawImage(img, 0, 0);
    });
  }, [page.dataUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

  function pushHistory(snap: ImageData) {
    history.current.push(snap);
    // Cada snapshot ocupa vários MB; guarda só os últimos passos.
    if (history.current.length > MAX_UNDO) history.current.shift();
  }

  function down(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const p = point(event);
    if (tool === "text" && !text.trim()) return;
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    pushHistory(snap);
    if (tool === "text") {
      ctx.fillStyle = color;
      ctx.font = `bold ${size * 6 * p.scale}px Manrope, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(text, p.x, p.y);
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    start.current = { ...p, snap };
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!start.current) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = point(event);
    const lineWidth = size * start.current.scale;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (tool === "rect") {
      ctx.putImageData(start.current.snap, 0, 0);
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = 1;
      ctx.strokeRect(
        start.current.x,
        start.current.y,
        p.x - start.current.x,
        p.y - start.current.y,
      );
      return;
    }
    if (tool === "highlight") {
      ctx.putImageData(start.current.snap, 0, 0);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = color;
      ctx.fillRect(start.current.x, start.current.y, p.x - start.current.x, p.y - start.current.y);
      ctx.globalAlpha = 1;
      return;
    }
    ctx.lineWidth = lineWidth;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function up() {
    start.current = null;
  }

  function undo() {
    const last = history.current.pop();
    if (last) canvasRef.current!.getContext("2d")!.putImageData(last, 0, 0);
  }

  const tools: { id: Tool; label: string; icon: React.ReactNode }[] = [
    { id: "pen", label: "Caneta", icon: <Pencil /> },
    { id: "highlight", label: "Marca-texto", icon: <Highlighter /> },
    { id: "rect", label: "Retângulo", icon: <Square /> },
    { id: "text", label: "Texto", icon: <Type /> },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-card p-3">
        {tools.map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={tool === t.id ? "default" : "outline"}
            onClick={() => setTool(t.id)}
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
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          aria-label="Cor"
          className="h-9 w-10 cursor-pointer rounded border border-input bg-background"
        />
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
        <Button size="sm" variant="outline" onClick={undo}>
          <Undo2 /> Desfazer
        </Button>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X /> Cancelar
          </Button>
          <Button size="sm" onClick={() => onSave(canvasRef.current!.toDataURL("image/jpeg", 0.9))}>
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
          className="max-h-full max-w-full touch-none rounded-md bg-card shadow-xl"
          style={{ cursor: tool === "text" ? "text" : "crosshair" }}
        />
      </div>
    </div>
  );
}
