import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronRight,
  CloudOff,
  Download,
  FilePenLine,
  FileText,
  Files,
  Highlighter,
  ImagePlus,
  Layers,
  LockKeyhole,
  MousePointerClick,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Type,
  Upload,
  UserX,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/fx";

type Feature = {
  icon: ReactNode;
  title: string;
  description: string;
  /** Cor do ícone (gradiente). */
  tone: string;
  target: "edit" | "convert" | "security";
};

const FEATURES: Feature[] = [
  {
    icon: <Type />,
    title: "Editar texto",
    description: "Corrija palavras, mude fontes e cores ou adicione parágrafos.",
    tone: "from-sky-500 to-indigo-600",
    target: "edit",
  },
  {
    icon: <Highlighter />,
    title: "Marcar e comentar",
    description: "Realce o texto, desenhe, adicione setas, caixas de texto e comentários.",
    tone: "from-amber-400 to-orange-500",
    target: "edit",
  },
  {
    icon: <Files />,
    title: "Juntar PDFs",
    description: "Combine vários arquivos em um único documento.",
    tone: "from-rose-500 to-red-700",
    target: "edit",
  },
  {
    icon: <Layers />,
    title: "Organizar páginas",
    description: "Reordene arrastando, duplique ou remova páginas.",
    tone: "from-violet-500 to-fuchsia-600",
    target: "edit",
  },
  {
    icon: <RotateCw />,
    title: "Girar páginas",
    description: "Corrija páginas de lado ou de cabeça para baixo.",
    tone: "from-emerald-500 to-teal-600",
    target: "edit",
  },
  {
    icon: <ImagePlus />,
    title: "Imagens para PDF",
    description: "Transforme fotos JPG, PNG ou WebP em PDF.",
    tone: "from-pink-500 to-rose-600",
    target: "edit",
  },
  {
    icon: <ArrowLeftRight />,
    title: "Converter arquivos",
    description: "Word ⇄ PDF, PDF para JPG, Excel ⇄ CSV, imagens e mais.",
    tone: "from-cyan-500 to-blue-600",
    target: "convert",
  },
  {
    icon: <LockKeyhole />,
    title: "100% privado",
    description: "Nada é enviado para servidores. Veja como protegemos seus arquivos.",
    tone: "from-zinc-600 to-zinc-800",
    target: "security",
  },
];

