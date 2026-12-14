import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Keyboard, LifeBuoy } from "lucide-react";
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
    "Em “Organizar”, arraste pelo botão “Arrastar” para mudar a ordem; em “Editar”, gire, duplique ou remova páginas, e o lápis abre a página em “Editar texto” ou “Marcar texto”.",
    "Em “Editar texto”, clique num parágrafo para mudar o texto ou use “Adicionar parágrafo”; depois clique em “Salvar alterações”.",
    "Em “Marcar”, arraste sobre o texto para realçar, sublinhar ou tachar; desenhe, crie formas e setas, caixas de texto e comentários. Tudo vira anotação de verdade do PDF e continua editável aqui depois de salvar.",
    "Página escaneada? Com uma ferramenta de texto ativa, clique em “Reconhecer texto (OCR)”: o texto é lido no seu navegador e passa a aceitar realce, sublinhado e tachado.",
    "Marque as páginas que devem ir para o novo arquivo.",
    "Dê um nome ao arquivo e clique em “Gerar novo PDF”.",
    "Para trocar o formato (Word ⇄ PDF, PDF → JPG, Excel ⇄ CSV…), use “Converter” no menu.",
  ];
  const shortcuts: [string, string][] = [
    ["Ctrl + rodinha", "Zoom na grade de páginas"],
    ["Clique na página", "Ampliar a página"],
    ["Rodinha / arrastar", "Zoom e mover na página ampliada"],
    ["Ctrl + Z", "Desfazer (páginas e marcações)"],
    ["Ctrl + Y", "Refazer alterações nas páginas"],
    ["Ctrl + S", "Salvar alterações no texto ou nas marcações"],
    ["V, H, P, R, T…", "Trocar de ferramenta em “Marcar” (veja a dica de cada botão)"],
    ["Delete", "Apagar a marcação selecionada"],
    ["Ctrl + B / I / U", "Negrito, itálico e sublinhado no texto"],
    ["Esc", "Fechar visualização ou menu"],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-auto rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[color-mix(in_oklch,var(--primary)_65%,orange)] text-primary-foreground shadow-lg shadow-primary/30">
            <LifeBuoy size={22} className="animate-in spin-in-90 zoom-in-50 duration-700" />
          </span>
          <DialogTitle className="text-xl">Como usar o {APP_NAME}</DialogTitle>
          <DialogDescription>
            Tudo roda no seu navegador: seus arquivos não são enviados para nenhum servidor.
          </DialogDescription>
        </DialogHeader>
        <ol className="relative space-y-1">
          <span
            aria-hidden
            className="absolute bottom-4 left-[19px] top-4 w-px bg-gradient-to-b from-primary/60 to-border"
          />
          {steps.map((step, index) => (
            <li
              key={index}
              className="group relative flex gap-3 rounded-xl p-2 text-sm transition-colors animate-in fade-in-0 slide-in-from-left-2 duration-500 hover:bg-muted/60"
              style={{ animationDelay: `${80 + index * 60}ms`, animationFillMode: "both" }}
            >
              <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground ring-4 ring-background transition-transform duration-300 group-hover:scale-110">
                {index + 1}
              </span>
              <span className="pt-0.5 text-muted-foreground transition-colors group-hover:text-foreground">
                {step}
              </span>
            </li>
          ))}
        </ol>
        <div>
          <h4 className="flex items-center gap-2 text-sm font-bold">
            <Keyboard size={16} className="text-primary" /> Atalhos
          </h4>
          <dl className="mt-2 grid gap-1.5">
            {shortcuts.map(([keys, action], index) => (
              <div
                key={keys}
                className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2 text-sm transition-all animate-in fade-in-0 duration-500 hover:border-primary/40 hover:bg-primary/5"
                style={{ animationDelay: `${300 + index * 40}ms`, animationFillMode: "both" }}
              >
                <dt className="flex flex-wrap gap-1">
                  {keys.split(" + ").map((key, i) => (
                    <span key={i} className="flex items-center gap-1">
                      {i > 0 && <span className="text-xs text-muted-foreground">+</span>}
                      <kbd className="rounded-md border border-border border-b-2 bg-muted px-1.5 py-0.5 font-sans text-xs font-bold shadow-sm">
                        {key}
                      </kbd>
                    </span>
                  ))}
                </dt>
                <dd className="text-right text-xs text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      </DialogContent>
    </Dialog>
  );
}
