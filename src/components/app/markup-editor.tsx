// Aba "Marcar": realce, sublinhado e tachado sobre o texto, caneta e
// marca-texto, formas, setas, caixas de texto e comentários. As marcações
// ficam pendentes (com desfazer próprio) até "Salvar alterações", que as grava
// como anotações de verdade do PDF — um passo no desfazer do editor.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  ArrowUpRight,
  Brush,
  Circle,
  Highlighter,
  Loader2,
  MessageSquare,
  Minus,
  MousePointer2,
  PaintBucket,
  PenLine,
  Redo2,
  Square,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PdfPage } from "@/lib/pdf";
import { useHistory } from "@/lib/use-history";
import { ensurePdfSource } from "@/lib/page-source";
import { selectText } from "@/lib/text-edit/client";
import { moveMarkup, type Markup, type Point } from "@/lib/markup/types";
import { MarkupPage, type Tool, type ToolStyle } from "@/components/app/markup-page";
import { ViewerShell } from "@/components/app/viewer/viewer-shell";

type Icon = ComponentType<{ className?: string; size?: number }>;

const TOOLS: [Tool, Icon, string][][] = [
  [["select", MousePointer2, "Selecionar e mover (V)"]],
  [
    ["highlight", Highlighter, "Realçar texto (H)"],
    ["underline", Underline, "Sublinhar texto (U)"],
    ["strike", Strikethrough, "Tachar texto (S)"],
  ],
  [
    ["pen", PenLine, "Caneta (P)"],
    ["marker", Brush, "Marca-texto livre (M)"],
  ],
  [
    ["rect", Square, "Retângulo (R)"],
    ["ellipse", Circle, "Elipse (E)"],
    ["line", Minus, "Linha (L)"],
    ["arrow", ArrowUpRight, "Seta (A)"],
  ],
  [
    ["textbox", Type, "Caixa de texto (T)"],
    ["note", MessageSquare, "Comentário (C)"],
  ],
];

const SHORTCUTS: Record<string, Tool> = {
  v: "select",
  h: "highlight",
  u: "underline",
  s: "strike",
  p: "pen",
  m: "marker",
  r: "rect",
  e: "ellipse",
  l: "line",
  a: "arrow",
  t: "textbox",
  c: "note",
};

const PALETTE = ["#facc15", "#22c55e", "#3b82f6", "#ef4444", "#a855f7", "#111827"];
const WIDTHS = [1, 2, 3, 5, 8];
const TEXT_SIZES = [8, 10, 12, 14, 18, 24, 32];

const DEFAULT_COLORS: Record<Tool, string> = {
  select: "#ef4444",
  highlight: "#facc15",
  underline: "#ef4444",
  strike: "#ef4444",
  pen: "#3b82f6",
  marker: "#facc15",
  rect: "#ef4444",
  ellipse: "#ef4444",
  line: "#ef4444",
  arrow: "#ef4444",
  textbox: "#111827",
  note: "#facc15",
};

type AllMarkups = Record<string, Markup[]>;

export type MarkupEditorHandle = {
  /** Salva o que estiver pendente (usado ao trocar de aba). */
  save: () => Promise<void>;
};

type Props = {
  pages: PdfPage[];
  onApply: (updated: Map<string, PdfPage>) => void;
  /** Página mostrada ao abrir. */
  startPageId?: string | undefined;
  handleRef: { current: MarkupEditorHandle | null };
};

