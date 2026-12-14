import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownUp,
  Check,
  Copy,
  FilePenLine,
  FilePlus2,
  FileText,
  GripHorizontal,
  LayoutGrid,
  Loader2,
  LockKeyhole,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Redo2,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  chunk,
  formatBytes,
  type ExportOptions,
  type ExportQuality,
  type PdfPage,
} from "@/lib/pdf";

const QUALITY_OPTIONS: { id: ExportQuality; label: string; hint: string }[] = [
  {
    id: "original",
    label: "Original",
    hint: "Mantém texto selecionável e qualidade máxima.",
  },
  {
    id: "media",
    label: "Média",
    hint: "Páginas viram imagem (~108 dpi). Reduz PDFs escaneados ou com muitas fotos; em PDFs só de texto o arquivo pode até crescer.",
  },
  {
    id: "baixa",
    label: "Baixa",
    hint: "Imagens bem leves (~72 dpi), para PDFs escaneados. O texto perde nitidez.",
  },
];
import { pageImageProps } from "@/components/app/page-image";
import { parsePageRange } from "@/lib/page-range";
import { usePageDrag } from "@/components/app/use-page-drag";
import { TextEditor, type TextEditorHandle } from "@/components/app/text-editor";

type EditorProps = {
  pages: PdfPage[];
  fileNames: string[];
  outputName: string;
  progress: string;
  /** Mensagem de progresso da exportação; vazia quando parada. */
  exporting: string;
  exportOptions: ExportOptions;
  onExportOptions: (options: ExportOptions) => void;
  lastExport: { fileName: string; size: number } | undefined;
  error: string;
  selectedCount: number;
  onOutputName: (value: string) => void;
  onAdd: () => void;
  onClear: () => void;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onRotate: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
  onAnnotate: (page: PdfPage) => void;
  onPreview: (page: PdfPage) => void;
  onExport: () => void;
  onMove: (id: string, to: number) => void;
  onSelectIndices: (indices: Set<number>) => void;
  onRotateSelected: (delta: number) => void;
  onRemoveSelected: () => void;
  onReverse: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Troca páginas pela versão com o texto editado (um passo no desfazer). */
  onReplacePages: (updated: Map<string, PdfPage>) => void;
};

