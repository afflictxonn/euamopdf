import { ChevronRight, FilePenLine, FileText, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/components/brand";

export function SecurityView({ onEdit }: { onEdit: () => void }) {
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
