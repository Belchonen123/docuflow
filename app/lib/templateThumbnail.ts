import {
  beginRenderPageToCanvas,
  loadPdfDocument,
} from "@/app/lib/pdf";

const TARGET_W = 600;
const TARGET_H = 800;

/**
 * Renders the first PDF page to a 600×800 PNG blob (letterboxed).
 * Returns null if Canvas/PDF.js is unavailable or rendering fails.
 */
export async function renderFirstPageToPngBlob(
  pdfBytes: ArrayBuffer,
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;

  let pdf: Awaited<ReturnType<typeof loadPdfDocument>>;
  try {
    pdf = await loadPdfDocument(pdfBytes.slice(0));
  } catch {
    return null;
  }

  try {
    const page = await pdf.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const fitScale = Math.min(
      TARGET_W / baseVp.width,
      TARGET_H / baseVp.height,
    );

    const canvas = document.createElement("canvas");
    const { renderTask, viewport } = await beginRenderPageToCanvas(
      pdf,
      1,
      canvas,
      fitScale,
    );
    await renderTask.promise;

    const out = document.createElement("canvas");
    out.width = TARGET_W;
    out.height = TARGET_H;
    const octx = out.getContext("2d");
    if (!octx) {
      await pdf.destroy();
      return null;
    }
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, TARGET_W, TARGET_H);
    const dw = viewport.width;
    const dh = viewport.height;
    const x = (TARGET_W - dw) / 2;
    const y = (TARGET_H - dh) / 2;
    octx.drawImage(canvas, x, y);

    await pdf.destroy();

    return await new Promise<Blob | null>((resolve) => {
      out.toBlob((b) => resolve(b), "image/png", 0.92);
    });
  } catch {
    try {
      await pdf.destroy();
    } catch {
      // ignore
    }
    return null;
  }
}
