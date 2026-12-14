import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { applyTheme } from "@/lib/theme";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  // O tema real só é conhecido no cliente (o script do <head> já o aplicou).
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    applyTheme(next ? "dark" : "light");
    setDark(next);
  }

  const label = dark ? "Usar tema claro" : "Usar tema escuro";
  // Sol e lua trocam de lugar girando.
  const icon = "absolute transition-all duration-500 ease-[cubic-bezier(0.2,0.9,0.25,1.2)]";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="group relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-border bg-card/80 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:text-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90"
    >
      <Sun
        size={17}
        className={`${icon} ${dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"}`}
      />
      <Moon
        size={17}
        className={`${icon} ${dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"}`}
      />
    </button>
  );
}
