// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Build estático para o GitHub Pages: ative com STATIC_BASE=/nome-do-repo/.
// Sem a variável, o build continua igual (servidor SSR, usado pelo Lovable).
const staticBase = process.env["STATIC_BASE"];

export default defineConfig(
  staticBase
    ? {
        vite: { base: staticBase },
        nitro: false,
        tanstackStart: {
          server: { entry: "server" },
          // Gera o HTML da página inicial no build; o resto roda no navegador.
          prerender: { enabled: true, crawlLinks: false },
          pages: [{ path: "/" }],
        },
      }
    : {
        tanstackStart: {
          // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
          // nitro/vite builds from this
          server: { entry: "server" },
        },
      },
);
