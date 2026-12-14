import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Download,
  FileCode,
  FileImage,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  FileType,
  Loader2,
  LockKeyhole,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dropzone, PageHeader, SlidingPill } from "@/components/fx";
import { downloadBlob, formatBytes } from "@/lib/pdf";
import {
  ACCEPTED_CONVERT_FILES,
  DEFAULT_CONVERT_OPTIONS,
  SOURCE_LABEL,
  TARGET_INFO,
  TARGETS,
  convertFiles,
  detectKind,
  zipOutputs,
  type ConvertOptions,
  type ConvertResult,
  type SourceKind,
  type Target,
} from "@/lib/convert";

type Shortcut = {
  /** Selo do formato de entrada (ex.: "DOCX"). */
  from: string;
  to: Target;
  title: string;
  /** Tipos aceitos pelo seletor de arquivos ao usar o atalho. */
  accept: string;
};

const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.svg,.heic,.heif";

/** Conversões em destaque no estado vazio: um clique abre o seletor já filtrado. */
const SHORTCUTS: Shortcut[] = [
  { from: "DOCX", to: "pdf", title: "Word para PDF", accept: ".docx" },
  { from: "PDF", to: "docx", title: "PDF para Word", accept: ".pdf" },
  { from: "PDF", to: "jpg", title: "PDF para JPG", accept: ".pdf" },
  { from: "IMG", to: "pdf", title: "Imagens para PDF", accept: IMAGE_ACCEPT },
  { from: "XLSX", to: "pdf", title: "Excel para PDF", accept: ".xlsx" },
  { from: "XLSX", to: "csv", title: "Excel para CSV", accept: ".xlsx" },
  { from: "CSV", to: "xlsx", title: "CSV para Excel", accept: ".csv" },
  { from: "HEIC", to: "jpg", title: "HEIC/WebP para JPG", accept: ".heic,.heif,.webp" },
  { from: "MD", to: "docx", title: "Markdown para Word", accept: ".md,.markdown" },
  { from: "HTML", to: "pdf", title: "HTML para PDF", accept: ".html,.htm" },
];

/** Cor do selo de cada formato (família de arquivo). */
function badgeTone(label: string) {
  const key = label.toUpperCase();
  if (key === "PDF") return "bg-primary/12 text-primary dark:bg-primary/25 dark:text-red-300";
  if (key === "DOCX" || key === "WORD") return "bg-blue-500/12 text-blue-700 dark:text-blue-300";
  if (key === "XLSX" || key === "CSV")
    return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  if (["JPG", "PNG", "WEBP", "IMG", "HEIC"].includes(key))
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  return "bg-violet-500/12 text-violet-700 dark:text-violet-300";
}

