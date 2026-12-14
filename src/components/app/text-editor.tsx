// Aba "Editar texto": visualizador com miniaturas, páginas grandes e caixas
// de texto editáveis. As alterações ficam pendentes até "Salvar alterações",
// que regrava só as páginas mudadas (um passo no desfazer).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Loader2,
  TextCursorInput,
  Underline,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { addSource, imagePageToPdf, loadImage, type PdfPage } from "@/lib/pdf";
import { TextPage, type Draft, type PageStatus } from "@/components/app/text-page";
import { ViewerShell } from "@/components/app/viewer/viewer-shell";
import { useCaretAt } from "@/lib/text-edit/use-caret-at";
import { extractText, TextEditError } from "@/lib/text-edit/client";
import { baselineOffset, FAMILY_LABELS } from "@/lib/text-edit/layout";
import {
  applyCommand,
  domToParagraphs,
  firstStyle,
  paragraphsToHtml,
  sampleBackground,
  selectionStyle,
  type Command,
} from "@/lib/text-edit/rich-text";
import {
  DEFAULT_STYLE,
  type BlockEdit,
  type FontFamily,
  type Matrix,
  type Rect,
  type TextAlign,
  type TextBlock,
  type TextStyle,
} from "@/lib/text-edit/types";

const SIZES = [6, 7, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

type Loaded = {
  sourceKey: string;
  source?: { docId: string; index: number };
  ctm?: Matrix;
  state: PageStatus;
};

const sourceKey = (page: PdfPage) =>
  page.source ? `${page.source.docId}:${page.source.index}` : `img:${page.dataUrl.length}`;

/** Cor do fundo em volta do texto, lida da imagem da página. */
async function coverColor(page: PdfPage, rect: Rect) {
  try {
    const img = await loadImage(page.dataUrl);
    const k = img.naturalWidth / page.width;
    const pad = 4;
    const x = Math.max(0, rect[0] - pad);
    const y = Math.max(0, rect[1] - pad);
    const w = Math.min(page.width - x, rect[2] - rect[0] + pad * 2);
    const h = Math.min(page.height - y, rect[3] - rect[1] + pad * 2);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(w * k));
    canvas.height = Math.max(1, Math.ceil(h * k));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return "#ffffff";
    ctx.drawImage(img, x * k, y * k, w * k, h * k, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return sampleBackground(data, k, [rect[0] - x, rect[1] - y, rect[2] - x, rect[3] - y]);
  } catch {
    return "#ffffff";
  }
}

export type TextEditorHandle = {
  /** Salva o que estiver pendente (usado ao trocar de aba). */
  save: () => Promise<void>;
};

type Props = {
  pages: PdfPage[];
  onApply: (updated: Map<string, PdfPage>) => void;
  /** Página mostrada ao abrir. */
  startPageId?: string | undefined;
  handleRef: { current: TextEditorHandle | null };
};

export function TextEditor({ pages, onApply, handleRef, startPageId }: Props) {
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [drafts, setDrafts] = useState<Record<string, Record<string, Draft>>>({});
  const [active, setActive] = useState<{ pageId: string; draftId: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [selStyle, setSelStyle] = useState<TextStyle | null>(null);
  const [lastStyle, setLastStyle] = useState<TextStyle>(DEFAULT_STYLE);
  const lastStyleRef = useRef(lastStyle);
  lastStyleRef.current = lastStyle;
  const [caret, setCaret] = useState<{ key: string; x: number; y: number } | null>(null);
  const editables = useRef(new Map<string, HTMLDivElement>());
  const savedRange = useRef<Range | null>(null);
  const newCount = useRef(0);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  const dirtyCount = useMemo(
    () =>
      Object.values(drafts).reduce(
        (n, page) => n + Object.values(page).filter((d) => d.dirty).length,
        0,
      ),
    [drafts],
  );

  // --- Leitura do texto das páginas (uma de cada vez, em ordem) -------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const page of pages) {
        if (cancelled) return;
        const key = sourceKey(page);
        const current = loadedRef.current[page.id];
        // Uma leitura interrompida (a lista mudou no meio) é refeita.
        if (current?.sourceKey === key && current.state.status !== "loading") continue;
        setLoaded((all) => ({
          ...all,
          [page.id]: { sourceKey: key, state: { status: "loading" } },
        }));
        let entry: Loaded;
        try {
          let source = page.source;
          if (!source) {
            // Página de imagem: vira um PDF de uma página para receber texto.
            source = { docId: addSource(await imagePageToPdf(page)), index: 0 };
          }
          const text = await extractText(source.docId, source.index);
          entry = {
            sourceKey: key,
            source,
            ctm: text.ctm,
            state: { status: "ready", blocks: page.source ? text.blocks : [] },
          };
        } catch (err) {
          console.error(err);
          const message =
            err instanceof TextEditError && err.code === "password"
              ? "PDF protegido por senha: não dá para editar o texto desta página."
              : "Não foi possível ler o texto desta página.";
          entry = { sourceKey: key, state: { status: "error", message } };
        }
        if (cancelled) return;
        setLoaded((all) => ({ ...all, [page.id]: entry }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pages]);

  // Ao trocar a origem de uma página (salvou, desfez...), as edições dela caem.
  useEffect(() => {
    setDrafts((all) => {
      let changed = false;
      const next: typeof all = {};
      for (const [pageId, pageDrafts] of Object.entries(all)) {
        const page = pages.find((p) => p.id === pageId);
        if (page && loaded[pageId]?.sourceKey === sourceKey(page)) next[pageId] = pageDrafts;
        else changed = true;
      }
      return changed ? next : all;
    });
  }, [pages, loaded]);

  // --- Caixas de texto -------------------------------------------------------
  const registerEditable = useCallback((key: string, el: HTMLDivElement | null) => {
    if (el) editables.current.set(key, el);
    else editables.current.delete(key);
  }, []);

  useCaretAt(
    caret,
    (key) => editables.current.get(key),
    () => setCaret(null),
  );

  const patchDraft = useCallback((pageId: string, draftId: string, patch: Partial<Draft>) => {
    setDrafts((all) => {
      const draft = all[pageId]?.[draftId];
      if (!draft) return all;
      return { ...all, [pageId]: { ...all[pageId], [draftId]: { ...draft, ...patch } } };
    });
  }, []);

  const onActivateBlock = useCallback(
    (page: PdfPage, block: TextBlock, point: { x: number; y: number }) => {
      const style = firstStyle(block.paragraphs, DEFAULT_STYLE);
      // Folga pequena: a fonte da tela pode ser um pouco mais larga.
      let x = block.bbox[0];
      let width = block.bbox[2] - block.bbox[0] + 2;
      let autoWidth: number | undefined;
      if (block.lineRects.length === 1) {
        // Linha solta (título, rótulo): pode crescer até a margem da página.
        const margin = 36;
        if (block.align === "center") {
          const center = (block.bbox[0] + block.bbox[2]) / 2;
          const half = Math.max(width / 2, Math.min(center, page.width - center) - margin);
          x = center - half;
          width = half * 2;
        } else if (block.align === "right") {
          const left = Math.min(block.bbox[0], margin);
          width = Math.max(width, block.bbox[2] + 1 - left);
          x = block.bbox[2] + 1 - width;
        } else {
          const limit = page.width - Math.min(block.bbox[0], 72) - block.bbox[0];
          if (limit > width) autoWidth = limit;
        }
      }
      const draft: Draft = {
        id: block.id,
        origin: block,
        x,
        top: block.baseline - baselineOffset(style, block.lineHeight),
        width,
        autoWidth,
        align: block.align,
        lineHeight: block.lineHeight,
        base: style,
        html: paragraphsToHtml(block.paragraphs, style),
        cover: "#ffffff",
        deleted: false,
        dirty: false,
      };
      setDrafts((all) => ({ ...all, [page.id]: { ...all[page.id], [block.id]: draft } }));
      setActive({ pageId: page.id, draftId: block.id });
      setCaret({ key: `${page.id}/${block.id}`, ...point });
      void coverColor(page, block.bbox).then((cover) => patchDraft(page.id, block.id, { cover }));
    },
    [patchDraft],
  );

  const onAddAt = useCallback((page: PdfPage, x: number, y: number) => {
    const id = `novo-${++newCount.current}`;
    // Parágrafo novo: mesma fonte e tamanho do último texto, sem o resto.
    const { family, size } = lastStyleRef.current;
    const style: TextStyle = { ...DEFAULT_STYLE, family, size };
    const lineHeight = 1.2;
    const draft: Draft = {
      id,
      x,
      top: y - baselineOffset(style, lineHeight),
      width: 24,
      autoWidth: Math.max(60, page.width - x - 36),
      align: "left",
      lineHeight,
      base: style,
      html: paragraphsToHtml([[{ ...style, text: "" }]], style),
      cover: "transparent",
      deleted: false,
      dirty: true,
    };
    setDrafts((all) => ({ ...all, [page.id]: { ...all[page.id], [id]: draft } }));
    setActive({ pageId: page.id, draftId: id });
    setCaret({ key: `${page.id}/${id}`, x: -1, y: -1 });
    setAdding(false);
  }, []);

  const onFocusDraft = useCallback((pageId: string, draftId: string) => {
    setActive({ pageId, draftId });
  }, []);

  const onBlurDraft = useCallback((pageId: string, draftId: string) => {
    // A barra de ferramentas não tira o foco (mousedown cancelado); o seletor
    // de fonte/tamanho tira, então a caixa continua "ativa" até outro clique.
    setTimeout(() => {
      const focused = document.activeElement;
      if (focused?.closest("[data-text-toolbar]")) return;
      setActive((a) => (a?.pageId === pageId && a.draftId === draftId ? null : a));
      setDrafts((all) => {
        const draft = all[pageId]?.[draftId];
        // Clicou e saiu sem mudar nada: volta ao original.
        if (!draft || draft.dirty) return all;
        const { [draftId]: _, ...rest } = all[pageId]!;
        return { ...all, [pageId]: rest };
      });
    }, 0);
  }, []);

  const onInputDraft = useCallback((pageId: string, draftId: string) => {
    setDrafts((all) => {
      const draft = all[pageId]?.[draftId];
      if (!draft || draft.dirty) return all;
      return { ...all, [pageId]: { ...all[pageId], [draftId]: { ...draft, dirty: true } } };
    });
  }, []);

  const onDeleteDraft = useCallback((pageId: string, draftId: string) => {
    setDrafts((all) => {
      const draft = all[pageId]?.[draftId];
      if (!draft) return all;
      if (!draft.origin) {
        // Parágrafo novo: só some.
        const { [draftId]: _, ...rest } = all[pageId]!;
        return { ...all, [pageId]: rest };
      }
      return {
        ...all,
        [pageId]: { ...all[pageId], [draftId]: { ...draft, deleted: true, dirty: true } },
      };
    });
    setActive(null);
  }, []);

  // Estilo no cursor, para a barra de ferramentas.
  const activeEl = active ? editables.current.get(`${active.pageId}/${active.draftId}`) : undefined;
  useEffect(() => {
    const update = () => {
      const el = active ? editables.current.get(`${active.pageId}/${active.draftId}`) : undefined;
      const selection = window.getSelection();
      if (el && selection?.rangeCount && el.contains(selection.anchorNode)) {
        savedRange.current = selection.getRangeAt(0).cloneRange();
        const style = selectionStyle(el);
        setSelStyle(style);
        if (style) setLastStyle(style);
      } else if (!el) setSelStyle(null);
    };
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [active]);

  function run(command: Command) {
    if (!active || !activeEl) return;
    applyCommand(activeEl, command, savedRange.current);
    onInputDraft(active.pageId, active.draftId);
    const style = selectionStyle(activeEl);
    if (style) {
      setSelStyle(style);
      setLastStyle(style);
    }
  }

  function setAlign(align: TextAlign) {
    if (!active) return;
    patchDraft(active.pageId, active.draftId, { align, dirty: true });
    activeEl?.focus({ preventScroll: true });
  }

  const activeDraft = active ? drafts[active.pageId]?.[active.draftId] : undefined;

  // --- Salvar / descartar ----------------------------------------------------
  const save = useCallback(async () => {
    const work = pages.filter((page) => Object.values(drafts[page.id] ?? {}).some((d) => d.dirty));
    if (!work.length) return;
    setSaving("Salvando alterações...");
    setError("");
    const updated = new Map<string, PdfPage>();
    try {
      // Carregado só na hora de salvar (pdf-lib e o desenho do texto).
      const { applyPageEdits } = await import("@/lib/text-edit/apply");
      for (const [i, page] of work.entries()) {
        setSaving(`Salvando página ${i + 1} de ${work.length}...`);
        const info = loaded[page.id];
        if (!info?.source || !info.ctm) continue;
        const edits: BlockEdit[] = [];
        for (const draft of Object.values(drafts[page.id] ?? {})) {
          if (!draft.dirty) continue;
          const el = editables.current.get(`${page.id}/${draft.id}`);
          const paragraphs = draft.deleted || !el ? [] : domToParagraphs(el);
          const redact = draft.origin?.lineRects ?? [];
          if (!paragraphs.length && !redact.length) continue;
          edits.push({
            x: draft.x,
            top: draft.top,
            // Caixa automática: a largura que ela tem na tela (+1 de folga).
            width:
              draft.autoWidth && el ? Math.min(draft.autoWidth, el.offsetWidth + 1) : draft.width,
            align: draft.align,
            lineHeight: draft.lineHeight,
            paragraphs,
            redact,
          });
        }
        if (!edits.length) continue;
        updated.set(page.id, await applyPageEdits(page, info.source, info.ctm, edits));
      }
      setDrafts({});
      setActive(null);
      if (updated.size) onApply(updated);
    } catch (err) {
      console.error(err);
      setError("Não foi possível salvar as alterações. Tente de novo.");
    } finally {
      setSaving("");
    }
  }, [drafts, loaded, onApply, pages]);

  useEffect(() => {
    handleRef.current = { save };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, save]);

  function discard() {
    setDrafts({});
    setActive(null);
    setError("");
  }

  // Ctrl+S salva; Esc sai do modo "adicionar parágrafo".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      } else if (e.key === "Escape") setAdding(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const style = selStyle ?? (activeDraft ? lastStyle : null);
  const disabled = !activeDraft || activeDraft.deleted || !!saving;
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const sizeOptions =
    style && !SIZES.includes(style.size) ? [...SIZES, style.size].sort((a, b) => a - b) : SIZES;

  const toolbar = (
    <div
      data-text-toolbar
      className="flex flex-wrap items-center gap-1.5 border-b border-border bg-card px-3 py-2"
    >
      <Button
        size="sm"
        variant={adding ? "default" : "ghost"}
        onMouseDown={keep}
        onClick={() => setAdding((v) => !v)}
        title="Clique e depois clique na página onde o texto deve entrar"
        disabled={!!saving}
      >
        <TextCursorInput /> Adicionar parágrafo
      </Button>
      <span className="mx-1 h-6 w-px bg-border" />
      <select
        aria-label="Fonte"
        className="h-8 w-44 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
        disabled={disabled}
        value={style?.family ?? ""}
        onChange={(e) => run({ kind: "family", value: e.target.value as FontFamily })}
        title={
          activeDraft?.origin?.fontName
            ? `Fonte original: ${activeDraft.origin.fontName}`
            : undefined
        }
      >
        {!style && <option value="">Fonte</option>}
        {(Object.keys(FAMILY_LABELS) as FontFamily[]).map((f) => (
          <option key={f} value={f}>
            {FAMILY_LABELS[f]}
          </option>
        ))}
      </select>
      <select
        aria-label="Tamanho da fonte"
        className="h-8 w-[72px] rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
        disabled={disabled}
        value={style?.size ?? ""}
        onChange={(e) => run({ kind: "size", value: Number(e.target.value) })}
      >
        {!style && <option value="">Tam.</option>}
        {sizeOptions.map((s) => (
          <option key={s} value={s}>
            {String(s).replace(".", ",")}
          </option>
        ))}
      </select>
      <span className="mx-1 h-6 w-px bg-border" />
      {(
        [
          ["bold", Bold, "Negrito (Ctrl+B)", style?.bold],
          ["italic", Italic, "Itálico (Ctrl+I)", style?.italic],
          ["underline", Underline, "Sublinhado (Ctrl+U)", style?.underline],
        ] as const
      ).map(([kind, Icon, label, on]) => (
        <Button
          key={kind}
          size="icon"
          variant={on ? "secondary" : "ghost"}
          className="h-8 w-8"
          title={label}
          aria-label={label}
          aria-pressed={!!on}
          disabled={disabled}
          onMouseDown={keep}
          onClick={() => run({ kind })}
        >
          <Icon />
        </Button>
      ))}
      <label
        title="Cor do texto"
        className={`relative flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent ${disabled ? "pointer-events-none opacity-50" : "cursor-pointer"}`}
      >
        <span className="text-sm font-bold" style={{ color: style?.color ?? "currentColor" }}>
          A
        </span>
        <span
          className="absolute bottom-1 left-2 right-2 h-1 rounded-full"
          style={{ background: style?.color ?? "currentColor" }}
        />
        <input
          type="color"
          aria-label="Cor do texto"
          className="absolute inset-0 cursor-pointer opacity-0"
          disabled={disabled}
          value={style?.color ?? "#000000"}
          onChange={(e) => run({ kind: "color", value: e.target.value })}
        />
      </label>
      <span className="mx-1 h-6 w-px bg-border" />
      {(
        [
          ["left", AlignLeft, "Alinhar à esquerda"],
          ["center", AlignCenter, "Centralizar"],
          ["right", AlignRight, "Alinhar à direita"],
          ["justify", AlignJustify, "Justificar"],
        ] as const
      ).map(([align, Icon, label]) => (
        <Button
          key={align}
          size="icon"
          variant={activeDraft?.align === align ? "secondary" : "ghost"}
          className="h-8 w-8"
          title={label}
          aria-label={label}
          aria-pressed={activeDraft?.align === align}
          disabled={disabled}
          onMouseDown={keep}
          onClick={() => setAlign(align)}
        >
          <Icon />
        </Button>
      ))}
      <div className="ml-auto flex items-center gap-2">
        {saving ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Loader2 size={14} className="animate-spin" /> {saving}
          </span>
        ) : dirtyCount > 0 ? (
          <span className="text-xs text-muted-foreground">
            {dirtyCount} {dirtyCount === 1 ? "alteração" : "alterações"}
          </span>
        ) : null}
        <Button size="sm" variant="ghost" onClick={discard} disabled={!dirtyCount || !!saving}>
          Descartar
        </Button>
        <Button size="sm" onClick={() => void save()} disabled={!dirtyCount || !!saving}>
          Salvar alterações
        </Button>
      </div>
    </div>
  );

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
      {adding && (
        <div className="bg-primary/10 px-4 py-1.5 text-center text-xs font-semibold text-primary">
          Clique na página onde o novo texto deve começar · Esc cancela
        </div>
      )}
    </>
  );

  const dirtyPages = new Set(
    Object.entries(drafts)
      .filter(([, list]) => Object.values(list).some((d) => d.dirty))
      .map(([id]) => id),
  );

  return (
    <ViewerShell
      pages={pages}
      toolbar={toolbar}
      banner={banner}
      dirtyPages={dirtyPages}
      startPageId={startPageId}
      renderPage={(page, index, scale) => (
        <TextPage
          key={page.id}
          page={page}
          number={index + 1}
          scale={scale}
          state={loaded[page.id]?.state}
          drafts={drafts[page.id]}
          activeId={active?.pageId === page.id ? active.draftId : undefined}
          adding={adding}
          registerEditable={registerEditable}
          onActivateBlock={onActivateBlock}
          onAddAt={onAddAt}
          onFocusDraft={onFocusDraft}
          onBlurDraft={onBlurDraft}
          onInputDraft={onInputDraft}
          onChangeDraft={patchDraft}
          onDeleteDraft={onDeleteDraft}
        />
      )}
    />
  );
}
