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
 * Appends a US Letter page with title + body at the end of an existing PDF.
 */
export async function appendAddendumPageToPdf(
  pdfBytes: Uint8Array,
  title: string,
  body: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const titleUpper = title.trim().toUpperCase() || "ADDENDUM";
  const titleSize = 12;
  const bodySize = 11;
  const footerSize = 9;
  const contentWidth = PAGE_WIDTH - MARGIN * 2;

  const lines = wrapParagraphs(body, helvetica, contentWidth, bodySize);

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const titleW = helveticaBold.widthOfTextAtSize(titleUpper, titleSize);
  page.drawText(titleUpper, {
    x: (PAGE_WIDTH - titleW) / 2,
    y: y - titleSize,
    size: titleSize,
    font: helveticaBold,
    color: rgb(0, 0, 0),
  });
  y -= titleSize + 28;

  const drawFooter = (p: typeof page) => {
    const footer = "Addendum";
    const fw = helvetica.widthOfTextAtSize(footer, footerSize);
    p.drawText(footer, {
      x: (PAGE_WIDTH - fw) / 2,
      y: MARGIN - 18,
      size: footerSize,
      font: helvetica,
      color: rgb(0.35, 0.35, 0.35),
    });
  };

  for (const line of lines) {
    if (y < MARGIN + 56) {
      drawFooter(page);
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
    }
    page.drawText(line, {
      x: MARGIN,
      y: y - bodySize,
      size: bodySize,
      font: helvetica,
      color: rgb(0, 0, 0),
    });
    y -= line === "" ? LINE_GAP / 2 : LINE_GAP;
  }

  drawFooter(page);

  return new Uint8Array(await doc.save());
}