function FormatBadge({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center justify-center rounded px-1.5 text-[9.5px] font-extrabold leading-none tracking-wide ${badgeTone(label)} ${className}`}
    >
      {label}
    </span>
  );
}

const TARGET_ORDER: Target[] = [
  "pdf",
  "docx",
  "jpg",
  "png",
  "webp",
  "xlsx",
  "csv",
  "txt",
  "html",
  "md",
];

function kindIcon(kind: SourceKind | undefined, size = 16) {
  switch (kind) {
    case "image":
      return <FileImage size={size} />;
    case "csv":
    case "xlsx":
      return <FileSpreadsheet size={size} />;
    case "html":
    case "md":
      return <FileCode size={size} />;
    case "docx":
    case "txt":
      return <FileType size={size} />;
    default:
      return <FileText size={size} />;
  }
}

/** O que esperar da conversão (fidelidade), para não haver surpresa. */
function conversionNotes(kinds: Set<SourceKind>, target: Target, options: ConvertOptions) {
  const notes: string[] = [];
  if (kinds.has("pdf") && (target === "docx" || target === "html")) {
    notes.push(
      options.pdfMode === "text"
        ? "PDF: texto, títulos e listas ficam editáveis; o layout pode mudar e tabelas viram texto. Páginas escaneadas entram como imagem."
        : "PDF: cada página vira uma imagem — aparência idêntica, mas o texto não é editável.",
    );
  }
  if (kinds.has("pdf") && (target === "txt" || target === "md")) {
    notes.push("PDF: extrai o texto. PDFs escaneados (só imagem) não têm texto para extrair.");
  }
  if (kinds.has("docx") && target === "pdf" && options.docxMode === "layout") {
    notes.push(
      "Word: as páginas saem como no Word (fontes, tabelas, imagens, cabeçalhos e rodapés), com o texto selecionável e pesquisável.",
    );
  } else if (kinds.has("docx") && target !== "txt") {
    notes.push(
      "Word: mantém textos, formatação, listas, tabelas e imagens. Cabeçalhos, rodapés e notas de rodapé ficam de fora.",
    );
  }
  if (
    (kinds.has("xlsx") || kinds.has("csv")) &&
    (target === "pdf" || target === "docx" || target === "html")
  ) {
    notes.push(
      "Planilhas: cada aba vira uma tabela com os valores das células (fórmulas saem com o resultado).",
    );
  }
  if (kinds.has("xlsx") && target === "csv") {
    notes.push(
      "Excel: gera um CSV por aba visível. Datas e porcentagens saem como aparecem no Excel.",
    );
  }
  if (target === "jpg" && kinds.has("image"))
    notes.push("Áreas transparentes ficam brancas no JPG.");
  return notes;
}

type Props = {
  files: File[];
  onFiles: (files: File[]) => void;
  onOpenInEditor: (files: File[]) => void;
};

export function ConvertView({ files, onFiles, onOpenInEditor }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Target>();
  /** Saída escolhida por um atalho, aplicada quando os arquivos chegarem. */
  const [preferred, setPreferred] = useState<Target>();
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_CONVERT_OPTIONS);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<ConvertResult>();
  const busy = progress !== "";

  const kinds = useMemo(() => files.map((file) => detectKind(file)), [files]);
  const kindSet = useMemo(() => new Set(kinds.filter((k): k is SourceKind => !!k)), [kinds]);

  // Saídas possíveis: todas as que servem para pelo menos um arquivo.
  const targets = useMemo(() => {
    const counts = new Map<Target, number>();
    for (const kind of kinds) {
      if (!kind) continue;
      for (const t of TARGETS[kind]) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return TARGET_ORDER.filter((t) => counts.has(t)).map((t) => ({ id: t, count: counts.get(t)! }));
  }, [kinds]);

  // Escolhe automaticamente a saída mais comum ao trocar os arquivos.
  useEffect(() => {
    if (!targets.length) setTarget(undefined);
    else if (preferred && targets.some((t) => t.id === preferred)) {
      setTarget(preferred);
      setPreferred(undefined);
    } else if (!target || !targets.some((t) => t.id === target)) {
      const best = [...targets].sort((a, b) => b.count - a.count)[0]!;
      setTarget(best.id);
    }
  }, [targets, target, preferred]);

  useEffect(() => setResult(undefined), [files, target]);

  const compatible = target
    ? files.filter((_, i) => kinds[i] && TARGETS[kinds[i]!].includes(target))
    : [];
  const compatibleKinds = new Set(compatible.map((file) => detectKind(file)!));
  const unsupported = kinds.filter((k) => !k).length;

  function addFiles(list: File[]) {
    if (list.length) onFiles([...files, ...list]);
  }

  /** Abre o seletor; um atalho filtra os tipos e já escolhe a saída. */
  function pickFiles(shortcut?: Shortcut) {
    const input = inputRef.current;
    if (!input) return;
    input.accept = shortcut?.accept ?? ACCEPTED_CONVERT_FILES;
    setPreferred(shortcut?.to);
    // Seletor fechado sem escolher: desfaz o filtro e a saída do atalho.
    input.addEventListener(
      "cancel",
      () => {
        input.accept = ACCEPTED_CONVERT_FILES;
        setPreferred(undefined);
      },
      { once: true },
    );
    input.click();
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
    event.target.accept = ACCEPTED_CONVERT_FILES;
  }

  async function run() {
    if (!target || !compatible.length || busy) return;
    setResult(undefined);
    setProgress("Preparando...");
    try {
      const next = await convertFiles(compatible, target, options, setProgress);
      setResult(next);
      if (next.outputs.length) await downloadAll(next);
    } finally {
      setProgress("");
    }
  }

  async function downloadAll(res: ConvertResult) {
    if (res.outputs.length === 1) {
      const file = res.outputs[0]!;
      downloadBlob(new Blob([file.data as BlobPart], { type: file.mime }), file.name);
      return;
    }
    setProgress("Compactando...");
    const zip = await zipOutputs(res.outputs);
    const first = compatible[0]?.name.replace(/\.[^.]+$/, "") ?? "convertidos";
    const name =
      compatible.length === 1
        ? `${first}-${TARGET_INFO[target!].ext}.zip`
        : `convertidos-${TARGET_INFO[target!].ext}.zip`;
    downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), name);
  }

  const pdfOutputs = result?.outputs.filter((file) => file.mime === "application/pdf") ?? [];
  const notes = target ? conversionNotes(compatibleKinds, target, options) : [];
  const set = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10">
      <PageHeader
        icon={<ArrowLeftRight />}
        eyebrow="Conversor"
        title="Converta seus arquivos"
        description="Word, PDF, Excel, imagens e textos — de um formato para outro, sem sair do navegador."
      />

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <section className="spotlight rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold">Arquivos</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {files.length
                    ? `${files.length} ${files.length === 1 ? "arquivo" : "arquivos"}`
                    : "Arraste arquivos para qualquer lugar da página"}
                </p>
              </div>
              {files.length > 0 && (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => pickFiles()} disabled={busy}>
                    <Plus /> Adicionar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onFiles([])} disabled={busy}>
                    <Trash2 /> Limpar
                  </Button>
                </div>
              )}
            </div>

            {files.length === 0 ? (
              <>
                <Dropzone
                  onClick={() => pickFiles()}
                  title="Escolha ou arraste arquivos para cá"
                  hint="PDF, Word, Excel, CSV, imagens, TXT, Markdown ou HTML"
                />
                <div className="mt-8 flex items-baseline justify-between gap-3">
                  <h4 className="text-sm font-bold">Conversões mais usadas</h4>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    Clique para escolher os arquivos
                  </span>
                </div>
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                  {SHORTCUTS.map((shortcut, i) => (
                    <li
                      key={shortcut.title}
                      className="animate-in fade-in-0 slide-in-from-bottom-2 duration-500"
                      style={{ animationDelay: `${i * 40}ms`, animationFillMode: "both" }}
                    >
                      <button
                        type="button"
                        onClick={() => pickFiles(shortcut)}
                        className="spotlight group flex h-full w-full flex-col gap-2.5 rounded-xl border border-border bg-background p-3 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0 active:scale-[0.98] dark:bg-muted/30"
                        style={{ "--spot-size": "200px" } as CSSProperties}
                      >
                        <span className="flex items-center gap-1">
                          <FormatBadge label={shortcut.from} />
                          <ArrowRight
                            size={12}
                            className="shrink-0 text-muted-foreground transition-all duration-300 group-hover:translate-x-1 group-hover:scale-125 group-hover:text-primary"
                          />
                          <FormatBadge label={TARGET_INFO[shortcut.to].ext.toUpperCase()} />
                        </span>
                        <span className="text-xs font-semibold leading-4">{shortcut.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                {files.map((file, index) => {
                  const kind = kinds[index];
                  const ok = !!(kind && target && TARGETS[kind].includes(target));
                  return (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-3 px-3 py-2.5 transition-colors animate-in fade-in-0 slide-in-from-left-2 duration-300 hover:bg-muted/50"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${kind ? "bg-accent text-primary" : "bg-muted text-muted-foreground"}`}
                      >
                        {kindIcon(kind)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold" title={file.name}>
                          {file.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {kind ? SOURCE_LABEL[kind] : "Formato não suportado"} ·{" "}
                          {formatBytes(file.size)}
                          {kind && target && !ok && (
                            <span className="text-destructive">
                              {" "}
                              · não converte para {TARGET_INFO[target].label}
                            </span>
                          )}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        onClick={() => onFiles(files.filter((_, i) => i !== index))}
                        disabled={busy}
                        aria-label={`Remover ${file.name}`}
                        title="Remover"
                      >
                        <X />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {unsupported > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                Arquivos .doc, .xls e .ppt antigos não são suportados: salve-os como .docx/.xlsx no
                Office antes.
              </p>
            )}
          </section>

          {targets.length > 0 && (
            <section className="spotlight rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
              <h3 className="font-bold">Converter para</h3>
              <div
                className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
                role="radiogroup"
                aria-label="Formato de saída"
              >
                {targets.map(({ id, count }) => {
                  const info = TARGET_INFO[id];
                  const active = id === target;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setTarget(id)}
                      disabled={busy}
                      className={`spotlight group flex items-start gap-3 rounded-xl border p-3 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] ${active ? "border-primary bg-accent/60 shadow-md shadow-primary/10" : "border-border hover:-translate-y-0.5 hover:shadow-md"}`}
                      style={{ "--spot-size": "240px" } as CSSProperties}
                    >
                      <span
                        className={`flex h-9 min-w-11 items-center justify-center rounded-lg px-1.5 text-[11px] font-extrabold uppercase transition-all duration-300 ${active ? "scale-105 bg-primary text-primary-foreground shadow-md shadow-primary/30" : "bg-muted text-foreground group-hover:scale-105"}`}
                      >
                        {info.ext}
                      </span>
                      <span className="min-w-0">
                        <strong className="block text-sm">{info.label}</strong>
                        <span className="block text-xs leading-4 text-muted-foreground">
                          {info.description}
                          {count < files.length && ` · ${count} de ${files.length}`}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <section className="spotlight rounded-2xl border border-border bg-card p-5 shadow-sm">
            {target ? (
              <h3 className="text-sm font-bold">Converter para {TARGET_INFO[target].label}</h3>
            ) : (
              <>
                <h3 className="text-sm font-bold">Como funciona</h3>
                <ol className="mt-4">
                  {[
                    [
                      "Adicione os arquivos",
                      "PDF, Word, Excel, imagens ou textos — vários de uma vez.",
                    ],
                    [
                      "Escolha o formato",
                      "Só aparecem as saídas possíveis para o que você enviou.",
                    ],
                    ["Converta e baixe", "Vários arquivos chegam juntos num .zip."],
                  ].map(([title, text], index, steps) => (
                    <li key={title} className="relative flex gap-3 pb-5 last:pb-0">
                      {index < steps.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute left-3 top-7 h-[calc(100%-1.75rem)] w-px bg-border"
                        />
                      )}
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-primary">
                        {index + 1}
                      </span>
                      <span className="pt-0.5">
                        <strong className="block text-xs">{title}</strong>
                        <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                          {text}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
                <Button variant="outline" className="mt-5 w-full" onClick={() => pickFiles()}>
                  <Upload /> Escolher arquivos
                </Button>
              </>
            )}

            {target === "pdf" && compatibleKinds.has("image") && (
              <Segmented
                label="Tamanho da página"
                value={options.pageSize}
                onChange={(v) => set("pageSize", v)}
                options={[
                  { id: "a4", label: "A4" },
                  { id: "fit", label: "Tamanho da imagem" },
                ]}
              />
            )}
            {target === "pdf" && compatible.length > 1 && (
              <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-primary"
                  checked={options.mergePdf}
                  onChange={(e) => set("mergePdf", e.target.checked)}
                />
                <span>
                  <strong className="block text-xs">Juntar em um único PDF</strong>
                  <span className="text-[11px] text-muted-foreground">
                    Na ordem da lista de arquivos.
                  </span>
                </span>
              </label>
            )}
            {target === "pdf" && compatibleKinds.has("docx") && (
              <Segmented
                label="Documentos do Word"
                value={options.docxMode}
                onChange={(v) => set("docxMode", v)}
                options={[
                  {
                    id: "layout",
                    label: "Igual ao Word",
                    hint: "Mantém o visual de cada página. Arquivo maior.",
                  },
                  {
                    id: "text",
                    label: "Leve",
                    hint: "Só texto e formatação básica, com outro layout. Arquivo pequeno.",
                  },
                ]}
              />
            )}
            {(target === "jpg" || target === "png") && compatibleKinds.has("pdf") && (
              <Segmented
                label="Resolução das páginas"
                value={String(options.dpi)}
                onChange={(v) => set("dpi", Number(v))}
                options={[
                  { id: "72", label: "72 dpi", hint: "Leve, para ver na tela." },
                  { id: "150", label: "150 dpi", hint: "Equilíbrio entre nitidez e tamanho." },
                  { id: "300", label: "300 dpi", hint: "Alta, para impressão (arquivos grandes)." },
                ]}
              />
            )}
            {(target === "jpg" || target === "webp") && compatibleKinds.has("image") && (
              <Segmented
                label="Qualidade"
                value={String(options.quality)}
                onChange={(v) => set("quality", Number(v))}
                options={[
                  { id: "0.9", label: "Alta" },
                  { id: "0.75", label: "Média" },
                  { id: "0.55", label: "Baixa", hint: "Arquivos bem menores, com perda visível." },
                ]}
              />
            )}
            {(target === "docx" || target === "html") && compatibleKinds.has("pdf") && (
              <Segmented
                label="Conteúdo do PDF"
                value={options.pdfMode}
                onChange={(v) => set("pdfMode", v)}
                options={[
                  { id: "text", label: "Texto editável" },
                  { id: "images", label: "Aparência idêntica" },
                ]}
              />
            )}
            {target === "csv" && compatibleKinds.has("xlsx") && (
              <Segmented
                label="Separador"
                value={options.csvDelimiter}
                onChange={(v) => set("csvDelimiter", v)}
                options={[
                  {
                    id: ";",
                    label: "Ponto e vírgula",
                    hint: "Abre direto no Excel em português (vírgula decimal).",
                  },
                  { id: ",", label: "Vírgula", hint: "Padrão internacional (ponto decimal)." },
                ]}
              />
            )}

            {notes.length > 0 && (
              <div className="mt-5 space-y-1.5 rounded-md bg-muted/60 p-3 text-[11px] leading-4 text-muted-foreground">
                {notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            )}

            {target && (
              <div className="my-5 space-y-2 border-y border-border py-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Arquivos a converter</span>
                  <strong>
                    {compatible.length} de {files.length}
                  </strong>
                </div>
              </div>
            )}
            {target && (
              <Button className="w-full" disabled={!compatible.length || busy} onClick={run}>
                {busy ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />}{" "}
                <span className="truncate">
                  {busy ? progress : `Converter para ${TARGET_INFO[target].label}`}
                </span>
              </Button>
            )}
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
              <LockKeyhole size={12} /> Processamento seguro no navegador
            </p>
          </section>

          {result && (
            <section
              className="spotlight rounded-2xl border border-border bg-card p-5 shadow-sm"
              role="status"
            >
              {result.outputs.length > 0 && (
                <>
                  <h3 className="flex items-center gap-2 text-sm font-bold">
                    <Check size={16} className="text-primary" />
                    {result.outputs.length === 1
                      ? "Arquivo pronto"
                      : `${result.outputs.length} arquivos prontos`}
                  </h3>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    O download começou automaticamente
                    {result.outputs.length > 1 ? " (em um .zip)" : ""}.
                  </p>
                  <ul className="mt-3 max-h-64 space-y-1 overflow-auto">
                    {result.outputs.map((file) => (
                      <li key={file.name} className="flex items-center gap-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-semibold" title={file.name}>
                          {file.name}
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {formatBytes(file.data.length)}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          aria-label={`Baixar ${file.name}`}
                          title="Baixar"
                          onClick={() =>
                            downloadBlob(
                              new Blob([file.data as BlobPart], { type: file.mime }),
                              file.name,
                            )
                          }
                        >
                          <Download />
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {result.outputs.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 w-full"
                      onClick={() => void downloadAll(result).finally(() => setProgress(""))}
                    >
                      <Download /> Baixar todos (.zip)
                    </Button>
                  )}
                  {pdfOutputs.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2 w-full"
                      onClick={() =>
                        onOpenInEditor(
                          pdfOutputs.map(
                            (f) => new File([f.data as BlobPart], f.name, { type: f.mime }),
                          ),
                        )
                      }
                    >
                      <FilePenLine /> Abrir no editor de PDF
                    </Button>
                  )}
                </>
              )}
              {result.failures.length > 0 && (
                <div
                  className={`rounded-md bg-destructive/10 p-3 text-xs text-destructive ${result.outputs.length ? "mt-4" : ""}`}
                  role="alert"
                >
                  <strong className="block">Não foi possível converter:</strong>
                  <ul className="mt-1 space-y-1">
                    {result.failures.map((failure) => (
                      <li key={failure.name}>
                        <span className="font-semibold">{failure.name}</span> — {failure.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_CONVERT_FILES}
        multiple
        onChange={handleInput}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { id: T; label: string; hint?: string }[];
}): ReactNode {
  const hint = options.find((o) => o.id === value)?.hint;
  return (
    <fieldset className="mt-5">
      <legend className="text-xs font-semibold text-muted-foreground">{label}</legend>
      <div
        className="relative mt-2 grid gap-1 rounded-lg bg-muted p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        role="radiogroup"
      >
        <SlidingPill index={options.findIndex((o) => o.id === value)} count={options.length} />
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className={`relative rounded-md px-2 py-1.5 text-xs font-semibold transition-colors duration-300 ${value === option.id ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}
