import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// O app roda inteiro no navegador: o build é estático (página inicial
// pré-renderizada), pronto para qualquer hospedagem de arquivos.
// Para publicar num subcaminho (GitHub Pages), use STATIC_BASE=/nome-do-repo/.
const base = process.env["STATIC_BASE"] ?? "/";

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
      // O MuPDF (~10 MB, só usado na edição de texto) entra no cache quando for usado.
      .filter((file) => !file.endsWith(".map") && !/mupdf-wasm.*\.wasm$/.test(file))
      .sort();
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify(files) });
  },
};

export default defineConfig({
  base,
  server: { port: 8080 },
  // Worker da edição de texto: módulo ES (o MuPDF usa await no topo).
  worker: { format: "es" },
  // O MuPDF acha o próprio .wasm via import.meta.url: não pode ser pré-empacotado.
  optimizeDeps: { exclude: ["mupdf"] },
  resolve: {
    // Usa os "paths" do tsconfig.json (ex.: "@/" → src/).
    tsconfigPaths: true,
    // Uma única cópia do React (evita "Invalid hook call" com dependências duplicadas).
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  },
  plugins: [
    tailwindcss(),
    tanstackStart({
      // src/server.ts: devolve uma página de erro amigável se a renderização falhar.
      server: { entry: "server" },
      // Gera o HTML da página inicial no build; o resto roda no navegador.
      prerender: { enabled: true, crawlLinks: false },
      pages: [{ path: "/" }],
    }),
    viteReact(),
    precacheManifest,
  ],
});
