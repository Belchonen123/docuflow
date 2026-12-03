import { loadPdfDocument } from "@/app/lib/pdf";

/**
 * Extract plain text from a PDF using pdfjs-dist (same stack as preview/render).
 */
export async function extractTextFromPdfBuffer(data: ArrayBuffer): Promise<{
  text: string;
  pageTexts: string[];
}> {
  const pdf = await loadPdfDocument(data);
  try {
    const pageTexts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const parts = content.items.map((item) => {
        if (item && typeof item === "object" && "str" in item) {
          const s = (item as { str?: string }).str;
          return typeof s === "string" ? s : "";
        }
        return "";
      });
      pageTexts.push(parts.join(" ").replace(/\s+/g, " ").trim());
    }
    const text = pageTexts.join("\n\n--- Page break ---\n\n");
    return { text, pageTexts };
  } finally {
    await pdf.destroy();
  }
}

export async function extractSinglePageTextFromPdfBuffer(
  data: ArrayBuffer,
  pageNumber1Based: number,
): Promise<string> {
  const pdf = await loadPdfDocument(data);
  try {
    const n = Math.min(
      Math.max(1, Math.floor(pageNumber1Based)),
      pdf.numPages,
    );
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const parts = content.items.map((item) => {
      if (item && typeof item === "object" && "str" in item) {
        const s = (item as { str?: string }).str;
        return typeof s === "string" ? s : "";
      }
      return "";
    });
    return parts.join(" ").replace(/\s+/g, " ").trim();
  } finally {
    await pdf.destroy();
  }
}

export async function extractSinglePageTextFromPdfUrl(
  url: string,
  pageNumber1Based: number,
): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error("Could not fetch PDF");
  }
  const buf = await res.arrayBuffer();
  return extractSinglePageTextFromPdfBuffer(buf, pageNumber1Based);
}

export async function extractTextFromPDF(file: File): Promise<{
  text: string;
  pageTexts: string[];
}> {
  const buf = await file.arrayBuffer();
  return extractTextFromPdfBuffer(buf);
}

/**
 * Client-side cache key aligned with `convex/aiInfer` throttling — buckets placement by page and coords.
 */
export function inferencePlacementBucketKey(
  page: number,
  xPct: number,
  yPct: number,
): string {
  return `${page}:${Math.round(xPct / 5)}:${Math.round(yPct / 5)}`;
}
