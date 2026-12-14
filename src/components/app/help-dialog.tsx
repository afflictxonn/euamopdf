import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { APP_NAME } from "@/components/brand";

export function HelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const steps = [
    "Clique em “Editar PDF” ou arraste PDFs e imagens para a página.",
    "Em “Organizar”, use “Editar” para reordenar, girar, anotar, duplicar ou remover páginas.",
    "Em “Editar texto”, clique num parágrafo para mudar o texto ou use “Adicionar parágrafo”; depois clique em “Salvar alterações”.",
    "Marque as páginas que devem ir para o novo arquivo.",
    "Dê um nome ao arquivo e clique em “Gerar novo PDF”.",
    "Para trocar o formato (Word ⇄ PDF, PDF → JPG, Excel ⇄ CSV…), use “Converter” no menu.",
  ];
  const shortcuts: [string, string][] = [
    ["Ctrl + rodinha", "Zoom na grade de páginas"],
    ["Clique na página", "Ampliar a página"],
    ["Rodinha / arrastar", "Zoom e mover na página ampliada"],
    ["Ctrl + Z", "Desfazer (páginas e anotação)"],
    ["Ctrl + Y", "Refazer alterações nas páginas"],
    ["Ctrl + S", "Salvar alterações no texto"],
    ["Ctrl + B / I / U", "Negrito, itálico e sublinhado no texto"],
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
