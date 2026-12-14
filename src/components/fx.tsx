// Efeitos de interface usados em todo o site: brilho que segue o cursor
// (Cursor Spotlight), elementos que aparecem ao rolar, cabeçalho das páginas
// e a área de soltar arquivos.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Upload } from "lucide-react";

/**
 * Liga o Cursor Spotlight: guarda a posição do ponteiro na página (--cx/--cy,
 * para o brilho de fundo) e dentro do cartão `.spotlight` sob ele (--mx/--my).
 * Um único listener para o site todo; atualiza no máximo uma vez por quadro.
 */
export function CursorFx() {
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    let frame = 0;
    let last: PointerEvent | null = null;
    const update = () => {
      frame = 0;
      const e = last;
      if (!e) return;
      root.style.setProperty("--cx", `${e.clientX}px`);
      root.style.setProperty("--cy", `${e.clientY}px`);
      const target = e.target instanceof Element ? e.target : null;
      // Cartões dentro de cartões: todos os ancestrais com spotlight acendem.
      let el = target?.closest<HTMLElement>(".spotlight") ?? null;
      while (el) {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
        el.style.setProperty("--my", `${e.clientY - rect.top}px`);
        el = el.parentElement?.closest<HTMLElement>(".spotlight") ?? null;
      }
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onLeave = () => {
      root.style.setProperty("--cx", "-1000px");
      root.style.setProperty("--cy", "-1000px");
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <div aria-hidden className="cursor-glow" />;
}

/** Mostra o conteúdo com uma animação quando ele entra na tela. */
export function Reveal({
  children,
  delay = 0,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: "div" | "li" | "section";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -40px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        ref.current = el;
      }}
      data-visible={visible ? "" : undefined}
      className={`reveal ${className}`}
      style={{ "--reveal-delay": `${delay}ms` } as CSSProperties}
    >
      {children}
    </Tag>
  );
}

/** Cabeçalho das páginas internas: selo, título e descrição. */
export function PageHeader({
  icon,
  eyebrow,
  title,
  description,
}: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  description: ReactNode;
}) {
  return (
    <div className="mb-8 animate-welcome">
      <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-primary [&_svg]:size-3.5">
        {icon} {eyebrow}
      </span>
      <h2 className="mt-4 bg-gradient-to-r from-foreground via-foreground to-primary bg-clip-text text-3xl font-extrabold tracking-tight text-transparent sm:text-4xl">
        {title}
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>
    </div>
  );
}

/** Área para escolher ou soltar arquivos, com borda animada. */
export function Dropzone({
  onClick,
  title,
  hint,
  className = "",
}: {
  onClick: () => void;
  title: string;
  hint: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`spotlight group relative flex min-h-60 w-full flex-col items-center justify-center overflow-hidden rounded-xl bg-muted/40 px-4 text-center text-muted-foreground transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      <span
        aria-hidden
        className="dot-grid absolute inset-0 opacity-50 [mask-image:radial-gradient(circle_at_center,black,transparent_75%)]"
      />
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full">
        <rect
          x="1"
          y="1"
          style={{ width: "calc(100% - 2px)", height: "calc(100% - 2px)" }}
          rx="11"
          fill="none"
          strokeWidth="1.5"
          strokeDasharray="7 5"
          className="stroke-input transition-colors group-hover:animate-dash group-hover:stroke-primary"
        />
      </svg>
      <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-card text-primary shadow-md ring-1 ring-border transition-transform duration-300 group-hover:-translate-y-1 group-hover:scale-105">
        <span className="absolute inset-0 rounded-2xl bg-primary/20 animate-ping-soft" />
        <Upload
          size={28}
          className="relative transition-transform duration-300 group-hover:-translate-y-0.5"
        />
      </span>
      <strong className="relative mt-5 text-sm text-foreground">{title}</strong>
      <span className="relative mt-1 text-xs">{hint}</span>
    </button>
  );
}

/**
 * Fundo que desliza até a opção escolhida num grupo de botões de mesma
 * largura (grade com `p-1` e `gap-1`).
 */
export function SlidingPill({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return (
    <span
      aria-hidden
      className="absolute bottom-1 left-1 top-1 rounded-md bg-card shadow-sm ring-1 ring-border transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.25,1.15)]"
      style={{
        width: `calc((100% - 8px - ${(count - 1) * 4}px) / ${count})`,
        transform: `translateX(calc(${index} * (100% + 4px)))`,
      }}
    />
  );
}
