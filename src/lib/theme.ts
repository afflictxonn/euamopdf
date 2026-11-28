export const THEME_STORAGE_KEY = "euamopdf-theme";

export type Theme = "light" | "dark";

/**
 * Roda no <head> antes da primeira pintura: aplica o tema salvo (ou o do
 * sistema) e evita o "flash" de tela clara ao abrir no modo escuro.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark")}}catch(e){}})();`;

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Armazenamento indisponível (aba anônima etc.): o tema vale só nesta visita.
  }
}
