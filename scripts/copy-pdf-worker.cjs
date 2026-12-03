/**
 * Syncs PDF.js v5 static assets from `pdfjs-dist` into `public/pdfjs/`:
 * - pdf.worker.min.mjs (worker thread)
 * - cmaps/ (CID / CJK character maps)
 * - standard_fonts/ (14 PDF base fonts + Liberation fallbacks)
 * - wasm/ (OpenJPEG, JBIG2, QCMS, QuickJS decoders)
 *
 * Run from npm `postinstall` or manually after upgrading pdfjs-dist.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const pdfjsRoot = path.join(root, "node_modules", "pdfjs-dist");
const publicPdfjs = path.join(root, "public", "pdfjs");

if (!fs.existsSync(pdfjsRoot)) {
  console.warn("[copy-pdf-worker] Skipped: pdfjs-dist not found at", pdfjsRoot);
  process.exit(0);
}

function copyDirRel(name) {
  const src = path.join(pdfjsRoot, name);
  const dst = path.join(publicPdfjs, name);
  if (!fs.existsSync(src)) {
    console.warn("[copy-pdf-worker] Missing optional dir:", src);
    return;
  }
  fs.cpSync(src, dst, { recursive: true });
}

if (fs.existsSync(publicPdfjs)) {
  fs.rmSync(publicPdfjs, { recursive: true, force: true });
}
fs.mkdirSync(publicPdfjs, { recursive: true });

const workerSrc = path.join(pdfjsRoot, "build", "pdf.worker.min.mjs");
const workerDst = path.join(publicPdfjs, "pdf.worker.min.mjs");
if (!fs.existsSync(workerSrc)) {
  console.warn("[copy-pdf-worker] Worker not found at", workerSrc);
  process.exit(0);
}
fs.copyFileSync(workerSrc, workerDst);

for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  copyDirRel(dir);
}

console.log(
  "[copy-pdf-worker] Synced pdf.worker.min.mjs + cmaps/ + standard_fonts/ + wasm/ → public/pdfjs/",
);
