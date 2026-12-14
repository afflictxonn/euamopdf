// Moldura do app: barra lateral (com indicador que desliza até o módulo
// ativo) e barra superior fixa (Sticky Nav), que vira vidro ao rolar a página
// e mostra o progresso da rolagem.
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ChevronRight,
  FilePenLine,
  FilePlus2,
  HelpCircle,
  Home,
  LockKeyhole,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { APP_NAME, BrandName, LogoMark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { InstallButton } from "@/components/install-button";

export type View = "home" | "editor" | "convert" | "security";

const NAV: { id: View; label: string; icon: ReactNode; hint: string }[] = [
  { id: "home", label: "Início", icon: <Home />, hint: "Visão geral" },
  {
    id: "editor",
    label: "Editar PDF",
    icon: <FilePenLine />,
    hint: "Organizar, texto e marcações",
  },
  {
    id: "convert",
    label: "Converter",
    icon: <ArrowLeftRight />,
    hint: "Word, PDF, Excel, imagens",
  },
  { id: "security", label: "Segurança", icon: <ShieldCheck />, hint: "Como seus arquivos ficam" },
];

/** Altura de cada item do menu + espaço entre eles (para o indicador). */
const ITEM = 44;
const GAP = 4;

export function Sidebar({
  view,
  open,
  mobileOpen,
  onToggle,
  onChoose,
  onNew,
}: {
  view: View;
  open: boolean;
  mobileOpen: boolean;
  onToggle: () => void;
  onChoose: (view: View) => void;
  onNew: () => void;
}) {
  const active = NAV.findIndex((item) => item.id === view);
  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-sidebar-border bg-sidebar/90 backdrop-blur-xl transition-[width,transform] duration-300 ${open ? "w-[264px]" : "w-[82px]"} ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
    >
      <div
        className={`flex h-[76px] shrink-0 items-center border-b border-sidebar-border ${open ? "justify-between px-5" : "justify-center px-3"}`}
      >
        {open && (
          <button
            type="button"
            onClick={() => onChoose("home")}
            className="group flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${APP_NAME} — início`}
          >
            <LogoMark className="h-9 w-9 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110" />
            <BrandName className="text-xl" />
          </button>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggle}
          aria-label={open ? "Ocultar barra lateral" : "Mostrar barra lateral"}
          title={open ? "Ocultar barra lateral" : "Mostrar barra lateral"}
          className="transition-transform active:scale-90"
        >
          {open ? <PanelLeftClose /> : <PanelLeftOpen />}
        </Button>
      </div>

      <div className="flex-1 px-4 pt-5">
        <button
          type="button"
          onClick={onNew}
          title={open ? undefined : "Novo documento"}
          aria-label="Novo documento"
          className={`shine group flex h-11 w-full items-center gap-2.5 rounded-xl bg-gradient-to-br from-primary to-[color-mix(in_oklch,var(--primary)_70%,orange)] text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0 active:scale-[0.98] ${open ? "px-4" : "justify-center"}`}
        >
          <FilePlus2
            size={18}
            className="shrink-0 transition-transform duration-300 group-hover:rotate-90"
          />
          {open && (
            <>
              <span className="flex-1 text-left">Novo documento</span>
              <ChevronRight
                size={16}
                className="transition-transform group-hover:translate-x-0.5"
              />
            </>
          )}
        </button>

        {open && (
          <p className="mt-6 px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Módulos
          </p>
        )}
        <nav className={`relative ${open ? "mt-2" : "mt-6"}`} aria-label="Módulos">
          {/* Indicador que desliza até o item ativo. */}
          {active >= 0 && (
            <span
              aria-hidden
              className="absolute inset-x-0 top-0 rounded-xl bg-primary/10 ring-1 ring-primary/20 transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.25,1.15)]"
              style={{ height: ITEM, transform: `translateY(${active * (ITEM + GAP)}px)` }}
            >
              <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary" />
            </span>
          )}
          <ul className="relative space-y-1">
            {NAV.map((item) => {
              const isActive = item.id === view;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onChoose(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`group/nav relative flex w-full items-center gap-3 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${open ? "px-3" : "justify-center"} ${isActive ? "text-primary" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"}`}
                    style={{ height: ITEM }}
                  >
                    <span className="flex shrink-0 transition-transform duration-200 group-hover/nav:translate-x-0.5 [&_svg]:size-[18px]">
                      {item.icon}
                    </span>
                    {open ? (
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate">{item.label}</span>
                        <span
                          className={`block truncate text-[10px] font-medium text-primary/70 ${isActive ? "" : "hidden"}`}
                        >
                          {item.hint}
                        </span>
                      </span>
                    ) : (
                      // Dica ao lado do ícone quando a barra está recolhida.
                      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-semibold text-background opacity-0 shadow-lg transition-all duration-150 group-hover/nav:translate-x-0 group-hover/nav:opacity-100">
                        {item.label}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      <div className={`shrink-0 p-4 ${open ? "" : "flex justify-center"}`}>
        <div
          className={`spotlight flex items-center gap-3 rounded-xl border border-sidebar-border bg-card/60 ${open ? "p-3" : "p-2"}`}
          style={{ "--spot-size": "220px" } as React.CSSProperties}
          title={open ? undefined : "Seus arquivos ficam no seu dispositivo"}
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <span className="absolute inset-0 rounded-full bg-primary/25 animate-ping-soft" />
            <LockKeyhole size={16} className="relative" />
          </span>
          {open && (
            <span className="text-xs font-semibold">
              100% no navegador
              <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">
                Seus arquivos não saem do seu dispositivo
              </span>
            </span>
          )}
        </div>
      </div>
    </aside>
  );
}

/**
 * Barra superior fixa. Transparente no topo; ao rolar, ganha fundo de vidro,
 * sombra e uma barra com o progresso da rolagem.
 */
export function TopBar({
  crumb,
  title,
  onMenu,
  onHelp,
}: {
  crumb: string;
  title: string;
  onMenu: () => void;
  onHelp: () => void;
}) {
  const [scrolled, setScrolled] = useState(false);
  const barRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      barRef.current?.style.setProperty("transform", `scaleX(${progress})`);
      setScrolled(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <header
      data-scrolled={scrolled ? "" : undefined}
      className="sticky top-0 z-20 border-b border-transparent bg-background/60 backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-300 data-[scrolled]:border-border data-[scrolled]:bg-card/75 data-[scrolled]:shadow-[0_10px_30px_-18px_rgb(0_0_0/0.45)] data-[scrolled]:backdrop-blur-xl"
    >
      <div className="flex h-[76px] items-center justify-between px-5 sm:px-8 lg:px-10">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={onMenu}
            aria-label="Abrir menu"
          >
            <Menu />
          </Button>
          <div
            key={title}
            className="min-w-0 animate-in fade-in-0 slide-in-from-bottom-1 duration-300"
          >
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-primary">
              {APP_NAME}
              <ChevronRight size={11} className="opacity-60" />
              {crumb}
            </p>
            <h1 className="mt-1 truncate text-lg font-extrabold tracking-tight sm:text-xl">
              {title}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <InstallButton />
          <ThemeToggle />
          <button
            type="button"
            onClick={onHelp}
            className="group flex h-9 items-center gap-2 rounded-full border border-border bg-card/80 px-3 text-sm font-semibold shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:text-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0"
          >
            <HelpCircle
              size={16}
              className="transition-transform duration-300 group-hover:rotate-12"
            />
            <span className="hidden sm:inline">Ajuda</span>
          </button>
        </div>
      </div>
      <span
        ref={barRef}
        aria-hidden
        style={{ transform: "scaleX(0)" }}
        className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-gradient-to-r from-primary via-primary to-orange-400 transition-transform duration-150"
      />
    </header>
  );
}
