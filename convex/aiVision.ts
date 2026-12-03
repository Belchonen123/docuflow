"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";

const MAX_PAGES = 8;
/** PDF points are 1/72"; scale 150/72 ≈ 150 DPI. */
const RENDER_SCALE = 150 / 72;

export type PdfVisionOk = { ok: true; imagesBase64: string[] };
export type PdfVisionErr = { ok: false; error: string };

/**
 * Renders PDF pages to PNG buffers (base64) for multimodal AI analysis.
 */
export const renderPdfPagesToPngBase64 = internalAction({
  args: {
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args): Promise<PdfVisionOk | PdfVisionErr> => {
    try {
      const blob = await ctx.storage.get(args.storageId);
      if (!blob) {
        return { ok: false, error: "storage_blob_missing" };
      }

      const buf = await blob.arrayBuffer();
      const data = new Uint8Array(buf);

      const { createCanvas } = await import("canvas");

      const pdfjsLib = (await import(
        "pdfjs-dist/legacy/build/pdf.mjs"
      )) as any;
      pdfjsLib.GlobalWorkerOptions.workerSrc = "";

      const loadingTask = pdfjsLib.getDocument({
        data,
        useSystemFonts: true,
      });
      const pdf = await loadingTask.promise;

      const numPages = Math.min(MAX_PAGES, pdf.numPages);
      const imagesBase64: string[] = [];

      for (let p = 1; p <= numPages; p++) {
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({ scale: RENDER_SCALE });
        const w = Math.ceil(viewport.width);
        const h = Math.ceil(viewport.height);
        const canvas = createCanvas(w, h);
        const canvasContext = canvas.getContext("2d");

        await page.render({
          canvasContext: canvasContext as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;

        const pngBuffer = canvas.toBuffer("image/png");
        imagesBase64.push(Buffer.from(pngBuffer).toString("base64"));
      }

      return { ok: true, imagesBase64 };
    } catch (e) {
      const msg =
        e instanceof Error
          ? e.message
          : typeof e === "string"
            ? e
            : "unknown_error";
      console.error("[aiVision] renderPdfPagesToPngBase64:", msg, e);
      return { ok: false, error: msg };
    }
  },
});
