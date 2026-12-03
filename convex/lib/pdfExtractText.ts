"use node";

/**
 * Extract plain text per page from PDF bytes (server-side, mirrors app/lib/pdfText.ts).
 */
export async function extractTextFromPdfBytes(data: Uint8Array): Promise<{
  text: string;
  pageTexts: string[];
}> {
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
    await pdf.destroy().catch(() => undefined);
  }
}
