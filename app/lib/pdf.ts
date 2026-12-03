import type {
  PageViewport,
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist";

export type { PDFDocumentProxy };

/** Served from `public/pdfjs/`; see `scripts/copy-pdf-worker.cjs` (pdfjs-dist v5). */
const PDFJS_PUBLIC_BASE = "/pdfjs";

let workerConfigured = false;
let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist");
  }
  return pdfjsPromise;
}

async function configurePdfWorker(): Promise<void> {
  if (!workerConfigured) {
    const pdfjsLib = await getPdfjs();
    // Same-origin worker + wasm/cmaps/fonts from `public/pdfjs/` (see copy-pdf-worker.cjs).
    // CDN workers often fail (offline, embed blocks cross-origin fetch, version drift).
    pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_PUBLIC_BASE}/pdf.worker.min.mjs`;
    workerConfigured = true;
  }
}

function formatPdfLoadError(
  err: unknown,
  hint: { urlMode: boolean },
): string {
  const tail =
    hint.urlMode
      ? " Check the signed URL (404/expired), CORS, and network tab."
      : "";
  if (err instanceof Error) {
    const msg = err.message || err.name || "Unknown Error";
    const lower = msg.toLowerCase();
    if (
      lower.includes("password") ||
      lower.includes("encrypt") ||
      lower.includes("needpassword")
    ) {
      return `PDF is password-protected or encrypted: ${msg}${tail}`;
    }
    if (
      lower.includes("worker") ||
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("load worker")
    ) {
      return `PDF.js worker or network error: ${msg} Ensure ${PDFJS_PUBLIC_BASE}/pdf.worker.min.mjs is reachable.${tail}`;
    }
    if (lower.includes("invalid pdf") || lower.includes("pdf header")) {
      return `Invalid or corrupted PDF: ${msg}${tail}`;
    }
    return `${msg}${tail}`;
  }
  return `Failed to load PDF: ${String(err)}${tail}`;
}

async function fetchPdfAsArrayBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, {
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(
      `Failed to fetch PDF (${res.status} ${res.statusText}). The file may be missing or the link expired.`,
    );
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 5) {
    throw new Error("Downloaded file is empty or too small to be a PDF.");
  }
  return buf;
}

/** Pass an `ArrayBuffer` (cloned before handing to the worker) or a public PDF URL string. */
export async function loadPdfDocument(
  dataOrUrl: ArrayBuffer | string,
): Promise<PDFDocumentProxy> {
  await configurePdfWorker();
  const pdfjsLib = await getPdfjs();

  const buffer =
    typeof dataOrUrl === "string"
      ? await fetchPdfAsArrayBuffer(dataOrUrl)
      : dataOrUrl.slice(0);

  const loadingTask = pdfjsLib.getDocument({
    data: buffer,
    cMapUrl: `${PDFJS_PUBLIC_BASE}/cmaps/`,
    standardFontDataUrl: `${PDFJS_PUBLIC_BASE}/standard_fonts/`,
    wasmUrl: `${PDFJS_PUBLIC_BASE}/wasm/`,
  });
  try {
    return await loadingTask.promise;
  } catch (err) {
    const message = formatPdfLoadError(err, {
      urlMode: typeof dataOrUrl === "string",
    });
    const wrapped = new Error(message);
    (wrapped as Error & { cause?: unknown }).cause = err;
    throw wrapped;
  }
}

export async function getPageCount(data: ArrayBuffer): Promise<number> {
  const pdf = await loadPdfDocument(data);
  try {
    return pdf.numPages;
  } finally {
    await pdf.destroy();
  }
}

/**
 * pdf.js v5: prefer `{ canvas, viewport }` — it obtains the 2D context from the canvas.
 * Always cancel the returned {@link RenderTask} when the canvas unmounts (React Strict Mode).
 */
export async function beginRenderPageToCanvas(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.5,
): Promise<{ viewport: PageViewport; renderTask: RenderTask }> {
  await configurePdfWorker();
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const renderTask = page.render({ canvas, viewport });
  return { viewport, renderTask };
}

export async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.5,
): Promise<void> {
  const { renderTask } = await beginRenderPageToCanvas(
    pdf,
    pageNumber,
    canvas,
    scale,
  );
  await renderTask.promise;
}
