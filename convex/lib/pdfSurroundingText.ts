"use node";

/** Percent-of-viewport radius around field center for context (±15% → ~30% span). */
const REGION_RADIUS_PCT = 15;

export type FieldPctBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Best-effort surrounding text near a field using pdf.js word geometry.
 * Returns empty string when parsing yields nothing (caller should fall back to plain page text).
 */
export async function extractSurroundingTextFromPdfBytes(
  data: Uint8Array,
  pageNumber1Based: number,
  fieldPct: FieldPctBox,
): Promise<string> {
  const pdfjsLib = (await import(
    "pdfjs-dist/legacy/build/pdf.mjs"
  )) as typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "";

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;

  try {
    const n = Math.min(
      Math.max(1, Math.floor(pageNumber1Based)),
      pdf.numPages,
    );
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent({ includeMarkedContent: false });

    const cx = fieldPct.x + fieldPct.width / 2;
    const cy = fieldPct.y + fieldPct.height / 2;
    const boxLeft = Math.max(0, cx - REGION_RADIUS_PCT);
    const boxRight = Math.min(100, cx + REGION_RADIUS_PCT);
    const boxTop = Math.max(0, cy - REGION_RADIUS_PCT);
    const boxBottom = Math.min(100, cy + REGION_RADIUS_PCT);

    const vw = Math.max(1, viewport.width);
    const vh = Math.max(1, viewport.height);

    const Util = pdfjsLib.Util;
    const parts: string[] = [];

    for (const item of content.items) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const str = typeof rec.str === "string" ? rec.str : "";
      if (!str.trim()) continue;

      const tr = rec.transform;
      if (!Array.isArray(tr) || tr.length < 6) continue;

      const m = Util.transform(viewport.transform, tr as number[]);
      const vx = m[4];
      const vy = m[5];

      const fontHeight = Math.hypot(Number(tr[2]), Number(tr[3]));
      const fontWidth = Math.hypot(Number(tr[0]), Number(tr[1]));
      const rawW =
        typeof rec.width === "number" && Number.isFinite(rec.width)
          ? rec.width
          : Math.max(1, str.length * 0.45);
      const wordW = rawW * fontWidth;

      const leftPct = (vx / vw) * 100;
      const topPct = (vy / vh) * 100;
      const widthPct = (wordW / vw) * 100;
      const heightPct = (fontHeight / vh) * 100;

      const wrRight = leftPct + widthPct;
      const wrBottom = topPct + heightPct;

      const intersects =
        wrRight >= boxLeft &&
        leftPct <= boxRight &&
        wrBottom >= boxTop &&
        topPct <= boxBottom;

      if (intersects) {
        parts.push(str);
      }
    }

    return parts.join(" ").replace(/\s+/g, " ").trim();
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}