export function MarkupEditor({ pages, onApply, handleRef, startPageId }: Props) {
  const history = useHistory<AllMarkups>({});
  const all = history.value;
  const update = history.update;
  const [tool, setTool] = useState<Tool>("highlight");
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const [width, setWidth] = useState(2);
  const [fill, setFill] = useState(false);
  const [size, setSize] = useState(12);
  const [selected, setSelected] = useState<{ pageId: string; id: string } | null>(null);
  // Caixa de texto ou comentário aberto para escrever. Um item novo só entra
  // no histórico quando ganha texto.
  const [editing, setEditing] = useState<{ pageId: string; id: string; draft?: Markup } | null>(
    null,
  );
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  const count = useMemo(() => Object.values(all).reduce((n, list) => n + list.length, 0), [all]);
  const selectedMarkup = selected
    ? all[selected.pageId]?.find((m) => m.id === selected.id)
    : undefined;

  // Estilo mostrado na barra: o da marcação selecionada ou o da ferramenta.
  const style: ToolStyle = {
    color: selectedMarkup?.color ?? colors[tool],
    width: selectedMarkup && "width" in selectedMarkup ? selectedMarkup.width : width,
    fill: selectedMarkup && "fill" in selectedMarkup ? !!selectedMarkup.fill : fill,
    size: selectedMarkup?.kind === "textbox" ? selectedMarkup.size : size,
  };
  const styleKind = selectedMarkup?.kind ?? tool;
  const hasWidth = ["pen", "marker", "ink", "rect", "ellipse", "line", "arrow"].includes(styleKind);
  const hasFill = styleKind === "rect" || styleKind === "ellipse";
  const hasSize = styleKind === "textbox";
  const toolColor = colors[tool];
  const drawingStyle = useMemo<ToolStyle>(
    () => ({ color: toolColor, width, fill, size }),
    [toolColor, width, fill, size],
  );

  // Se a marcação selecionada sumiu (desfazer), tira a seleção.
  useEffect(() => {
    if (selected && !selectedMarkup) setSelected(null);
  }, [selected, selectedMarkup]);

  const patchMarkup = useCallback(
    (pageId: string, id: string, fn: (m: Markup) => Markup | null) => {
      update((cur) => {
        const list = cur[pageId];
        if (!list?.some((m) => m.id === id)) return cur;
        const next = list.flatMap((m) => {
          if (m.id !== id) return [m];
          const out = fn(m);
          return out ? [out] : [];
        });
        return { ...cur, [pageId]: next };
      });
    },
    [update],
  );

  // --- Ações vindas das páginas ---------------------------------------------
  const onAdd = useCallback(
    (pageId: string, markup: Markup, edit?: boolean) => {
      if (edit) {
        setEditing({ pageId, id: markup.id, draft: markup });
        setSelected(null);
        return;
      }
      update((cur) => ({ ...cur, [pageId]: [...(cur[pageId] ?? []), markup] }));
    },
    [update],
  );

  const onSelect = useCallback((pageId: string, id: string | null) => {
    setSelected(id ? { pageId, id } : null);
  }, []);

  const onMove = useCallback(
    (pageId: string, id: string, dx: number, dy: number) => {
      patchMarkup(pageId, id, (m) => moveMarkup(m, dx, dy));
    },
    [patchMarkup],
  );

  const onRemove = useCallback(
    (pageId: string, id: string) => {
      patchMarkup(pageId, id, () => null);
      setSelected(null);
    },
    [patchMarkup],
  );

  const onEdit = useCallback((pageId: string, id: string | null) => {
    setEditing(id ? { pageId, id } : null);
    setSelected(null);
  }, []);

  const editingRef = useRef(editing);
  editingRef.current = editing;
  const onText = useCallback(
    (pageId: string, id: string, text: string, height?: number) => {
      const current = editingRef.current;
      if (current?.id === id) setEditing(null);
      const fit = (m: Markup): Markup =>
        m.kind === "textbox" && height !== undefined
          ? {
              ...m,
              text,
              // Altura do texto na tela, com folga para o leitor de PDF.
              rect: [
                m.rect[0],
                m.rect[1],
                m.rect[2],
                m.rect[1] + Math.max(height, m.size * 1.2) + 2,
              ],
            }
          : m.kind === "textbox" || m.kind === "note"
            ? { ...m, text }
            : m;
      const empty = !text.trim();
      if (current?.id === id && current.draft) {
        if (empty) return;
        const markup = fit(current.draft);
        update((cur) => ({ ...cur, [pageId]: [...(cur[pageId] ?? []), markup] }));
        setSelected({ pageId, id });
        return;
      }
      patchMarkup(pageId, id, (m) => {
        if (m.kind === "textbox" && empty) return null;
        if ((m.kind === "textbox" || m.kind === "note") && m.text === text && height === undefined)
          return m;
        return fit(m);
      });
    },
    [patchMarkup, update],
  );

  const onSelectText = useCallback(async (page: PdfPage, a: Point, b: Point) => {
    const source = await ensurePdfSource(page);
    return selectText(source.docId, source.index, a, b);
  }, []);

  // --- Estilo ------------------------------------------------------------------
  function setColor(color: string) {
    if (selected && selectedMarkup) {
      patchMarkup(selected.pageId, selected.id, (m) =>
        "fill" in m && m.fill ? { ...m, color, fill: color } : { ...m, color },
      );
    } else setColors((c) => ({ ...c, [tool]: color }));
  }

  function setStrokeWidth(value: number) {
    if (selected && selectedMarkup && "width" in selectedMarkup) {
      patchMarkup(selected.pageId, selected.id, (m) =>
        m.kind === "ink"
          ? { ...m, width: m.opacity < 1 ? Math.max(8, value * 4) : value }
          : "width" in m
            ? { ...m, width: value }
            : m,
      );
    } else setWidth(value);
  }

  function toggleFill() {
    if (selected && selectedMarkup && "fill" in selectedMarkup) {
      patchMarkup(selected.pageId, selected.id, (m) =>
        "fill" in m ? { ...m, fill: m.fill ? null : m.color } : m,
      );
    } else setFill((v) => !v);
  }

  function setTextSize(value: number) {
    if (selected && selectedMarkup?.kind === "textbox") {
      patchMarkup(selected.pageId, selected.id, (m) =>
        m.kind === "textbox"
          ? {
              ...m,
              size: value,
              rect: [
                m.rect[0],
                m.rect[1],
                m.rect[2],
                m.rect[1] + ((m.rect[3] - m.rect[1]) * value) / m.size,
              ],
            }
          : m,
      );
    } else setSize(value);
  }

  function chooseTool(next: Tool) {
    setTool(next);
    setSelected(null);
  }

  // --- Salvar / descartar ------------------------------------------------------
  const save = useCallback(async () => {
    const work = pages.filter((page) => all[page.id]?.length);
    if (!work.length) return;
    setSaving("Salvando marcações...");
    setError("");
    const updated = new Map<string, PdfPage>();
    try {
      // Carregado só na hora de salvar.
      const { applyMarkups } = await import("@/lib/markup/apply");
      for (const [i, page] of work.entries()) {
        setSaving(`Salvando página ${i + 1} de ${work.length}...`);
        const source = await ensurePdfSource(page);
        updated.set(page.id, await applyMarkups(page, source, all[page.id]!));
      }
      history.reset({});
      setSelected(null);
      setEditing(null);
      if (updated.size) onApply(updated);
    } catch (err) {
      console.error(err);
      setError("Não foi possível salvar as marcações. Tente de novo.");
    } finally {
      setSaving("");
    }
  }, [all, history, onApply, pages]);

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    handleRef.current = {
      save: async () => {
        // Termina a caixa de texto aberta antes de salvar.
        (document.activeElement as HTMLElement | null)?.blur?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await saveRef.current();
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef]);

  function discard() {
    history.reset({});
    setSelected(null);
    setEditing(null);
    setError("");
  }

  // --- Teclado -----------------------------------------------------------------
  const { undo, redo, canUndo, canRedo } = history;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target?.closest("input, textarea, select, [contenteditable='true']");
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        void handleRef.current?.save();
        return;
      }
      if (typing) return;
      if (mod && !e.altKey && (key === "z" || key === "y")) {
        // O desfazer das marcações vem antes do desfazer do editor.
        const wantsRedo = key === "y" || e.shiftKey;
        if (wantsRedo ? !canRedo : !canUndo) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (wantsRedo) redo();
        else undo();
        return;
      }
      if (mod || e.altKey) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        e.preventDefault();
        onRemove(selected.pageId, selected.id);
      } else if (e.key === "Escape") {
        setSelected(null);
      } else if (SHORTCUTS[key]) {
        chooseTool(SHORTCUTS[key]);
      }
    };
    // Captura: roda antes do atalho de desfazer do editor.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [canRedo, canUndo, handleRef, onRemove, redo, selected, undo]);

  // --- Barra de ferramentas ----------------------------------------------------
  const busy = !!saving;
  const toolbar = (
    <div className="flex flex-wrap items-center gap-1 border-b border-border bg-card px-3 py-2">
      {TOOLS.map((group, gi) => (
        <div key={gi} className="flex items-center gap-0.5">
          {gi > 0 && <span className="mx-1 h-6 w-px bg-border" />}
          {group.map(([id, Icon, label]) => (
            <Button
              key={id}
              size="icon"
              variant={tool === id ? "default" : "ghost"}
              className="h-8 w-8"
              title={label}
              aria-label={label}
              aria-pressed={tool === id}
              disabled={busy}
              onClick={() => chooseTool(id)}
            >
              <Icon />
            </Button>
          ))}
        </div>
      ))}
      <span className="mx-1 h-6 w-px bg-border" />
      <div className="flex items-center gap-1" role="group" aria-label="Cor">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={`Cor ${c}`}
            aria-pressed={style.color.toLowerCase() === c}
            disabled={busy}
            onClick={() => setColor(c)}
            className={`h-5 w-5 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110 ${style.color.toLowerCase() === c ? "ring-2 ring-primary" : "ring-1 ring-foreground/25"}`}
            style={{ background: c }}
          />
        ))}
        <label
          title="Outra cor"
          className="relative ml-0.5 h-5 w-5 cursor-pointer overflow-hidden rounded-full ring-1 ring-foreground/25"
          style={{
            background: "conic-gradient(#ef4444, #facc15, #22c55e, #3b82f6, #a855f7, #ef4444)",
          }}
        >
          <input
            type="color"
            aria-label="Outra cor"
            className="absolute inset-0 cursor-pointer opacity-0"
            disabled={busy}
            value={style.color}
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
      </div>
      {hasWidth && (
        <select
          aria-label="Espessura"
          title="Espessura"
          className="ml-1 h-8 w-[68px] rounded-md border border-input bg-background px-2 text-xs"
          disabled={busy}
          value={
            selectedMarkup?.kind === "ink" && selectedMarkup.opacity < 1
              ? Math.max(1, Math.round(style.width / 4))
              : style.width
          }
          onChange={(e) => setStrokeWidth(Number(e.target.value))}
        >
          {WIDTHS.map((w) => (
            <option key={w} value={w}>
              {w} pt
            </option>
          ))}
        </select>
      )}
      {hasFill && (
        <Button
          size="icon"
          variant={style.fill ? "secondary" : "ghost"}
          className="h-8 w-8"
          title="Preencher a forma"
          aria-label="Preencher a forma"
          aria-pressed={style.fill}
          disabled={busy}
          onClick={toggleFill}
        >
          <PaintBucket />
        </Button>
      )}
      {hasSize && (
        <select
          aria-label="Tamanho do texto"
          title="Tamanho do texto"
          className="ml-1 h-8 w-[68px] rounded-md border border-input bg-background px-2 text-xs"
          disabled={busy}
          value={style.size}
          onChange={(e) => setTextSize(Number(e.target.value))}
        >
          {TEXT_SIZES.map((s) => (
            <option key={s} value={s}>
              {s} pt
            </option>
          ))}
        </select>
      )}
      {selectedMarkup && (
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-destructive"
          title="Apagar marcação (Delete)"
          aria-label="Apagar marcação"
          onClick={() => selected && onRemove(selected.pageId, selected.id)}
        >
          <Trash2 />
        </Button>
      )}
      <span className="mx-1 h-6 w-px bg-border" />
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        title="Desfazer marcação (Ctrl+Z)"
        aria-label="Desfazer marcação"
        disabled={!canUndo || busy}
        onClick={undo}
      >
        <Undo2 />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        title="Refazer marcação (Ctrl+Y)"
        aria-label="Refazer marcação"
        disabled={!canRedo || busy}
        onClick={redo}
      >
        <Redo2 />
      </Button>
      <div className="ml-auto flex items-center gap-2">
        {saving ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Loader2 size={14} className="animate-spin" /> {saving}
          </span>
        ) : count > 0 ? (
          <span className="text-xs text-muted-foreground">
            {count} {count === 1 ? "marcação" : "marcações"}
          </span>
        ) : null}
        <Button size="sm" variant="ghost" onClick={discard} disabled={!count || busy}>
          Descartar
        </Button>
        <Button size="sm" onClick={() => void save()} disabled={!count || busy}>
          Salvar alterações
        </Button>
      </div>
    </div>
  );

  const hint: Partial<Record<Tool, string>> = {
    highlight: "Arraste sobre o texto para realçar",
    underline: "Arraste sobre o texto para sublinhar",
    strike: "Arraste sobre o texto para tachar",
    pen: "Desenhe à mão livre na página",
    marker: "Pinte à mão livre, como um marca-texto",
    rect: "Arraste para desenhar · Shift deixa quadrado",
    ellipse: "Arraste para desenhar · Shift deixa redondo",
    line: "Arraste para desenhar · Shift trava o ângulo",
    arrow: "Arraste para desenhar · Shift trava o ângulo",
    textbox: "Clique onde o texto deve entrar",
    note: "Clique onde o comentário deve ficar",
    select: "Clique para selecionar, arraste para mover · duplo clique edita o texto",
  };

  const banner = (
    <>
      {error && (
        <div
          role="alert"
          className="bg-destructive/10 px-4 py-2 text-sm font-semibold text-destructive"
        >
          {error}
        </div>
      )}
      <div className="bg-primary/10 px-4 py-1.5 text-center text-xs font-semibold text-primary">
        {hint[tool]}
      </div>
    </>
  );

  const dirtyPages = new Set(
    Object.entries(all)
      .filter(([, list]) => list.length)
      .map(([id]) => id),
  );

  return (
    <ViewerShell
      pages={pages}
      toolbar={toolbar}
      banner={banner}
      dirtyPages={dirtyPages}
      startPageId={startPageId}
      renderPage={(page, index, scale) => {
        const list = all[page.id] ?? EMPTY;
        const draft = editing?.pageId === page.id ? editing.draft : undefined;
        return (
          <MarkupPage
            key={page.id}
            page={page}
            number={index + 1}
            scale={scale}
            tool={tool}
            style={drawingStyle}
            markups={draft ? [...list, draft] : list}
            selectedId={selected?.pageId === page.id ? selected.id : undefined}
            editingId={editing?.pageId === page.id ? editing.id : undefined}
            onAdd={onAdd}
            onSelect={onSelect}
            onMove={onMove}
            onRemove={onRemove}
            onEdit={onEdit}
            onText={onText}
            onSelectText={onSelectText}
          />
        );
      }}
    />
  );
}

const EMPTY: Markup[] = [];
