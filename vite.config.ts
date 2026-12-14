import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig, type Plugin } from "vite";

// O app roda inteiro no navegador: o build é estático (página inicial
// pré-renderizada), pronto para qualquer hospedagem de arquivos.
// Para publicar num subcaminho (GitHub Pages), use STATIC_BASE=/nome-do-repo/.
const base = process.env["STATIC_BASE"] ?? "/";

/**
 * OCR (Tesseract, WebAssembly): o worker, o motor e o idioma português são
 * servidos pelo próprio site em ocr/<versão>/ — nada vem de CDN de terceiros.
 * Só são baixados quando alguém usa o OCR (ficam fora do precache).
 */
const require = createRequire(import.meta.url);
const tesseractVersion = (require("tesseract.js/package.json") as { version: string }).version;
const OCR_DIR = `ocr/${tesseractVersion}/`;
const ocrFiles: Record<string, string> = {
  "worker.min.js": require.resolve("tesseract.js/dist/worker.min.js"),
  // Só os motores LSTM (o app usa OEM.LSTM_ONLY); o Tesseract escolhe pelo suporte a SIMD.
  "tesseract-core-lstm.wasm.js": require.resolve("tesseract.js-core/tesseract-core-lstm.wasm.js"),
  "tesseract-core-simd-lstm.wasm.js":
    require.resolve("tesseract.js-core/tesseract-core-simd-lstm.wasm.js"),
  "tesseract-core-relaxedsimd-lstm.wasm.js":
    require.resolve("tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js"),
  "por.traineddata.gz": require.resolve("@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz"),
};

const ocrAssets: Plugin = {
  name: "euamopdf:ocr-assets",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? "").split("?")[0] ?? "";
      const prefix = `${base}${OCR_DIR}`;
      const file = path.startsWith(prefix) ? ocrFiles[path.slice(prefix.length)] : undefined;
      if (!file) return next();
      res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : "application/gzip");
      res.end(readFileSync(file));
    });
  },
  generateBundle() {
    if (this.environment.name !== "client") return;
    for (const [name, file] of Object.entries(ocrFiles)) {
      this.emitFile({ type: "asset", fileName: `${OCR_DIR}${name}`, source: readFileSync(file) });
    }
  },
};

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
      .filter(
        (file) =>
          !file.endsWith(".map") &&
          !/mupdf-wasm.*\.wasm$/.test(file) &&
          // O OCR (~13 MB, 3 variantes do motor) também só entra no cache quando for usado.
          !file.startsWith("ocr/"),
      )
      .sort();
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify(files) });
  },
};

export default defineConfig({
  base,
  server: { port: 8080 },
  define: { "import.meta.env.VITE_OCR_DIR": JSON.stringify(OCR_DIR) },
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
    ocrAssets,
    precacheManifest,
  ],
});
