import type { ComparisonItem } from "@/app/lib/comparisonTypes";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

function wrapLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur.length === 0 ? w : `${cur} ${w}`;
    if (next.length <= maxCharsPerLine) {
      cur = next;
    } else {
      if (cur.length > 0) lines.push(cur);
      cur = w.length > maxCharsPerLine ? w.slice(0, maxCharsPerLine) : w;
      while (cur.length >= maxCharsPerLine) {
        lines.push(cur.slice(0, maxCharsPerLine));
        cur = cur.slice(maxCharsPerLine);
      }
    }
  }
  if (cur.length > 0) lines.push(cur);
  return lines.length > 0 ? lines : [""];
}

export async function buildComparisonReportPdf(params: {
  titleA: string;
  titleB: string;
  items: ComparisonItem[];
  stats: {
    added: number;
    removed: number;
    modified: number;
    cosmetic: number;
    high: number;
    medium: number;
    low: number;
  };
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const margin = 48;
  const width = page.getWidth() - margin * 2;
  let y = page.getHeight() - margin;
  const lineH = 12;
  const size = 9;

  const drawLine = (t: string, bold = false, gap = lineH) => {
    const f = bold ? fontBold : font;
    const lines = wrapLines(t, Math.max(40, Math.floor(width / (size * 0.45))));
    for (const ln of lines) {
      if (y < margin + 40) {
        page = doc.addPage([612, 792]);
        y = page.getHeight() - margin;
      }
      page.drawText(ln, {
        x: margin,
        y,
        size,
        font: f,
        color: rgb(0.1, 0.1, 0.1),
        maxWidth: width,
      });
      y -= gap;
    }
  };

  drawLine("Semantic comparison report", true, 16);
  drawLine(`${params.titleA}  vs  ${params.titleB}`, false, 14);
  drawLine(
    `Summary: ${params.stats.added} added · ${params.stats.removed} removed · ${params.stats.modified} modified · ${params.stats.cosmetic} cosmetic`,
    false,
    14,
  );
  drawLine(
    `Severity: ${params.stats.high} high · ${params.stats.medium} medium · ${params.stats.low} low`,
    false,
    18,
  );

  let idx = 1;
  for (const item of params.items) {
    drawLine(`${idx}. ${item.clauseTitle}`, true, 14);
    drawLine(
      `Type: ${item.changeType} · Severity: ${item.severity}`,
      false,
      lineH,
    );
    drawLine(`Description: ${item.changeDescription}`, false, lineH);
    drawLine(`Recommendation: ${item.recommendation}`, false, lineH);

    const left =
      item.summaryA ?? (item.changeType === "added" ? "(not in A)" : "—");
    const right =
      item.summaryB ?? (item.changeType === "removed" ? "(not in B)" : "—");

    drawLine(`Version A: ${left}`, false, lineH);
    drawLine(`Version B: ${right}`, false, 16);
    idx++;
  }

  return doc.save();
}
