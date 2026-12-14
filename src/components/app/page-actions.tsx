// Barra de ações de cada página no "Organizar": girar, editar (menu com
// "Editar texto" e "Marcar texto"), duplicar e remover.
import { forwardRef, useState, type ButtonHTMLAttributes, type ComponentType } from "react";
import {
  ChevronRight,
  Copy,
  Highlighter,
  Pencil,
  RotateCcw,
  RotateCw,
  Trash2,
  Type,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Props = {
  pageName: string;
  onRotate: (delta: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onOpen: (mode: "text" | "markup") => void;
};

type Icon = ComponentType<{ size?: number; className?: string }>;

const TONES = {
  default: "text-muted-foreground hover:bg-background hover:text-foreground dark:hover:bg-accent",
  primary:
    "bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground data-[state=open]:bg-primary data-[state=open]:text-primary-foreground",
  danger: "text-muted-foreground hover:bg-destructive hover:text-white",
};

type ActionProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: Icon;
  label: string;
  /** Animação do ícone no hover. */
  iconClass: string;
  tone?: keyof typeof TONES;
};

const ActionButton = forwardRef<HTMLButtonElement, ActionProps>(function ActionButton(
  { icon: Icon, label, iconClass, tone = "default", className = "", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={`group/action relative flex h-8 min-w-0 flex-1 items-center justify-center rounded-full transition-all duration-200 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90 ${TONES[tone]} ${className}`}
      {...rest}
    >
      <Icon size={16} className={`transition-transform duration-300 ${iconClass}`} />
      {/* Dica que sobe no hover. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-8 left-1/2 z-30 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[10px] font-semibold text-background opacity-0 shadow-md transition-all duration-150 group-hover/action:translate-y-0 group-hover/action:opacity-100 group-data-[state=open]/action:opacity-0"
      >
        {label}
      </span>
    </button>
  );
});

const OPTIONS = [
  {
    mode: "text" as const,
    icon: Type,
    title: "Editar texto",
    description: "Corrija palavras, fontes, cores e parágrafos",
    gradient: "from-sky-500 to-indigo-600",
    preview: (
      <span className="font-serif text-[11px]">
        Relatório fina
        <span className="text-primary">l</span>
        <span className="ml-px inline-block h-3 w-px translate-y-0.5 animate-pulse bg-primary" />
      </span>
    ),
  },
  {
    mode: "markup" as const,
    icon: Highlighter,
    title: "Marcar texto",
    description: "Realce, sublinhe, desenhe e comente",
    gradient: "from-amber-400 to-orange-500",
    preview: (
      <span className="relative font-serif text-[11px]">
        <span className="absolute inset-y-0 -left-0.5 w-0 rounded-sm bg-yellow-300 transition-[width] duration-500 ease-out group-hover/option:w-[calc(100%+4px)] group-focus-visible/option:w-[calc(100%+4px)]" />
        <span className="relative">Ponto importante</span>
      </span>
    ),
  },
];

export function PageActions({ pageName, onRotate, onDuplicate, onRemove, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-0.5 rounded-full border border-border bg-muted/60 p-1 shadow-inner">
      <ActionButton
        icon={RotateCcw}
        label="Girar à esquerda"
        iconClass="group-hover/action:-rotate-90"
        onClick={() => onRotate(-90)}
      />
      <ActionButton
        icon={RotateCw}
        label="Girar à direita"
        iconClass="group-hover/action:rotate-90"
        onClick={() => onRotate(90)}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <ActionButton
            icon={Pencil}
            label="Editar página"
            tone="primary"
            iconClass="group-hover/action:-rotate-12 group-hover/action:scale-110 group-data-[state=open]/action:-rotate-12"
          />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="center"
          sideOffset={10}
          className="w-72 overflow-hidden rounded-xl p-1.5 shadow-2xl"
        >
          <p className="truncate px-2.5 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Editar {pageName}
          </p>
          <div className="space-y-1">
            {OPTIONS.map((option, i) => (
              <button
                key={option.mode}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpen(option.mode);
                }}
                style={{ animationDelay: `${60 + i * 70}ms`, animationFillMode: "both" }}
                className="group/option flex w-full items-center gap-3 rounded-lg p-2.5 text-left transition-all duration-200 animate-in fade-in-0 slide-in-from-bottom-2 hover:-translate-y-0.5 hover:bg-accent hover:shadow-md focus-visible:bg-accent focus-visible:outline-none active:scale-[0.98]"
              >
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-300 group-hover/option:-rotate-6 group-hover/option:scale-110 ${option.gradient}`}
                >
                  <option.icon size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{option.title}</span>
                  <span className="block text-[11px] leading-snug text-muted-foreground">
                    {option.description}
                  </span>
                  <span className="mt-1.5 inline-flex rounded-md border border-black/10 bg-white px-1.5 py-0.5 text-neutral-800 shadow-sm">
                    {option.preview}
                  </span>
                </span>
                <ChevronRight
                  size={16}
                  className="shrink-0 text-muted-foreground transition-all duration-200 group-hover/option:translate-x-1 group-hover/option:text-primary"
                />
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <ActionButton
        icon={Copy}
        label="Duplicar"
        iconClass="group-hover/action:-translate-y-0.5 group-hover/action:translate-x-0.5"
        onClick={onDuplicate}
      />
      <ActionButton
        icon={Trash2}
        label="Remover"
        tone="danger"
        iconClass="group-hover/action:animate-wiggle"
        onClick={onRemove}
      />
    </div>
  );
}
