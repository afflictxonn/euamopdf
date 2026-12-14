import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  FilePenLine,
  FileText,
  Files,
  ImagePlus,
  Layers,
  LockKeyhole,
  Pencil,
  RotateCw,
  Sparkles,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";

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
    icon: <Type />,
    title: "Editar texto",
    description: "Corrija palavras, mude fontes e cores ou adicione parágrafos.",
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

export function HomeView({
  onEdit,
  onConvert,
  onSecurity,
}: {
  onEdit: () => void;
  onConvert: () => void;
  onSecurity: () => void;
}) {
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
            Junte, organize, gire, anote e converta seus PDFs de forma simples. Clique no botão
            abaixo ou arraste os arquivos para qualquer lugar desta página — tudo acontece no seu
            navegador.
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
            icon={<ArrowLeftRight />}
            title="Converter arquivos"
            description="Word ⇄ PDF, PDF para JPG, Excel ⇄ CSV, imagens e mais."
            onClick={onConvert}
          />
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