const SECTIONS = [
  { id: "ferramentas", label: "Ferramentas" },
  { id: "como-funciona", label: "Como funciona" },
  { id: "privacidade", label: "Privacidade" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export function HomeView({
  onEdit,
  onConvert,
  onSecurity,
}: {
  onEdit: () => void;
  onConvert: () => void;
  onSecurity: () => void;
}) {
  const open = { edit: onEdit, convert: onConvert, security: onSecurity };
  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 lg:px-10 lg:py-14">
      <Hero onEdit={onEdit} onConvert={onConvert} />

      <SectionNav />

      <section id="ferramentas" className="scroll-mt-40 pt-6" aria-labelledby="tools-title">
        <SectionTitle
          id="tools-title"
          eyebrow="Ferramentas"
          title="O que você pode fazer"
          description="Tudo em um só lugar, direto no navegador."
        />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature, i) => (
            <Reveal key={feature.title} delay={(i % 4) * 70}>
              <FeatureCard {...feature} onClick={open[feature.target]} />
            </Reveal>
          ))}
        </div>
      </section>

      <section id="como-funciona" className="scroll-mt-40 pt-20" aria-labelledby="how-title">
        <SectionTitle
          id="how-title"
          eyebrow="Como funciona"
          title="Três passos, nenhum cadastro"
          description="Do arquivo original ao PDF novo em segundos."
        />
        <ol className="relative mt-8 grid gap-4 md:grid-cols-3">
          {/* Linha que liga os passos. */}
          <span
            aria-hidden
            className="absolute left-[16%] right-[16%] top-10 hidden h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent md:block"
          />
          {[
            {
              icon: <Upload />,
              title: "Escolha os arquivos",
              text: "Clique em “Editar PDF” ou solte PDFs e imagens em qualquer lugar da página.",
            },
            {
              icon: <MousePointerClick />,
              title: "Edite do seu jeito",
              text: "Organize as páginas, corrija o texto, realce trechos, desenhe e comente.",
            },
            {
              icon: <Download />,
              title: "Baixe o resultado",
              text: "Gere o novo PDF com um clique — ele é montado e baixado no seu dispositivo.",
            },
          ].map((step, i) => (
            <Reveal as="li" key={step.title} delay={i * 120}>
              <div className="spotlight group h-full rounded-2xl border border-border bg-card p-6 text-center shadow-sm transition-transform duration-300 hover:-translate-y-1">
                <span className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 [&_svg]:size-6">
                  {step.icon}
                  <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-foreground text-[11px] font-extrabold text-background">
                    {i + 1}
                  </span>
                </span>
                <h4 className="mt-5 font-bold">{step.title}</h4>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.text}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </section>

      <section id="privacidade" className="scroll-mt-40 pt-20" aria-labelledby="privacy-title">
        <Reveal>
          <div
            className="spotlight relative overflow-hidden rounded-2xl border border-primary/25 bg-card p-7 shadow-sm sm:p-10"
            style={{ "--spot-size": "560px" } as React.CSSProperties}
          >
            <span
              aria-hidden
              className="dot-grid absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_60%)]"
            />
            <div className="relative grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
              <div>
                <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-primary">
                  <ShieldCheck size={14} /> Privacidade
                </span>
                <h3
                  id="privacy-title"
                  className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl"
                >
                  Seus arquivos nunca saem do seu computador
                </h3>
                <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                  Tudo é processado no próprio navegador. Nenhum arquivo é enviado, guardado ou
                  compartilhado — ao fechar a aba, nada fica para trás.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Button variant="hero" size="hero" className="shine" onClick={onEdit}>
                    <FilePenLine /> Começar agora <ChevronRight />
                  </Button>
                  <Button variant="outline" size="hero" onClick={onSecurity}>
                    Saiba mais
                  </Button>
                </div>
              </div>
              <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
                {[
                  [<CloudOff key="i" />, "Sem upload", "O arquivo não vai para nenhum servidor."],
                  [<UserX key="i" />, "Sem cadastro", "Abra o site e use, sem conta."],
                  [<WifiOff key="i" />, "Funciona offline", "Instale o app e use sem internet."],
                ].map(([icon, title, text], i) => (
                  <Reveal as="li" key={String(title)} delay={150 + i * 100}>
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-background/70 p-3 backdrop-blur transition-colors hover:border-primary/40">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-5">
                        {icon}
                      </span>
                      <span>
                        <strong className="block text-sm">{title}</strong>
                        <span className="block text-xs text-muted-foreground">{text}</span>
                      </span>
                    </div>
                  </Reveal>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  );
}

function Hero({ onEdit, onConvert }: { onEdit: () => void; onConvert: () => void }) {
  const stackRef = useRef<HTMLDivElement>(null);
  // Os documentos inclinam na direção do cursor.
  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    const el = stackRef.current;
    if (!el || e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(900px) rotateY(${x * 14}deg) rotateX(${-y * 10}deg)`;
  };
  const reset = () => {
    if (stackRef.current) stackRef.current.style.transform = "";
  };

  return (
    <section
      onPointerMove={tilt}
      onPointerLeave={reset}
      className="spotlight relative grid min-h-[460px] items-center gap-10 overflow-hidden rounded-3xl border border-border bg-card px-7 py-12 shadow-sm sm:px-12 lg:grid-cols-[1.05fr_.95fr] lg:px-16"
      style={{ "--spot-size": "700px" } as React.CSSProperties}
    >
      <span
        aria-hidden
        className="dot-grid absolute inset-0 opacity-70 [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_65%)]"
      />
      <span
        aria-hidden
        className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/20 blur-3xl"
      />
      <div className="relative animate-welcome">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-primary">
          <Sparkles size={14} className="animate-pulse" /> Seu espaço de documentos
        </span>
        <h2 className="mt-5 max-w-xl text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
          Seus PDFs,{" "}
          <span className="bg-gradient-to-r from-primary to-orange-500 bg-clip-text text-transparent">
            do jeito que você precisa
          </span>
        </h2>
        <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">
          Junte, organize, edite o texto, marque e converta seus PDFs de forma simples. Clique no
          botão abaixo ou arraste os arquivos para qualquer lugar desta página — tudo acontece no
          seu navegador.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button
            variant="hero"
            size="hero"
            className="shine group shadow-primary/30 transition-all hover:-translate-y-0.5 hover:shadow-xl"
            onClick={onEdit}
          >
            <FilePenLine /> Editar PDF{" "}
            <ChevronRight className="transition-transform group-hover:translate-x-1" />
          </Button>
          <Button
            variant="outline"
            size="hero"
            className="group bg-card/70 backdrop-blur transition-all hover:-translate-y-0.5"
            onClick={onConvert}
          >
            <ArrowLeftRight className="transition-transform duration-300 group-hover:rotate-180" />{" "}
            Converter arquivos
          </Button>
        </div>
        <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-muted-foreground">
          {["Sem cadastro", "Sem upload", "Funciona offline"].map((item) => (
            <li key={item} className="flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Check size={11} strokeWidth={3} />
              </span>
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div
        className="relative mx-auto flex h-[330px] w-full max-w-[440px] items-center justify-center"
        aria-hidden="true"
      >
        <div
          ref={stackRef}
          className="relative h-full w-full transition-transform duration-300 ease-out [transform-style:preserve-3d]"
        >
          <div className="absolute left-1/2 top-1/2 h-60 w-44 -translate-x-[70%] -translate-y-1/2 -rotate-6 rounded-xl border border-border bg-secondary shadow-lg" />
          <div className="absolute left-1/2 top-1/2 h-64 w-48 -translate-x-[40%] -translate-y-1/2 rotate-6 animate-float rounded-xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-md shadow-primary/30">
                <FileText size={26} />
              </span>
              <FilePenLine className="text-primary" size={28} />
            </div>
            <div className="mt-7 space-y-3">
              <span className="relative block h-2 overflow-hidden rounded bg-border">
                <span className="absolute inset-y-0 left-0 w-3/5 rounded bg-yellow-300/80" />
              </span>
              <span className="block h-2 w-4/5 rounded bg-border" />
              <span className="block h-2 w-3/5 rounded bg-border" />
            </div>
            <div className="mt-7 flex items-center gap-2 text-xs font-bold text-primary">
              <Check size={17} /> Pronto para editar
            </div>
          </div>
          {/* Selos flutuantes. */}
          <FloatingChip className="left-0 top-10" delay="0s">
            <Type size={13} className="text-sky-500" /> Texto editável
          </FloatingChip>
          <FloatingChip className="right-0 top-24" delay="-1.6s">
            <Highlighter size={13} className="text-amber-500" /> Realce
          </FloatingChip>
          <FloatingChip className="bottom-8 left-6" delay="-3.2s">
            <LockKeyhole size={13} className="text-primary" /> 100% local
          </FloatingChip>
        </div>
      </div>
    </section>
  );
}

function FloatingChip({
  children,
  className,
  delay,
}: {
  children: ReactNode;
  className: string;
  delay: string;
}) {
  return (
    <span
      className={`absolute flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-3 py-1.5 text-[11px] font-bold shadow-lg backdrop-blur animate-float ${className}`}
      style={{ animationDelay: delay }}
    >
      {children}
    </span>
  );
}

/**
 * Navegação das seções que gruda embaixo da barra superior ao rolar (Sticky
 * Nav), com a pílula deslizando até a seção visível.
 */
function SectionNav() {
  const [active, setActive] = useState<SectionId>("ferramentas");
  const [stuck, setStuck] = useState(false);
  const [pill, setPill] = useState({ left: 0, width: 0 });
  const buttons = useRef(new Map<SectionId, HTMLButtonElement>());
  const sentinel = useRef<HTMLSpanElement>(null);

  // Seção visível: a que cruza o meio da tela.
  useEffect(() => {
    // No fim da página a última seção pode não chegar ao meio da tela.
    const last = SECTIONS.at(-1)!.id;
    const atEnd = () =>
      window.scrollY > 0 &&
      window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 4;
    const observer = new IntersectionObserver(
      (entries) => {
        if (atEnd()) return setActive(last);
        for (const entry of entries)
          if (entry.isIntersecting) setActive(entry.target.id as SectionId);
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    for (const { id } of SECTIONS) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    const onScroll = () => {
      if (atEnd()) setActive(last);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  // "Grudou": o marcador logo acima da barra saiu de baixo do cabeçalho.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(!!entry && !entry.isIntersecting && entry.boundingClientRect.top < 89),
      { rootMargin: "-89px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => {
      const el = buttons.current.get(active);
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [active]);

  return (
    <>
      <span ref={sentinel} aria-hidden className="block h-px" />
      <nav
        aria-label="Seções da página"
        className="sticky top-[88px] z-10 mt-8 flex justify-center"
      >
        <div
          className={`relative flex gap-1 rounded-full border p-1 transition-all duration-300 ${stuck ? "border-border bg-card/80 shadow-xl shadow-black/10 backdrop-blur-xl" : "border-transparent bg-muted/70"}`}
        >
          <span
            aria-hidden
            className="absolute top-1 bottom-1 rounded-full bg-primary shadow-md shadow-primary/30 transition-all duration-500 ease-[cubic-bezier(0.2,0.9,0.25,1.15)]"
            style={{ left: pill.left, width: pill.width }}
          />
          {SECTIONS.map(({ id, label }) => (
            <button
              key={id}
              ref={(el) => {
                if (el) buttons.current.set(id, el);
                else buttons.current.delete(id);
              }}
              type="button"
              aria-current={active === id ? "true" : undefined}
              onClick={() => {
                setActive(id);
                document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
              }}
              className={`relative rounded-full px-4 py-1.5 text-xs font-bold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm ${active === id ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}

function SectionTitle({
  id,
  eyebrow,
  title,
  description,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <Reveal>
      <p className="text-xs font-bold uppercase tracking-wider text-primary">{eyebrow}</p>
      <h3 id={id} className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
        {title}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </Reveal>
  );
}

function FeatureCard({
  icon,
  title,
  description,
  tone,
  onClick,
}: Feature & { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="spotlight group flex h-full w-full flex-col items-start rounded-2xl border border-border bg-card p-5 text-left shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 [&_svg]:size-5 ${tone}`}
      >
        {icon}
      </span>
      <strong className="mt-4 block text-sm font-bold">{title}</strong>
      <span className="mt-1 block flex-1 text-xs leading-5 text-muted-foreground">
        {description}
      </span>
      <span className="mt-4 flex items-center gap-1 text-xs font-bold text-primary opacity-0 transition-all duration-300 group-hover:translate-x-1 group-hover:opacity-100 group-focus-visible:opacity-100">
        Abrir <ArrowRight size={13} />
      </span>
    </button>
  );
}
