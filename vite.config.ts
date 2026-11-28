// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

// Build estático para o GitHub Pages: ative com STATIC_BASE=/nome-do-repo/.
// Sem a variável, o build continua igual (servidor SSR, usado pelo Lovable).
const staticBase = process.env["STATIC_BASE"];

/**
 * Gera precache.json com todos os arquivos do app (JS, CSS, worker do PDF.js…).
 * O service worker (public/sw.js) baixa essa lista ao ser instalado, para o
 * app funcionar offline já depois da primeira visita.
 */
const precacheManifest: Plugin = {
  name: "euamopdf:precache-manifest",
  apply: "build",
  generateBundle(_options, bundle) {
    if (this.environment.name !== "client") return;
    const files = Object.keys(bundle)
      .filter((file) => !file.endsWith(".map"))
      .sort();
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify(files) });
  },
};

export default defineConfig(
  staticBase
    ? {
        vite: { base: staticBase },
        plugins: [precacheManifest],
        nitro: false,
        tanstackStart: {
          server: { entry: "server" },
          // Gera o HTML da página inicial no build; o resto roda no navegador.
          prerender: { enabled: true, crawlLinks: false },
          pages: [{ path: "/" }],
        },
      }
    : {
        plugins: [precacheManifest],
        tanstackStart: {
          // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
          // nitro/vite builds from this
          server: { entry: "server" },
        },
      },
);
