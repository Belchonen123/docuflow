"use node";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont } from "pdf-lib";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 72;
const LINE_GAP = 13;

function wrapLine(text: string, font: PDFFont, maxWidth: number, size: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current.length ? `${current} ${w}` : w;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function wrapParagraphs(
  body: string,
  font: PDFFont,
  maxWidth: number,
  size: number,
): string[] {
  const paras = body.replace(/\r\n/g, "\n").split(/\n\n+/);
  const out: string[] = [];
  for (const p of paras) {
    const trimmed = p.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    const lines = wrapLine(trimmed, font, maxWidth, size);
    out.push(...lines);
    out.push("");
  }
  while (out.length && out[out.length - 1] === "") {
    out.pop();
  }
  return out.length ? out : [""];
}

/**
 * Appends one or more pages with REDLINE SUMMARY + REVISED VERSION sections.
 */
export async function appendRedlinePackageToPdf(
  pdfBytes: Uint8Array,
  summarySection: string,
  revisedSection: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const sectionTitleSize = 11;
  const bodySize = 10;
  const footerSize = 9;
  const contentWidth = PAGE_WIDTH - MARGIN * 2;

  const summaryLines = wrapParagraphs(summarySection.trim(), helvetica, contentWidth, bodySize);
  const revisedLines = wrapParagraphs(revisedSection.trim(), helvetica, contentWidth, bodySize);

  const blocks: Array<{ kind: "title"; text: string } | { kind: "line"; text: string }> = [];
  blocks.push({ kind: "title", text: "REDLINE SUMMARY" });
  for (const line of summaryLines) blocks.push({ kind: "line", text: line });
  blocks.push({ kind: "title", text: "REVISED VERSION" });
  for (const line of revisedLines) blocks.push({ kind: "line", text: line });

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const drawFooter = (p: typeof page) => {
    const footer = "Redline package";
    const fw = helvetica.widthOfTextAtSize(footer, footerSize);
    p.drawText(footer, {
      x: (PAGE_WIDTH - fw) / 2,
      y: MARGIN - 18,
      size: footerSize,
      font: helvetica,
      color: rgb(0.35, 0.35, 0.35),
    });
  };

  for (const block of blocks) {
    const size = block.kind === "title" ? sectionTitleSize : bodySize;
    const font = block.kind === "title" ? helveticaBold : helvetica;
    const lineH = block.kind === "title" ? LINE_GAP + 4 : block.text === "" ? LINE_GAP / 2 : LINE_GAP;

    if (y < MARGIN + (block.kind === "title" ? 48 : 28)) {
      drawFooter(page);
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
    }

    if (block.kind === "title") {
      const tw = font.widthOfTextAtSize(block.text, size);
      page.drawText(block.text, {
        x: (PAGE_WIDTH - tw) / 2,
        y: y - size,
        size,
        font,
        color: rgb(0.15, 0.05, 0.2),
      });
      y -= size + 14;
    } else {
      page.drawText(block.text, {
        x: MARGIN,
        y: y - bodySize,
        size: bodySize,
        font: helvetica,
        color: rgb(0, 0, 0),
      });
      y -= lineH;
    }
  }

  drawFooter(page);

  return new Uint8Array(await doc.save());
}
