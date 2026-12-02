import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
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

/** Conversões em destaque no estado vazio. */
const POPULAR: [string, string][] = [
  ["Word", "PDF"],
  ["PDF", "Word"],
  ["PDF", "JPG"],
  ["Imagens", "PDF"],
  ["Excel", "PDF"],
  ["Excel", "CSV"],
  ["CSV", "Excel"],
  ["HEIC/WebP", "JPG"],
  ["Markdown", "Word"],
  ["HTML", "PDF"],
];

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
  if (kinds.has("docx") && target !== "txt") {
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
    else if (!target || !targets.some((t) => t.id === target)) {
      const best = [...targets].sort((a, b) => b.count - a.count)[0]!;
      setTarget(best.id);
    }
  }, [targets, target]);

  useEffect(() => setResult(undefined), [files, target]);

  const compatible = target
    ? files.filter((_, i) => kinds[i] && TARGETS[kinds[i]!].includes(target))
    : [];
  const compatibleKinds = new Set(compatible.map((file) => detectKind(file)!));
  const unsupported = kinds.filter((k) => !k).length;

  function addFiles(list: File[]) {
    if (list.length) onFiles([...files, ...list]);
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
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
      <div className="mb-8">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-primary">
          <ArrowLeftRight size={15} /> Conversor
        </span>
        <h2 className="mt-3 text-3xl font-extrabold">Converta seus arquivos</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Word, PDF, Excel, imagens e textos — de um formato para outro, sem sair do navegador.
        </p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <section className="rounded-lg border border-border bg-card p-5 shadow-sm sm:p-7">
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
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => inputRef.current?.click()}
                    disabled={busy}
                  >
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
                <button
                  onClick={() => inputRef.current?.click()}
                  className="flex min-h-56 w-full flex-col items-center justify-center rounded-lg border border-dashed border-input bg-muted/40 px-4 text-center text-muted-foreground transition hover:bg-accent"
                >
                  <Upload size={32} />
                  <strong className="mt-4 text-sm text-foreground">
                    Escolha ou arraste arquivos para cá
                  </strong>
                  <span className="mt-1 text-xs">
                    PDF, Word, Excel, CSV, imagens, TXT, Markdown ou HTML
                  </span>
                </button>
                <h4 className="mt-6 text-xs font-bold uppercase text-muted-foreground">
                  Conversões mais usadas
                </h4>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {POPULAR.map(([from, to]) => (
                    <li
                      key={`${from}-${to}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-semibold"
                    >
                      {from} <ArrowRight size={12} className="text-primary" /> {to}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {files.map((file, index) => {
                  const kind = kinds[index];
                  const ok = !!(kind && target && TARGETS[kind].includes(target));
                  return (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-3 px-3 py-2.5"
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
            <section className="rounded-lg border border-border bg-card p-5 shadow-sm sm:p-7">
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
                      className={`flex items-start gap-3 rounded-lg border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary bg-accent/60" : "border-border hover:border-primary/40"}`}
                    >
                      <span
                        className={`flex h-9 min-w-11 items-center justify-center rounded-md px-1.5 text-[11px] font-extrabold uppercase ${active ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}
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
          <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
            <h3 className="text-sm font-bold">
              {target ? `Converter para ${TARGET_INFO[target].label}` : "Conversão"}
            </h3>
            {!target && (
              <p className="mt-2 text-xs text-muted-foreground">
                Adicione arquivos para ver os formatos disponíveis.
              </p>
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
            <Button className="w-full" disabled={!compatible.length || busy} onClick={run}>
              {busy ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />}{" "}
              <span className="truncate">
                {busy
                  ? progress
                  : target
                    ? `Converter para ${TARGET_INFO[target].label}`
                    : "Converter"}
              </span>
            </Button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
              <LockKeyhole size={12} /> Processamento seguro no navegador
            </p>
          </section>

          {result && (
            <section
              className="rounded-lg border border-border bg-card p-5 shadow-sm"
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
        className="mt-2 grid gap-1 rounded-md bg-muted p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        role="radiogroup"
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className={`rounded px-2 py-1.5 text-xs font-semibold transition ${value === option.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}
