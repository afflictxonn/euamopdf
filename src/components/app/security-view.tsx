import type { CSSProperties, ReactNode } from "react";
import {
  ChevronRight,
  Cpu,
  FileCheck2,
  FilePenLine,
  FolderLock,
  Globe,
  HardDrive,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/components/brand";
import { PageHeader, Reveal } from "@/components/fx";

const CARDS: { icon: ReactNode; title: string; description: string }[] = [
  {
    icon: <FolderLock />,
    title: "Zero armazenamento externo",
    description:
      "Nenhum dado é salvo em servidores ou bancos de dados de terceiros. O que entra no navegador, fica no navegador.",
  },
  {
    icon: <FileCheck2 />,
    title: "Integridade preservada",
    description:
      "Como os arquivos não trafegam por servidores intermediários, o conteúdo original mantém-se íntegro do início ao fim.",
  },
  {
    icon: <Cpu />,
    title: "Processamento local",
    description:
      "A renderização e a montagem das páginas rodam inteiramente na sua máquina, sem depender de serviços externos.",
  },
];

const STEPS: { icon: ReactNode; text: string }[] = [
  {
    icon: <Globe />,
    text: "O arquivo é aberto diretamente no seu navegador — nunca enviado pela internet.",
  },
  {
    icon: <HardDrive />,
    text: "As páginas são processadas em memória, sem gravação em disco ou em servidores.",
  },
  {
    icon: <FileCheck2 />,
    text: "Ao gerar o novo PDF, o resultado é montado e baixado na mesma sessão, sem deixar rastros.",
  },
  { icon: <Trash2 />, text: "Ao fechar a aba, tudo é descartado automaticamente." },
];

export function SecurityView({ onEdit }: { onEdit: () => void }) {
  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10 lg:py-14">
      <PageHeader
        icon={<ShieldCheck />}
        eyebrow="Segurança"
        title="Seus arquivos nunca saem do seu controle"
        description={`O ${APP_NAME} foi desenhado para proteger a integridade dos seus documentos. Todo o processamento acontece dentro do seu navegador — nenhum arquivo é enviado, armazenado ou compartilhado com bancos de dados de terceiros.`}
      />

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((card, i) => (
          <Reveal key={card.title} delay={i * 100}>
            <article className="spotlight group h-full rounded-2xl border border-border bg-card p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[color-mix(in_oklch,var(--primary)_65%,orange)] text-primary-foreground shadow-md shadow-primary/25 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 [&_svg]:size-5">
                {card.icon}
              </span>
              <h3 className="mt-5 font-bold">{card.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{card.description}</p>
            </article>
          </Reveal>
        ))}
      </div>

      <Reveal className="mt-8">
        <section className="spotlight rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h3 className="text-lg font-bold">Como funciona a proteção</h3>
          <ol className="relative mt-6 space-y-6">
            <span
              aria-hidden
              className="absolute bottom-5 left-5 top-5 w-px bg-gradient-to-b from-primary via-primary/40 to-transparent"
            />
            {STEPS.map((step, index) => (
              <Reveal as="li" key={index} delay={index * 110} className="relative flex gap-4">
                <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-card bg-primary text-primary-foreground shadow-md [&_svg]:size-4">
                  {step.icon}
                </span>
                <div className="flex-1 rounded-xl border border-transparent p-2 transition-colors hover:border-border hover:bg-muted/50">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-primary">
                    Passo {index + 1}
                  </p>
                  <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{step.text}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </section>
      </Reveal>

      <Reveal className="mt-8">
        <section
          className="spotlight relative flex flex-col items-start gap-5 overflow-hidden rounded-2xl border border-primary/30 bg-card p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
          style={{ "--spot-size": "520px" } as CSSProperties}
        >
          <span
            aria-hidden
            className="dot-grid absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_left,black,transparent_70%)]"
          />
          <div className="relative flex items-center gap-4">
            <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <span className="absolute inset-0 rounded-2xl bg-primary/40 animate-ping-soft" />
              <ShieldCheck size={26} className="relative" />
            </span>
            <div>
              <h3 className="font-bold">Pronto para editar com segurança</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Carregue um documento e mantenha o controle total sobre ele.
              </p>
            </div>
          </div>
          <Button
            variant="hero"
            size="hero"
            className="shine group relative transition-all hover:-translate-y-0.5 hover:shadow-xl"
            onClick={onEdit}
          >
            <FilePenLine /> Editar PDF{" "}
            <ChevronRight className="transition-transform group-hover:translate-x-1" />
          </Button>
        </section>
      </Reveal>
    </div>
  );
}
