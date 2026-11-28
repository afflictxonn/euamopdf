import { createFileRoute } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePenLine,
  FilePlus2,
  FileText,
  Files,
  HelpCircle,
  Highlighter,
  Home,
  ImagePlus,
  Layers,
  Loader2,
  LockKeyhole,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { APP_NAME, BrandName, LogoMark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  ACCEPTED_FILES,
  exportPagesToPdf,
  imageFileToPage,
  isPdf,
  isSupportedImage,
  loadImage,
  pdfFileToPages,
  sanitizeFileName,
  uid,
  type PdfPage,
} from "@/lib/pdf";

const DEFAULT_OUTPUT_NAME = "documento-editado";

type View = "home" | "editor" | "security";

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
  const [pages, setPages] = useState<PdfPage[]>([]);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [outputName, setOutputName] = useState(DEFAULT_OUTPUT_NAME);
  const [progress, setProgress] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<PdfPage>();
  const [annotating, setAnnotating] = useState<PdfPage>();
  const [dropping, setDropping] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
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
        console.error(err);
        failed.push(file.name);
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
    setExporting(true);
    setError("");
    try {
      await exportPagesToPdf(selected, outputName || DEFAULT_OUTPUT_NAME);
    } catch (err) {
      console.error(err);
      setError("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }

  function clearAll() {
    setPages([]);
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
      void processFiles(Array.from(e.dataTransfer.files));
    },
  };

  return (
    <main className="min-h-screen bg-background text-foreground" {...dropHandlers}>
      <aside
        className={`fixed inset-y-0 left-0 z-40 border-r border-sidebar-border bg-sidebar transition-[width,transform] duration-300 ${sidebarOpen ? "w-[264px]" : "w-[82px]"} ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div
          className={`flex h-[76px] items-center border-b border-sidebar-border ${sidebarOpen ? "justify-between px-5" : "justify-center px-3"}`}
        >
          {sidebarOpen && (
            <div className="flex items-center gap-2.5">
              <LogoMark className="h-9 w-9" />
              <BrandName className="text-xl" />
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? "Ocultar barra lateral" : "Mostrar barra lateral"}
            title={sidebarOpen ? "Ocultar barra lateral" : "Mostrar barra lateral"}
          >
            {sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
          </Button>
        </div>

        <div className="px-4 pt-5">
          {sidebarOpen && (
            <p className="px-2 pt-2 text-[10px] font-bold uppercase text-muted-foreground">
              Módulos
            </p>
          )}
          <nav className="mt-2 space-y-1">
            <NavButton
              active={view === "home"}
              compact={!sidebarOpen}
              icon={<Home />}
              label="Início"
              onClick={() => chooseView("home")}
            />
            <NavButton
              active={view === "editor"}
              compact={!sidebarOpen}
              icon={<FilePenLine />}
              label="Editar PDF"
              onClick={() => chooseView("editor")}
            />
            <NavButton
              active={view === "security"}
              compact={!sidebarOpen}
              icon={<ShieldCheck />}
              label="Segurança"
              onClick={() => chooseView("security")}
            />
            <NavButton
              compact={!sidebarOpen}
              icon={<FilePlus2 />}
              label="Novo documento"
              onClick={openPicker}
            />
          </nav>
        </div>

        <div
          className={`absolute bottom-5 border-t border-sidebar-border pt-4 ${sidebarOpen ? "left-5 right-5" : "left-4 right-4 flex justify-center"}`}
        >
          <div
            className="flex items-center gap-3"
            title={sidebarOpen ? undefined : "Seus arquivos ficam no seu dispositivo"}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
              <LockKeyhole size={16} />
            </span>
            {sidebarOpen && (
              <span className="text-xs font-semibold">
                100% no navegador
                <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">
                  Seus arquivos não saem do seu dispositivo
                </span>
              </span>
            )}
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-label="Fechar menu"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <section
        className={`transition-[margin] duration-300 ${sidebarOpen ? "lg:ml-[264px]" : "lg:ml-[82px]"}`}
      >
        <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
          <div className="flex h-[76px] items-center justify-between px-5 sm:px-8 lg:px-10">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Abrir menu"
              >
                <Menu />
              </Button>
              <div>
                <p className="text-[10px] font-bold uppercase text-primary">
                  {APP_NAME} /{" "}
                  {view === "home" ? "início" : view === "editor" ? "documentos" : "segurança"}
                </p>
                <h1 className="mt-1 text-lg font-extrabold sm:text-xl">
                  {view === "home" ? "Visão geral" : view === "editor" ? "Editar PDF" : "Segurança"}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Button variant="outline" size="sm" onClick={() => setHelpOpen(true)}>
                <HelpCircle /> <span className="hidden sm:inline">Ajuda</span>
              </Button>
            </div>
          </div>
        </header>

        {view === "home" ? (
          <HomeView onEdit={openPicker} onSecurity={() => chooseView("security")} />
        ) : view === "editor" ? (
          <EditorView
            pages={pages}
            fileNames={fileNames}
            outputName={outputName}
            progress={progress}
            exporting={exporting}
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
            onAnnotate={setAnnotating}
            onPreview={setPreview}
            onExport={exportPdf}
            onMove={movePage}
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
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-primary/10 p-6 backdrop-blur-[2px]">
          <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-primary bg-card px-10 py-8 text-center shadow-xl">
            <Upload className="text-primary" size={36} />
            <strong className="mt-3 text-lg">Solte para adicionar</strong>
            <span className="mt-1 text-sm text-muted-foreground">PDF, JPG, PNG ou WebP</span>
          </div>
        </div>
      )}
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      {preview && <PreviewDialog page={preview} onClose={() => setPreview(undefined)} />}
      {annotating && (
        <AnnotateDialog
          page={annotating}
          onClose={() => setAnnotating(undefined)}
          onSave={(dataUrl) => {
            setPages((items) => items.map((p) => (p.id === annotating.id ? { ...p, dataUrl } : p)));
            setAnnotating(undefined);
          }}
        />
      )}
    </main>
  );
}

function NavButton({
  active = false,
  compact,
  icon,
  label,
  onClick,
}: {
  active?: boolean;
  compact: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      className={`w-full ${compact ? "justify-center px-0" : "justify-start"}`}
      onClick={onClick}
      title={compact ? label : undefined}
    >
      {icon}
      {!compact && <span>{label}</span>}
    </Button>
  );
}

const FEATURES = [
  {
    icon: <Files />,
    title: "Juntar PDFs",
    description: "Combine vários arquivos em um único documento.",
  },
  {
    icon: <Layers />,
    title: "Organizar páginas",
    description: "Reordene, duplique ou remova páginas arrastando.",
  },
  {
    icon: <RotateCw />,
    title: "Girar páginas",
    description: "Corrija páginas de lado ou de cabeça para baixo.",
  },
  {
    icon: <Pencil />,
    title: "Anotar",
    description: "Destaque trechos, desenhe e escreva sobre a página.",
  },
  {
    icon: <ImagePlus />,
    title: "Imagens para PDF",
    description: "Transforme fotos JPG, PNG ou WebP em PDF.",
  },
];

function HomeView({ onEdit, onSecurity }: { onEdit: () => void; onSecurity: () => void }) {
  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10 lg:py-16">
      <section className="grid min-h-[440px] items-center gap-10 overflow-hidden rounded-lg border border-border bg-card px-7 py-10 shadow-sm sm:px-12 lg:grid-cols-[1.05fr_.95fr] lg:px-16">
        <div className="animate-welcome">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-primary">
            <Sparkles size={15} /> Seu espaço de documentos
          </span>
          <h2 className="mt-5 max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">
            Seus PDFs, do jeito que você precisa
          </h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">
            Junte, organize, gire e anote seus PDFs de forma simples. Clique no botão abaixo ou
            arraste os arquivos para qualquer lugar desta página — tudo acontece no seu navegador.
          </p>
          <Button variant="hero" size="hero" className="mt-8 w-full sm:w-auto" onClick={onEdit}>
            <FilePenLine /> Editar PDF <ChevronRight />
          </Button>
        </div>
        <div
          className="relative mx-auto flex h-[310px] w-full max-w-[420px] items-center justify-center"
          aria-hidden="true"
        >
          <div className="absolute h-60 w-44 -rotate-6 rounded-lg border border-border bg-secondary shadow-lg" />
          <div className="absolute h-64 w-48 rotate-6 rounded-lg border border-border bg-card p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <FileText size={26} />
              </span>
              <FilePenLine className="text-primary" size={30} />
            </div>
            <div className="mt-8 space-y-3">
              <span className="block h-2 rounded bg-border" />
              <span className="block h-2 w-4/5 rounded bg-border" />
              <span className="block h-2 w-3/5 rounded bg-border" />
            </div>
            <div className="mt-8 flex items-center gap-2 text-xs font-bold text-primary">
              <Check size={17} /> Pronto para editar
            </div>
          </div>
        </div>
      </section>

      <section className="mt-10" aria-labelledby="tools-title">
        <h3 id="tools-title" className="text-lg font-bold">
          O que você pode fazer
        </h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <FeatureCard key={feature.title} {...feature} onClick={onEdit} />
          ))}
          <FeatureCard
            icon={<LockKeyhole />}
            title="100% privado"
            description="Nada é enviado para servidores. Veja como protegemos seus arquivos."
            onClick={onSecurity}
          />
        </div>
      </section>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="group flex items-start gap-4 rounded-lg border border-border bg-card p-5 text-left shadow-sm transition hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent text-primary transition group-hover:bg-primary group-hover:text-primary-foreground [&_svg]:size-5">
        {icon}
      </span>
      <span>
        <strong className="block text-sm font-bold">{title}</strong>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

function HelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const steps = [
    "Clique em “Editar PDF” ou arraste PDFs e imagens para a página.",
    "Use “Editar” para reordenar, girar, anotar, duplicar ou remover páginas.",
    "Marque as páginas que devem ir para o novo arquivo.",
    "Dê um nome ao arquivo e clique em “Gerar novo PDF”.",
  ];
  const shortcuts: [string, string][] = [
    ["Ctrl + rodinha", "Zoom na grade de páginas"],
    ["Clique na página", "Ampliar a página"],
    ["Rodinha / arrastar", "Zoom e mover na página ampliada"],
    ["Ctrl + Z", "Desfazer na anotação"],
    ["Esc", "Fechar visualização ou anotação"],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Como usar o {APP_NAME}</DialogTitle>
          <DialogDescription>
            Tudo roda no seu navegador: seus arquivos não são enviados para nenhum servidor.
          </DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {steps.map((step, index) => (
            <li key={index} className="flex gap-3 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                {index + 1}
              </span>
              <span className="pt-0.5 text-muted-foreground">{step}</span>
            </li>
          ))}
        </ol>
        <div>
          <h4 className="text-sm font-bold">Atalhos</h4>
          <dl className="mt-2 divide-y divide-border text-sm">
            {shortcuts.map(([keys, action]) => (
              <div key={keys} className="flex items-center justify-between gap-4 py-2">
                <dt>
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-xs font-semibold">
                    {keys}
                  </kbd>
                </dt>
                <dd className="text-right text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type EditorProps = {
  pages: PdfPage[];
  fileNames: string[];
  outputName: string;
  progress: string;
  exporting: boolean;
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
};

function SecurityView({ onEdit }: { onEdit: () => void }) {
  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10 lg:py-16">
      <section className="mb-8">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-primary">
          <ShieldCheck size={15} /> Segurança
        </span>
        <h2 className="mt-4 max-w-2xl text-4xl font-extrabold leading-tight sm:text-5xl">
          Seus arquivos nunca saem do seu controle
        </h2>
        <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground">
          O {APP_NAME} foi desenhado para proteger a integridade dos seus documentos. Todo o
          processamento acontece dentro do seu navegador — nenhum arquivo é enviado, armazenado ou
          compartilhado com bancos de dados de terceiros.
        </p>
      </section>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <SecurityCard
          icon={<LockKeyhole />}
          title="Zero armazenamento externo"
          description="Nenhum dado é salvo em servidores ou bancos de dados de terceiros. O que entra no navegador, fica no navegador."
        />
        <SecurityCard
          icon={<FileText />}
          title="Integridade preservada"
          description="Como os arquivos não trafegam por servidores intermediários, o conteúdo original mantém-se íntegro do início ao fim."
        />
        <SecurityCard
          icon={<ShieldCheck />}
          title="Processamento local"
          description="A renderização e a montagem das páginas rodam inteiramente na sua máquina, sem depender de serviços externos."
        />
      </div>

      <section className="mt-8 rounded-lg border border-border bg-card p-6 shadow-sm sm:p-8">
        <h3 className="text-lg font-bold">Como funciona a proteção</h3>
        <ol className="mt-5 space-y-4">
          {[
            "O arquivo é aberto diretamente no seu navegador — nunca enviado pela internet.",
            "As páginas são processadas em memória, sem gravação em disco ou em servidores.",
            "Ao gerar o novo PDF, o resultado é montado e baixado na mesma sessão, sem deixar rastros.",
            "Ao fechar a aba, tudo é descartado automaticamente.",
          ].map((step, index) => (
            <li key={index} className="flex gap-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                {index + 1}
              </span>
              <p className="pt-1 text-sm leading-6 text-muted-foreground">{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8 flex flex-col items-start gap-4 rounded-lg border border-primary/30 bg-accent/40 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck size={26} />
          </span>
          <div>
            <h3 className="font-bold">Pronto para editar com segurança</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Carregue um documento e mantenha o controle total sobre ele.
            </p>
          </div>
        </div>
        <Button variant="hero" size="hero" onClick={onEdit}>
          <FilePenLine /> Editar PDF <ChevronRight />
        </Button>
      </section>
    </div>
  );
}

function SecurityCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <article className="rounded-lg border border-border bg-card p-6 shadow-sm">
      <span className="flex h-12 w-12 items-center justify-center rounded-md bg-accent text-primary">
        {icon}
      </span>
      <h3 className="mt-5 font-bold">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
    </article>
  );
}

function EditorView({
  pages,
  fileNames,
  outputName,
  progress,
  exporting,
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
}: EditorProps) {
  const processing = progress !== "";
  const allSelected = pages.length > 0 && selectedCount === pages.length;
  const [editing, setEditing] = useState(false);
  const [zoom, setZoom] = useState(220);
  const [dragId, setDragId] = useState<string>();
  const gridRef = useRef<HTMLDivElement>(null);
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
  }, [pages.length > 0]);
  return (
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
            {pages.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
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
              </div>
            )}
          </div>
          {editing && (
            <p className="mb-4 rounded-md bg-accent p-3 text-xs font-semibold text-accent-foreground">
              Modo edição: arraste as páginas ou use as setas para mudar a ordem. Também dá para
              girar, anotar, duplicar e remover.
            </p>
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
              className="grid gap-3"
              style={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${Math.round(zoom)}px, 1fr))`,
              }}
            >
              {pages.map((page, index) => (
                <article
                  key={page.id}
                  draggable={editing}
                  onDragStart={() => setDragId(page.id)}
                  onDragOver={(e) => editing && e.preventDefault()}
                  onDrop={() => {
                    if (dragId) onMove(dragId, index);
                    setDragId(undefined);
                  }}
                  className={`relative rounded-lg border p-3 ${page.checked ? "border-primary bg-accent/50" : "border-border"} ${editing ? "cursor-grab" : ""} ${dragId === page.id ? "opacity-50" : ""}`}
                >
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
                      src={page.dataUrl}
                      alt={page.name}
                      draggable={false}
                      className="max-h-full max-w-full object-contain transition-transform"
                      style={{
                        transform: `rotate(${page.rotation}deg)${page.rotation % 180 ? " scale(0.75)" : ""}`,
                      }}
                    />
                  </button>
                  {editing && (
                    <div className="mt-2 flex flex-wrap justify-between gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title="Mover para trás"
                        aria-label="Mover para trás"
                        disabled={index === 0}
                        onClick={() => onMove(page.id, index - 1)}
                      >
                        <ChevronLeft />
                      </Button>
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
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title="Mover para frente"
                        aria-label="Mover para frente"
                        disabled={index === pages.length - 1}
                        onClick={() => onMove(page.id, index + 1)}
                      >
                        <ChevronRight />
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
                </article>
              ))}
            </div>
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
            <Button variant="outline" className="mt-4 w-full" onClick={onAdd} disabled={processing}>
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
              <span className="text-xs text-muted-foreground">.pdf</span>
            </div>
            <div className="my-5 flex justify-between border-y border-border py-4 text-xs">
              <span className="text-muted-foreground">Páginas selecionadas</span>
              <strong>
                {selectedCount} de {pages.length}
              </strong>
            </div>
            <Button
              className="w-full"
              disabled={!selectedCount || processing || exporting}
              onClick={onExport}
            >
              {exporting ? <Loader2 className="animate-spin" /> : <FilePlus2 />}{" "}
              {exporting ? "Gerando PDF..." : "Gerar novo PDF"}
            </Button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
              <LockKeyhole size={12} /> Processamento seguro no navegador
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

const PREVIEW_MIN = 50;
const PREVIEW_MAX = 400;

function PreviewDialog({ page, onClose }: { page: PdfPage; onClose: () => void }) {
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
              src={page.dataUrl}
              alt={page.name}
              draggable={false}
              className="rounded-lg bg-card shadow-xl"
              style={
                swap
                  ? {
                      position: "absolute",
                      left: "50%",
                      top: "50%",
                      width: h,
                      height: w,
                      transform: `translate(-50%,-50%) rotate(${rot}deg)`,
                    }
                  : { position: "absolute", inset: 0, width: w, height: h }
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}

type Tool = "pen" | "highlight" | "rect" | "text";
const MAX_UNDO = 20;

function AnnotateDialog({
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
