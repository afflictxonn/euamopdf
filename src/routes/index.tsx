import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Upload } from "lucide-react";
import { APP_NAME } from "@/components/brand";
import { CursorFx } from "@/components/fx";
import { Sidebar, TopBar, type View } from "@/components/shell";
import { ConvertView } from "@/components/app/convert-view";
import { EditorView } from "@/components/app/editor-view";
import { HelpDialog } from "@/components/app/help-dialog";
import { HomeView } from "@/components/app/home-view";
import { PreviewDialog } from "@/components/app/preview-dialog";
import { SecurityView } from "@/components/app/security-view";
import { useHistory } from "@/lib/use-history";
import {
  ACCEPTED_FILES,
  exportPages,
  type ExportOptions,
  imageFileToPage,
  isPdf,
  isSupportedImage,
  clearSources,
  PasswordCancelledError,
  pdfFileToPages,
  sanitizeFileName,
  uid,
  type PdfPage,
} from "@/lib/pdf";

/** API de "file handling" de apps instalados (Chrome/Edge). */
type LaunchQueue = {
  setConsumer: (consumer: (params: { files?: FileSystemFileHandle[] }) => void) => void;
};

const DEFAULT_OUTPUT_NAME = "documento-editado";

const VIEW_TITLES: Record<View, { crumb: string; title: string }> = {
  home: { crumb: "início", title: "Visão geral" },
  editor: { crumb: "documentos", title: "Editar PDF" },
  convert: { crumb: "conversor", title: "Converter arquivos" },
  security: { crumb: "segurança", title: "Segurança" },
};

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${APP_NAME} — Editor de PDF online e privado` },
      {
        name: "description",
        content: "Edite, organize e exporte páginas de documentos PDF com facilidade.",
      },
      { property: "og:title", content: `${APP_NAME} — Editor de PDF` },
      {
        property: "og:description",
        content: "Edite, organize e exporte páginas de documentos PDF com facilidade.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [view, setView] = useState<View>("home");
  // Páginas com desfazer/refazer (Ctrl+Z / Ctrl+Y).
  const history = useHistory<PdfPage[]>([]);
  const pages = history.value;
  const setPages = history.update;
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [outputName, setOutputName] = useState(DEFAULT_OUTPUT_NAME);
  const [progress, setProgress] = useState("");
  const [exporting, setExporting] = useState("");
  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    quality: "original",
    splitEvery: 0,
  });
  const [lastExport, setLastExport] = useState<{ fileName: string; size: number }>();
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<PdfPage>();
  const [dropping, setDropping] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [convertQueue, setConvertQueue] = useState<File[]>([]);

  // App instalado: PDFs abertos pelo sistema ("Abrir com → EuAmoPDF") chegam aqui.
  const processFilesRef = useRef(processFiles);
  processFilesRef.current = processFiles;
  useEffect(() => {
    const launchQueue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
    launchQueue?.setConsumer(async (params) => {
      const handles = params.files ?? [];
      if (!handles.length) return;
      const files = await Promise.all(handles.map((handle) => handle.getFile()));
      void processFilesRef.current(files);
    });
  }, []);

  // Ctrl+Z / Ctrl+Y (ou Ctrl+Shift+Z) no editor, fora de campos de texto e diálogos.
  const { undo, redo } = history;
  useEffect(() => {
    if (view !== "editor" || preview || helpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, preview, helpOpen, undo, redo]);
  const dragDepth = useRef(0);
  const busy = useRef(false);

  const processing = progress !== "";
  const selectedCount = pages.filter((page) => page.checked).length;

  function openPicker() {
    setView("editor");
    setMobileOpen(false);
    inputRef.current?.click();
  }

  async function processFiles(files: File[]) {
    if (!files.length || busy.current) return;
    setView("editor");
    setMobileOpen(false);
    const supported = files.filter((file) => isPdf(file) || isSupportedImage(file));
    const ignored = files.length - supported.length;
    if (!supported.length) {
      setError("Formato não suportado. Envie arquivos PDF, JPG, PNG ou WebP.");
      return;
    }
    busy.current = true;
    setError("");
    setProgress("Preparando arquivos...");
    const loaded: string[] = [];
    const failed: string[] = [];
    const cancelled: string[] = [];
    for (const file of supported) {
      try {
        let newPages: PdfPage[];
        if (isPdf(file)) {
          newPages = await pdfFileToPages(file, setProgress);
        } else {
          setProgress(`Lendo ${file.name}`);
          newPages = [await imageFileToPage(file)];
        }
        // Mostra as páginas de cada arquivo assim que ficam prontas.
        setPages((items) => [...items, ...newPages]);
        loaded.push(file.name);
      } catch (err) {
        if (err instanceof PasswordCancelledError) {
          cancelled.push(file.name);
        } else {
          console.error(err);
          failed.push(file.name);
        }
      }
    }
    if (loaded.length) {
      // Sugere o nome do primeiro arquivo para a nova versão.
      if (!fileNames.length && outputName === DEFAULT_OUTPUT_NAME) {
        setOutputName(`${sanitizeFileName(loaded[0]!.replace(/\.[^.]+$/, ""))}-editado`);
      }
      setFileNames((names) => [...names, ...loaded]);
    }
    const problems: string[] = [];
    if (failed.length) problems.push(`Não foi possível abrir: ${failed.join(", ")}.`);
    if (cancelled.length)
      problems.push(`Sem a senha, não foi possível abrir: ${cancelled.join(", ")}.`);
    if (ignored) problems.push(`${ignored} arquivo(s) ignorado(s) por formato não suportado.`);
    setError(problems.join(" "));
    setProgress("");
    busy.current = false;
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void processFiles(files);
  }

  async function exportPdf() {
    const selected = pages.filter((page) => page.checked);
    if (!selected.length || exporting) return;
    setExporting("Preparando...");
    setError("");
    setLastExport(undefined);
    try {
      setLastExport(
        await exportPages(selected, outputName || DEFAULT_OUTPUT_NAME, exportOptions, setExporting),
      );
    } catch (err) {
      console.error(err);
      setError("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setExporting("");
    }
  }

  function clearAll() {
    history.reset([]);
    clearSources();
    setFileNames([]);
    setError("");
    setOutputName(DEFAULT_OUTPUT_NAME);
  }

  function duplicatePage(id: string) {
    setPages((items) => {
      const index = items.findIndex((page) => page.id === id);
      if (index < 0) return items;
      const next = [...items];
      next.splice(index + 1, 0, { ...items[index]!, id: uid() });
      return next;
    });
  }

  function movePage(id: string, to: number) {
    setPages((items) => {
      const from = items.findIndex((p) => p.id === id);
      if (from < 0 || to < 0 || to >= items.length) return items;
      const next = [...items];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
  }

  function chooseView(next: View) {
    setView(next);
    setMobileOpen(false);
  }

  // Arrastar arquivos do computador para qualquer ponto da página.
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const dropHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDropping(true);
    },
    onDragOver: (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDropping(false);
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDropping(false);
      const files = Array.from(e.dataTransfer.files);
      // No conversor, os arquivos entram na fila de conversão; no resto, vão para o editor.
      if (view === "convert") setConvertQueue((queue) => [...queue, ...files]);
      else void processFiles(files);
    },
  };

  return (
    <main className="min-h-screen bg-background text-foreground" {...dropHandlers}>
      <CursorFx />
      <Sidebar
        view={view}
        open={sidebarOpen}
        mobileOpen={mobileOpen}
        onToggle={() => setSidebarOpen((open) => !open)}
        onChoose={chooseView}
        onNew={openPicker}
      />

      {mobileOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm animate-in fade-in-0 lg:hidden"
          aria-label="Fechar menu"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <section
        className={`relative z-[1] transition-[margin] duration-300 ${sidebarOpen ? "lg:ml-[264px]" : "lg:ml-[82px]"}`}
      >
        <TopBar
          crumb={VIEW_TITLES[view].crumb}
          title={VIEW_TITLES[view].title}
          onMenu={() => setMobileOpen(true)}
          onHelp={() => setHelpOpen(true)}
        />

        {view === "home" ? (
          <HomeView
            onEdit={openPicker}
            onConvert={() => chooseView("convert")}
            onSecurity={() => chooseView("security")}
          />
        ) : view === "editor" ? (
          <EditorView
            pages={pages}
            fileNames={fileNames}
            outputName={outputName}
            progress={progress}
            exporting={exporting}
            exportOptions={exportOptions}
            onExportOptions={setExportOptions}
            onSelectIndices={(indices) =>
              setPages((items) =>
                items.map((page, index) => ({ ...page, checked: indices.has(index) })),
              )
            }
            onRotateSelected={(delta) =>
              setPages((items) =>
                items.map((page) =>
                  page.checked ? { ...page, rotation: (page.rotation + delta + 360) % 360 } : page,
                ),
              )
            }
            onRemoveSelected={() => setPages((items) => items.filter((page) => !page.checked))}
            onReverse={() => setPages((items) => [...items].reverse())}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={undo}
            onRedo={redo}
            lastExport={lastExport}
            error={error}
            selectedCount={selectedCount}
            onOutputName={setOutputName}
            onAdd={openPicker}
            onClear={clearAll}
            onToggle={(id) =>
              setPages((items) =>
                items.map((page) => (page.id === id ? { ...page, checked: !page.checked } : page)),
              )
            }
            onToggleAll={() =>
              setPages((items) =>
                items.map((page) => ({ ...page, checked: selectedCount !== items.length })),
              )
            }
            onRotate={(id, delta) =>
              setPages((items) =>
                items.map((page) =>
                  page.id === id
                    ? { ...page, rotation: (page.rotation + delta + 360) % 360 }
                    : page,
                ),
              )
            }
            onRemove={(id) => setPages((items) => items.filter((page) => page.id !== id))}
            onDuplicate={duplicatePage}
            onPreview={setPreview}
            onExport={exportPdf}
            onMove={movePage}
            onReplacePages={(updated) =>
              setPages((items) => items.map((page) => updated.get(page.id) ?? page))
            }
          />
        ) : view === "convert" ? (
          <ConvertView
            files={convertQueue}
            onFiles={setConvertQueue}
            onOpenInEditor={(files) => void processFiles(files)}
          />
        ) : (
          <SecurityView onEdit={openPicker} />
        )}
      </section>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_FILES}
        multiple
        onChange={handleInput}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      {dropping && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-primary/10 p-6 backdrop-blur-sm animate-in fade-in-0 duration-200">
          <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-primary bg-card px-12 py-10 text-center shadow-2xl animate-in zoom-in-90 duration-300">
            <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <span className="absolute inset-0 rounded-2xl bg-primary animate-ping-soft" />
              <Upload className="relative animate-bounce" size={30} />
            </span>
            <strong className="mt-5 text-lg">
              {view === "convert" ? "Solte para converter" : "Solte para adicionar"}
            </strong>
            <span className="mt-1 text-sm text-muted-foreground">
              {view === "convert"
                ? "PDF, Word, Excel, CSV, imagens, TXT, Markdown ou HTML"
                : "PDF, JPG, PNG ou WebP"}
            </span>
          </div>
        </div>
      )}
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      {preview && <PreviewDialog page={preview} onClose={() => setPreview(undefined)} />}
    </main>
  );
}
