# EuAmoPDF

Editor e conversor de PDF gratuito que roda **inteiramente no navegador**. Junte
vários arquivos, reorganize, gire, anote, converta entre formatos e exporte —
sem enviar nada para servidor nenhum.

**Acesse:** https://afflictxonn.github.io/euamopdf/

## Funcionalidades

- **Juntar PDFs** — carregue vários arquivos e monte um único documento.
- **Imagens para PDF** — JPG, PNG e WebP viram páginas do documento.
- **Arrastar e soltar** — solte arquivos em qualquer ponto da página.
- **Organizar páginas** — arraste para reordenar, duplique ou remova páginas.
- **Girar páginas** — 90° para a esquerda ou para a direita.
- **Editar o texto do PDF** — aba “Editar texto”: clique num parágrafo para mudar o texto,
  a fonte, o tamanho, a cor, negrito/itálico/sublinhado e o alinhamento; mova, alargue ou apague
  caixas e adicione parágrafos novos (também sobre imagens). O texto antigo é removido de verdade
  e o novo continua selecionável. O texto editado usa fontes padrão (Helvetica, Times, Courier).
- **Marcar e comentar** — aba “Marcar”: realce, sublinhado e tachado sobre o texto, caneta e
  marca-texto livres, retângulo, elipse, linha, seta, caixas de texto e comentários. Selecione
  para mover, mudar a cor ou apagar; tem desfazer próprio. Ao salvar, tudo vira anotação de
  verdade do PDF (aparece e pode ser editada em qualquer leitor, como Acrobat ou o navegador) e
  continua editável no app: ao voltar à aba, as marcações salvas podem ser selecionadas, movidas
  e apagadas. Anotações feitas por outros programas não são alteradas.
- **OCR em páginas escaneadas** — numa página sem texto (escaneada ou imagem), a aba “Marcar”
  oferece “Reconhecer texto”: o Tesseract roda no navegador e permite realçar, sublinhar e tachar
  as palavras reconhecidas. A página não é enviada para nenhum servidor.
- **Selecionar páginas** — escolha só as páginas que vão para o novo arquivo.
- **Qualidade original** — páginas de PDF são copiadas do arquivo de origem: o texto continua
  selecionável e pesquisável, e o tamanho e a orientação são mantidos.
- **PDFs com senha** — o app pede a senha para abrir o arquivo.
- **Dividir** — gere um PDF por página ou um a cada N páginas (baixados num .zip).
- **Comprimir** — qualidades média e baixa reduzem PDFs escaneados ou com muitas fotos.
- **Converter arquivos** — Word → PDF, PDF → Word/JPG/PNG/texto, Excel ⇄ CSV, planilhas → PDF,
  imagens (JPG, PNG, WebP, GIF, BMP, AVIF, SVG) entre si e para PDF, Markdown/HTML/TXT → PDF ou Word.
  Vários arquivos de uma vez (baixados num .zip) e opção de juntar tudo num único PDF.
- **Instalar e usar offline** — instale como app (Chrome, Edge, Android) e use sem internet;
  depois de instalado, dá para abrir PDFs direto pelo sistema ("Abrir com").
- **Desfazer e refazer** — Ctrl+Z / Ctrl+Y em qualquer alteração nas páginas.
- **Privacidade** — o processamento acontece em memória, no seu dispositivo.

## Rodando localmente

Requer [Node.js](https://nodejs.org/) 20+ (ou [Bun](https://bun.sh/)).

```sh
npm install
npm run dev
```

Outros scripts:

| Comando           | O que faz                       |
| ----------------- | ------------------------------- |
| `npm run build`   | Gera o build de produção        |
| `npm run preview` | Serve o build localmente        |
| `npm run lint`    | Verifica o código com o ESLint  |
| `npm run format`  | Formata o código com o Prettier |

## Publicação

O build é estático (a página inicial é pré-renderizada) e a saída fica em
`dist/client` — basta servir essa pasta em qualquer hospedagem de arquivos.

Cada push na branch `main` publica o site no GitHub Pages pelo workflow
[`deploy-pages.yml`](.github/workflows/deploy-pages.yml), que define
`STATIC_BASE` com o caminho do repositório:

```sh
STATIC_BASE=/euamopdf/ npm run build   # site servido em /euamopdf/
```

Sem `STATIC_BASE`, o site é gerado para a raiz do domínio (`/`).

## Tecnologias

- [TanStack Start](https://tanstack.com/start) + React 19 + TypeScript
- Tailwind CSS 4 e componentes [shadcn/ui](https://ui.shadcn.com/)
- [PDF.js](https://mozilla.github.io/pdf.js/) para ler e renderizar PDFs
- [pdf-lib](https://pdf-lib.js.org/) para montar o arquivo final
- [MuPDF.js](https://mupdf.readthedocs.io/) (WebAssembly, num worker) para ler e remover o texto
  na edição de texto e para gravar as anotações da aba “Marcar” — carregado só quando uma
  dessas abas é usada
- [Tesseract.js](https://tesseract.projects.naptha.com/) (WebAssembly) para o OCR em português —
  o motor e o idioma (~5 MB baixados) são servidos pelo próprio site em `ocr/<versão>/` e só são
  baixados quando alguém usa o OCR

## Licença

[AGPL-3.0-or-later](LICENSE). O app usa o MuPDF, distribuído sob a AGPL: quem publicar uma
versão modificada do site precisa disponibilizar o código-fonte dela.