export function EditorView({
  pages,
  fileNames,
  outputName,
  progress,
  exporting,
  exportOptions,
  onExportOptions,
  lastExport,
  error,
  selectedCount,
  onOutputName,
  onAdd,
  onClear,
  onToggle,
  onToggleAll,
  onRotate,
  onRemove,
  onDuplicate,
  onAnnotate,
  onPreview,
  onExport,
  onMove,
  onSelectIndices,
  onRotateSelected,
  onRemoveSelected,
  onReverse,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onReplacePages,
}: EditorProps) {
  const [mode, setMode] = useState<"organize" | "text">("organize");
  const textHandle = useRef<TextEditorHandle | null>(null);
  const showText = mode === "text" && pages.length > 0;
  const processing = progress !== "";
  const allSelected = pages.length > 0 && selectedCount === pages.length;
  const splitMode =
    exportOptions.splitEvery === 0 ? "single" : exportOptions.splitEvery === 1 ? "each" : "chunk";
  const [lastChunk, setLastChunk] = useState(Math.max(2, exportOptions.splitEvery));
  const fileCount = selectedCount
    ? chunk(new Array(selectedCount).fill(0), exportOptions.splitEvery).length
    : 0;
  const [editing, setEditing] = useState(false);
  const [range, setRange] = useState("");
  const [rangeError, setRangeError] = useState("");
  const [zoom, setZoom] = useState(220);
  const gridRef = useRef<HTMLDivElement>(null);
  const byId = new Map(pages.map((page) => [page.id, page]));
  const { drag, order, ghostRef, handleProps, snapshot, announce } = usePageDrag(
    pages.map((page) => page.id),
    gridRef,
    onMove,
  );
  const ghostPage = drag ? byId.get(drag.id) : undefined;
  // A grade só existe com páginas; refaz o listener quando ela aparece.
  const hasPages = pages.length > 0;
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      setZoom((z) => Math.min(640, Math.max(120, z * Math.exp(-dy * 0.0015))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasPages, showText]);

  async function chooseMode(next: "organize" | "text") {
    if (next === mode) return;
    // Sair da edição de texto salva o que estiver pendente (dá para desfazer).
    if (mode === "text") await textHandle.current?.save();
    setMode(next);
  }

  const tabs = pages.length > 0 && (
    <div
      role="tablist"
      aria-label="Modo de edição"
      className="sticky top-[76px] z-10 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-card/95 px-3 backdrop-blur sm:px-5"
    >
      {(
        [
          ["organize", LayoutGrid, "Organizar"],
          ["text", Type, "Editar texto"],
        ] as const
      ).map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={(showText ? "text" : "organize") === id}
          onClick={() => void chooseMode(id)}
          className={`relative flex h-full items-center gap-2 px-3 text-sm font-semibold transition ${(showText ? "text" : "organize") === id ? "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary" : "text-muted-foreground hover:text-foreground"}`}
        >
          <Icon size={16} /> {label}
        </button>
      ))}
    </div>
  );

  if (showText) {
    return (
      <div className="flex h-[calc(100dvh-76px)] flex-col">
        {tabs}
        <TextEditor pages={pages} onApply={onReplacePages} handleRef={textHandle} />
      </div>
    );
  }

  return (
    <>
      {tabs}
      <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10">
        <div className="mb-8">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-primary">
            <FilePenLine size={15} /> Editor
          </span>
          <h2 className="mt-3 text-3xl font-extrabold">Organize seu PDF</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Carregue PDFs ou imagens, gire, anote e selecione as páginas da nova versão.
          </p>
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
          <section className="rounded-lg border border-border bg-card p-5 shadow-sm sm:p-7">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold">Páginas do documento</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {pages.length} {pages.length === 1 ? "página" : "páginas"} · segure Ctrl e use a
                  rodinha do mouse para zoom
                </p>
              </div>
              {(pages.length > 0 || canUndo || canRedo) && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8 rounded-r-none"
                      onClick={onUndo}
                      disabled={!canUndo}
                      title="Desfazer (Ctrl+Z)"
                      aria-label="Desfazer"
                    >
                      <Undo2 />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      className="-ml-px h-8 w-8 rounded-l-none"
                      onClick={onRedo}
                      disabled={!canRedo}
                      title="Refazer (Ctrl+Y)"
                      aria-label="Refazer"
                    >
                      <Redo2 />
                    </Button>
                  </div>
                  {pages.length > 0 && (
                    <>
                      <Button
                        variant={editing ? "default" : "outline"}
                        size="sm"
                        onClick={() => setEditing((v) => !v)}
                      >
                        {editing ? <Check /> : <Pencil />} {editing ? "Concluir" : "Editar"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={onAdd} disabled={processing}>
                        <Plus /> Adicionar arquivos
                      </Button>
                      <Button variant="outline" size="sm" onClick={onToggleAll}>
                        {allSelected ? <X /> : <Check />}{" "}
                        {allSelected ? "Desmarcar todas" : "Selecionar todas"}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
            {editing && (
              <p className="mb-4 rounded-md bg-accent p-3 text-xs font-semibold text-accent-foreground">
                Modo edição: segure o botão “Arrastar” embaixo da página e leve até a nova posição.
                Também dá para girar, anotar, duplicar e remover.
              </p>
            )}
            {editing && pages.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-border p-3 text-xs">
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const result = parsePageRange(range, pages.length);
                    if ("error" in result) setRangeError(result.error);
                    else {
                      setRangeError("");
                      onSelectIndices(result.indices);
                    }
                  }}
                >
                  <label htmlFor="page-range" className="font-semibold">
                    Marcar páginas
                  </label>
                  <input
                    id="page-range"
                    value={range}
                    onChange={(event) => {
                      setRange(event.target.value);
                      setRangeError("");
                    }}
                    placeholder="ex.: 1-3, 5, 8-"
                    aria-invalid={rangeError !== ""}
                    aria-describedby={rangeError ? "page-range-error" : undefined}
                    className="h-8 w-32 rounded-md border border-input bg-background px-2 text-sm aria-[invalid=true]:border-destructive"
                  />
                  <Button type="submit" size="sm" variant="outline">
                    Marcar
                  </Button>
                  {rangeError && (
                    <span id="page-range-error" role="alert" className="w-full text-destructive">
                      {rangeError}
                    </span>
                  )}
                </form>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 font-semibold">
                    {selectedCount} {selectedCount === 1 ? "marcada" : "marcadas"}:
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={!selectedCount}
                    onClick={() => onRotateSelected(-90)}
                    title="Girar marcadas à esquerda"
                    aria-label="Girar marcadas à esquerda"
                  >
                    <RotateCcw />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={!selectedCount}
                    onClick={() => onRotateSelected(90)}
                    title="Girar marcadas à direita"
                    aria-label="Girar marcadas à direita"
                  >
                    <RotateCw />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    disabled={!selectedCount}
                    onClick={onRemoveSelected}
                  >
                    <Trash2 /> Remover marcadas
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    snapshot();
                    onReverse();
                  }}
                  disabled={pages.length < 2}
                  title="Inverter a ordem de todas as páginas"
                >
                  <ArrowDownUp /> Inverter ordem
                </Button>
              </div>
            )}
            {processing && (
              <div
                role="status"
                className="mb-4 flex items-center gap-2 rounded-md bg-accent p-4 text-sm font-semibold text-accent-foreground"
              >
                <Loader2 className="animate-spin" size={16} /> {progress}
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-md bg-destructive/10 p-4 text-sm font-semibold text-destructive"
              >
                {error}
              </div>
            )}
            {!processing && !pages.length && (
              <button
                onClick={onAdd}
                className="flex min-h-56 w-full flex-col items-center justify-center rounded-lg border border-dashed border-input bg-muted/40 px-4 text-center text-muted-foreground transition hover:bg-accent"
              >
                <Upload size={32} />
                <strong className="mt-4 text-sm text-foreground">
                  Escolha ou arraste arquivos para cá
                </strong>
                <span className="mt-1 text-xs">PDF, JPG, PNG ou WebP · vários de uma vez</span>
              </button>
            )}
            {pages.length > 0 && (
              <div
                ref={gridRef}
                className="relative grid gap-3"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${Math.round(zoom)}px, 1fr))`,
                }}
              >
                {order.map((id, index) => {
                  const page = byId.get(id)!;
                  const isSlot = drag?.id === id;
                  return (
                    <article
                      key={page.id}
                      data-page-id={page.id}
                      className={`relative rounded-lg border p-3 transition-colors ${isSlot ? "border-2 border-dashed border-primary bg-primary/5" : page.checked ? "border-primary bg-accent/50" : "border-border bg-card"}`}
                    >
                      {isSlot && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 text-primary">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-sm font-extrabold text-primary-foreground shadow-md">
                            {index + 1}
                          </span>
                          <span className="animate-pulse text-xs font-bold uppercase">
                            Solte aqui
                          </span>
                        </div>
                      )}
                      <div className={isSlot ? "invisible" : undefined}>
                        {editing && (
                          <span className="absolute left-2 top-2 z-10 rounded bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                            {index + 1}
                          </span>
                        )}
                        <button
                          onClick={() => onPreview(page)}
                          className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-md bg-muted"
                          aria-label={`Ampliar ${page.name}`}
                        >
                          <img
                            {...pageImageProps(page, {
                              transform: `rotate(${page.rotation}deg)${page.rotation % 180 ? " scale(0.75)" : ""}`,
                            })}
                            alt={page.name}
                            draggable={false}
                            className="max-h-full max-w-full object-contain transition-transform"
                          />
                        </button>
                        {editing && (
                          <div className="mt-2 flex flex-wrap justify-between gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Girar à esquerda"
                              aria-label="Girar à esquerda"
                              onClick={() => onRotate(page.id, -90)}
                            >
                              <RotateCcw />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Girar à direita"
                              aria-label="Girar à direita"
                              onClick={() => onRotate(page.id, 90)}
                            >
                              <RotateCw />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Anotar página"
                              aria-label="Anotar página"
                              onClick={() => onAnnotate(page)}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Duplicar página"
                              aria-label="Duplicar página"
                              onClick={() => onDuplicate(page.id)}
                            >
                              <Copy />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive"
                              title="Remover página"
                              aria-label="Remover página"
                              onClick={() => onRemove(page.id)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        )}
                        <button
                          onClick={() => onToggle(page.id)}
                          className="mt-2 flex w-full items-center gap-2 text-left text-xs font-semibold"
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${page.checked ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}
                          >
                            {page.checked && <Check size={13} />}
                          </span>
                          <span className="truncate">{page.name}</span>
                        </button>
                        {editing && pages.length > 1 && (
                          <button
                            type="button"
                            {...handleProps(page.id)}
                            title="Segure e arraste para mudar a ordem (ou use as setas do teclado)"
                            aria-label={`Mover ${page.name}, posição ${index + 1} de ${pages.length}. Use as setas para mudar a ordem.`}
                            className="group mt-2 flex w-full cursor-grab touch-none select-none items-center justify-center gap-1.5 rounded-md border border-dashed border-input py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing active:scale-95"
                          >
                            <GripHorizontal
                              size={15}
                              className="transition group-hover:scale-110"
                            />
                            Arrastar
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <p className="sr-only" role="status" aria-live="polite">
              {announce}
            </p>
            {drag &&
              ghostPage &&
              createPortal(
                <div
                  ref={ghostRef}
                  aria-hidden
                  className="pointer-events-none fixed left-0 top-0 z-[100]"
                  style={{ width: drag.width }}
                >
                  <div className="relative rounded-lg border-2 border-primary bg-card p-3 shadow-2xl ring-4 ring-primary/20">
                    <span className="absolute left-2 top-2 z-10 rounded bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                      {drag.over + 1}
                    </span>
                    <div className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-md bg-muted">
                      <img
                        {...pageImageProps(ghostPage, {
                          transform: `rotate(${ghostPage.rotation}deg)${ghostPage.rotation % 180 ? " scale(0.75)" : ""}`,
                        })}
                        alt=""
                        draggable={false}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 truncate text-xs font-semibold">
                      <GripHorizontal size={14} className="shrink-0 text-primary" />
                      <span className="truncate">{ghostPage.name}</span>
                    </p>
                  </div>
                </div>,
                document.body,
              )}
          </section>
          <aside className="space-y-4">
            <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-md bg-accent text-primary">
                  <FileText />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold">Seus documentos</h3>
                  <p className="text-xs text-muted-foreground">
                    {fileNames.length
                      ? `${fileNames.length} ${fileNames.length === 1 ? "arquivo carregado" : "arquivos carregados"}`
                      : "Nenhum arquivo selecionado"}
                  </p>
                </div>
              </div>
              {fileNames.length > 0 && (
                <ul className="mt-4 max-h-40 space-y-1.5 overflow-auto text-xs">
                  {fileNames.map((name, index) => (
                    <li
                      key={`${name}-${index}`}
                      className="flex items-center gap-2 truncate text-muted-foreground"
                      title={name}
                    >
                      <FileText size={13} className="shrink-0 text-primary" />
                      <span className="truncate">{name}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="outline"
                className="mt-4 w-full"
                onClick={onAdd}
                disabled={processing}
              >
                <Plus /> {pages.length ? "Adicionar mais arquivos" : "Escolher arquivos"}
              </Button>
              {pages.length > 0 && (
                <Button
                  variant="ghost"
                  className="mt-2 w-full"
                  onClick={onClear}
                  disabled={processing}
                >
                  <Trash2 /> Limpar tudo
                </Button>
              )}
            </section>
            <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
              <h3 className="text-sm font-bold">Nova versão</h3>
              <label
                htmlFor="output-name"
                className="mt-5 block text-xs font-semibold text-muted-foreground"
              >
                Nome do arquivo
              </label>
              <div className="mt-2 flex items-center rounded-md border border-input bg-background px-3 focus-within:ring-1 focus-within:ring-ring">
                <input
                  id="output-name"
                  value={outputName}
                  onChange={(event) => onOutputName(event.target.value)}
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
                />
                <span className="text-xs text-muted-foreground">
                  {fileCount > 1 ? ".zip" : ".pdf"}
                </span>
              </div>

              <fieldset className="mt-5">
                <legend className="text-xs font-semibold text-muted-foreground">Qualidade</legend>
                <div
                  className="mt-2 grid grid-cols-3 gap-1 rounded-md bg-muted p-1"
                  role="radiogroup"
                >
                  {QUALITY_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={exportOptions.quality === option.id}
                      onClick={() => onExportOptions({ ...exportOptions, quality: option.id })}
                      className={`rounded px-2 py-1.5 text-xs font-semibold transition ${exportOptions.quality === option.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  {QUALITY_OPTIONS.find((o) => o.id === exportOptions.quality)?.hint}
                </p>
              </fieldset>

              <label
                htmlFor="split-mode"
                className="mt-5 block text-xs font-semibold text-muted-foreground"
              >
                Arquivos
              </label>
              <div className="mt-2 flex gap-2">
                <select
                  id="split-mode"
                  value={splitMode}
                  onChange={(event) => {
                    const mode = event.target.value;
                    onExportOptions({
                      ...exportOptions,
                      splitEvery:
                        mode === "single" ? 0 : mode === "each" ? 1 : Math.max(2, lastChunk),
                    });
                  }}
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="single">Um único PDF</option>
                  <option value="each">Um PDF por página</option>
                  <option value="chunk">Um PDF a cada N páginas</option>
                </select>
                {splitMode === "chunk" && (
                  <input
                    type="number"
                    min={2}
                    aria-label="Páginas por arquivo"
                    value={exportOptions.splitEvery}
                    onChange={(event) => {
                      const n = Math.max(2, Math.floor(Number(event.target.value) || 2));
                      setLastChunk(n);
                      onExportOptions({ ...exportOptions, splitEvery: n });
                    }}
                    className="h-9 w-16 rounded-md border border-input bg-background px-2 text-sm"
                  />
                )}
              </div>

              <div className="my-5 space-y-2 border-y border-border py-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Páginas selecionadas</span>
                  <strong>
                    {selectedCount} de {pages.length}
                  </strong>
                </div>
                {fileCount > 1 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Arquivos gerados</span>
                    <strong>{fileCount} (em um .zip)</strong>
                  </div>
                )}
              </div>
              <Button
                className="w-full"
                disabled={!selectedCount || processing || exporting !== ""}
                onClick={onExport}
              >
                {exporting ? <Loader2 className="animate-spin" /> : <FilePlus2 />}{" "}
                {exporting || (fileCount > 1 ? `Gerar ${fileCount} PDFs` : "Gerar novo PDF")}
              </Button>
              {lastExport && !exporting && (
                <p
                  role="status"
                  className="mt-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-foreground"
                >
                  <Check size={14} className="text-primary" />
                  <span className="truncate" title={lastExport.fileName}>
                    {lastExport.fileName}
                  </span>
                  <span className="shrink-0 font-normal text-muted-foreground">
                    · {formatBytes(lastExport.size)}
                  </span>
                </p>
              )}
              <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
                <LockKeyhole size={12} /> Processamento seguro no navegador
              </p>
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
