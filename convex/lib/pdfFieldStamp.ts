"use node";

/**
 * Stamps signed field values onto a PDF. Used by `generateSignedPDF`; kept free of Convex
 * calls so the same code can be run and read back in tests.
 *
 * Canonical formats for `signatureFields.value` (used by signing UI + PDF export):
 *
 * - **signature** and **initial**: store raster strokes as a **data URL** — preferably
 *   `data:image/png;base64,...` (see `SignatureInput` modes → PNG data URLs).
 *   JPEG data URLs (`data:image/jpeg;base64,...`) are accepted. Plain base64 without a `data:`
 *   prefix is tolerated when PNG/JPEG magic bytes can be detected — avoid Convex `_storage`
 *   IDs here; images belong inline as data URLs.
 * - **text** / **date**: UTF-8 string (`YYYY-MM-DD` for HTML date inputs).
 * - **checkbox**: `"true"` or `"false"`.
 */

import {
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from "pdf-lib";
import type { PDFDocument, PDFFont, PDFImage, PDFPage } from "pdf-lib";
import type { Doc } from "../_generated/dataModel";
import { evaluateCondition } from "./conditions";
import { evaluateFormula, formatFormulaNumber } from "./formulaEvaluator";
import {
  fieldRectUpright,
  pagePlacement,
  type PageGeometry,
  type PagePlacement,
} from "./pdfFieldPlacement";

type FieldDoc = Doc<"signatureFields">;

/** Rotation and boxes of a pdf-lib page, as the placement arithmetic wants them. */
export function pageGeometry(page: PDFPage): PageGeometry {
  return {
    rotation: page.getRotation().angle,
    mediaBox: page.getMediaBox(),
    // pdf-lib falls back to the MediaBox when the page has no CropBox.
    cropBox: page.getCropBox(),
  };
}

export function placementForPage(page: PDFPage): PagePlacement {
  return pagePlacement(pageGeometry(page));
}

/** Strip `data:*;base64,` / `data:*,` prefix and whitespace; decode base64 → bytes. */
function decodePossibleDataUrl(value: string): Uint8Array | null {
  let payload = value.trim();
  const comma = payload.indexOf(",");
  if (payload.startsWith("data:") && comma !== -1) {
    payload = payload.slice(comma + 1);
  }
  payload = payload.replace(/\s/g, "");
  if (!payload.length) return null;
  try {
    const buf = Buffer.from(payload, "base64");
    if (!buf.length) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function embedRasterBytes(
  pdfDoc: PDFDocument,
  bytes: Uint8Array,
): Promise<PDFImage | null> {
  try {
    return await pdfDoc.embedPng(bytes);
  } catch {
    try {
      return await pdfDoc.embedJpg(bytes);
    } catch {
      return null;
    }
  }
}

async function embedImageFromFieldValue(
  pdfDoc: PDFDocument,
  raw: string | undefined,
): Promise<PDFImage | null> {
  if (!raw?.trim()) return null;
  const bytes = decodePossibleDataUrl(raw);
  if (!bytes?.length) return null;
  return embedRasterBytes(pdfDoc, bytes);
}

function initialsFromRecipientName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    const w = parts[0];
    return w.slice(0, Math.min(2, w.length)).toUpperCase();
  }
  const first = parts[0][0] ?? "";
  const last = parts[parts.length - 1][0] ?? "";
  return (first + last).toUpperCase();
}

function checkboxIsChecked(value: string | undefined): boolean {
  const s = (value ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "on";
}

function fontSizeForBoxHeight(boxHeightPt: number): number {
  return Math.min(12, Math.max(8, Math.floor(boxHeightPt * 0.62)));
}

function baselineForVerticallyCenteredText(
  boxBottom: number,
  boxHeight: number,
  font: PDFFont,
  fontSize: number,
): number {
  const textHeight = font.heightAtSize(fontSize);
  return boxBottom + (boxHeight - textHeight) / 2;
}

function drawCheckbox(
  page: PDFPage,
  x: number,
  y: number,
  w: number,
  h: number,
  checked: boolean,
  font: PDFFont,
) {
  const pad = Math.min(w, h) * 0.12;
  const inner = Math.min(w - pad * 2, h - pad * 2);
  const ix = x + (w - inner) / 2;
  const iy = y + (h - inner) / 2;
  if (!checked) return;

  if (inner >= 10) {
    page.drawRectangle({
      x: ix,
      y: iy,
      width: inner,
      height: inner,
      color: rgb(0.15, 0.15, 0.15),
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.5,
    });
  } else {
    const tickSize = Math.min(Math.max(inner * 1.4, 8), 14);
    page.drawText("X", {
      x: x + pad,
      y: y + (h - tickSize) / 2,
      size: tickSize,
      font,
      color: rgb(0, 0, 0),
    });
  }
}

function dropdownPdfLabel(field: FieldDoc, raw: string): string {
  const opts = field.options ?? [];
  const hit = opts.find((o) => o.value === raw.trim());
  return hit?.label ?? raw;
}

function formulaPdfText(
  field: FieldDoc,
  fields: FieldDoc[],
  valueMap: Record<string, string | undefined>,
): string {
  const expr = field.formula ?? "";
  if (!expr.trim()) return "";
  const lookup = (id: string) =>
    valueMap[id] ?? fields.find((f) => (f._id as string) === id)?.value;
  const r = evaluateFormula(expr, lookup);
  return r.ok ? formatFormulaNumber(r.value) : "# Error";
}

function drawRadioFieldPdf(
  page: PDFPage,
  field: FieldDoc,
  x: number,
  y: number,
  w: number,
  h: number,
  font: PDFFont,
) {
  const opts = field.options ?? [];
  const sel = (field.value ?? "").trim();
  const n = Math.max(opts.length, 1);
  const line = Math.min(h / n, 14);
  let yyTop = y + h;
  for (const opt of opts) {
    const rowBottom = yyTop - line;
    const rDot = Math.min(line * 0.28, 5);
    const cx = x + rDot + 3;
    const cy = rowBottom + line * 0.5;
    const checked = sel === opt.value.trim();
    page.drawEllipse({
      x: cx - rDot,
      y: cy - rDot,
      xScale: rDot * 2,
      yScale: rDot * 2,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.75,
      color: checked ? rgb(0.15, 0.15, 0.15) : undefined,
    });
    const fs = 9;
    const baseline = baselineForVerticallyCenteredText(rowBottom, line, font, fs);
    page.drawText(opt.label, {
      x: x + line + rDot * 2,
      y: baseline,
      size: fs,
      font,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - line - rDot * 3, 8),
    });
    yyTop -= line;
  }
}

/** Field id → value, for conditions and formulas. */
export function fieldValueMap(
  fields: FieldDoc[],
): Record<string, string | undefined> {
  const valueMap: Record<string, string | undefined> = {};
  for (const f of fields) {
    if (f.value !== undefined) {
      valueMap[f._id as string] = f.value;
    }
  }
  return valueMap;
}

type DrawContext = {
  pdfDoc: PDFDocument;
  fields: FieldDoc[];
  valueMap: Record<string, string | undefined>;
  helvetica: PDFFont;
  recipientName: (recipientId: string) => string | undefined;
};

/**
 * Draws one field's value. `x`, `y`, `w`, `h` are the field's box in upright space
 * (see `pdfFieldPlacement.ts`): bottom-left corner, y up, as the reader sees the page.
 */
async function drawFieldValue(
  page: PDFPage,
  field: FieldDoc,
  box: { x: number; y: number; width: number; height: number },
  ctx: DrawContext,
): Promise<void> {
  const { pdfDoc, fields, valueMap, helvetica } = ctx;
  const { x, y, width: w, height: h } = box;

  if (field.type === "signature" || field.type === "initial") {
    const img = await embedImageFromFieldValue(pdfDoc, field.value);
    if (img) {
      page.drawImage(img, { x, y, width: w, height: h });
    } else if (field.type === "initial") {
      const label = initialsFromRecipientName(
        ctx.recipientName(field.recipientId as string) ?? "",
      );
      const fontSize = Math.min(
        Math.max(Math.floor(h * 0.55), 7),
        Math.min(11, Math.floor(h * 0.85)),
      );
      const baseline = baselineForVerticallyCenteredText(y, h, helvetica, fontSize);
      page.drawText(label, {
        x: x + Math.min(4, w * 0.06),
        y: baseline,
        size: fontSize,
        font: helvetica,
        color: rgb(0, 0, 0),
        maxWidth: Math.max(w - 8, 4),
      });
    }
    return;
  }

  if (field.type === "checkbox") {
    drawCheckbox(page, x, y, w, h, checkboxIsChecked(field.value), helvetica);
    return;
  }

  if (field.type === "radio") {
    drawRadioFieldPdf(page, field, x, y, w, h, helvetica);
    return;
  }

  if (field.type === "dropdown") {
    const rawDv = field.value?.trim() ?? "";
    const disp = dropdownPdfLabel(field, rawDv);
    if (!disp) return;
    const fontSizeDd = fontSizeForBoxHeight(h);
    const baselineDd = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fontSizeDd,
    );
    page.drawText(disp, {
      x: x + 3,
      y: baselineDd,
      size: fontSizeDd,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - 6, 4),
    });
    return;
  }

  if (field.type === "attachment") {
    let fname = field.attachmentFilename ?? "";
    if (!fname && field.value) {
      try {
        const j = JSON.parse(field.value) as { filename?: string };
        fname = j.filename ?? "";
      } catch {
        /* noop */
      }
    }
    fname = fname || "attachment";
    const fsAtt = Math.min(11, fontSizeForBoxHeight(h));
    const baselineAtt = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fsAtt,
    );
    page.drawText(`Attachment: ${fname}`, {
      x: x + 4,
      y: baselineAtt,
      size: fsAtt,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - 8, 4),
    });
    return;
  }

  if (field.type === "formula") {
    const txtFx = formulaPdfText(field, fields, valueMap);
    if (!txtFx) return;
    const fontSizeFx = fontSizeForBoxHeight(h);
    const baselineFx = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fontSizeFx,
    );
    page.drawText(txtFx, {
      x: x + 3,
      y: baselineFx,
      size: fontSizeFx,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - 6, 4),
    });
    return;
  }

  if (field.type === "payment") {
    const pay = field.payment;
    const amt =
      pay !== undefined ? (pay.amountCents / 100).toFixed(2) : "0.00";
    const cur = pay?.currency ?? "USD";
    const linePay = `[Payment: ${cur} ${amt} — pending]`;
    const fsPay = Math.min(11, fontSizeForBoxHeight(h));
    const baselinePay = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fsPay,
    );
    page.drawText(linePay, {
      x: x + 3,
      y: baselinePay,
      size: fsPay,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - 6, 4),
    });
    return;
  }

  const raw = field.value?.trim();
  if (!raw) return;

  if (field.type === "date") {
    const fontSize = 11;
    const tw = helvetica.widthOfTextAtSize(raw, fontSize);
    const pad = 3;
    let tx = x + w - tw - pad;
    const minX = x + pad;
    if (tx < minX) {
      tx = minX;
    }
    const baseline = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fontSize,
    );
    page.drawText(raw, {
      x: tx,
      y: baseline,
      size: fontSize,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - pad * 2, 4),
    });
    return;
  }

  if (field.type === "text") {
    const fontSize = fontSizeForBoxHeight(h);
    const baseline = baselineForVerticallyCenteredText(
      y,
      h,
      helvetica,
      fontSize,
    );
    page.drawText(raw, {
      x: x + 3,
      y: baseline,
      size: fontSize,
      font: helvetica,
      color: rgb(0, 0, 0),
      maxWidth: Math.max(w - 6, 4),
    });
  }
}

/**
 * Stamps every visible field's value onto its page, where the field editor showed the field
 * and upright for the reader, whatever the page's `/Rotate` and CropBox.
 */
export async function stampFieldsOnPdf(
  pdfDoc: PDFDocument,
  fields: FieldDoc[],
  options: {
    /** Recipient id → name, for initials drawn as letters when no image was captured. */
    recipientName?: (recipientId: string) => string | undefined;
    valueMap?: Record<string, string | undefined>;
  } = {},
): Promise<void> {
  const pages = pdfDoc.getPages();
  const valueMap = options.valueMap ?? fieldValueMap(fields);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const ctx: DrawContext = {
    pdfDoc,
    fields,
    valueMap,
    helvetica,
    recipientName: options.recipientName ?? (() => undefined),
  };

  for (const field of fields) {
    if (!evaluateCondition(field.condition, fields, valueMap)) continue;

    const pageIndex = field.page - 1;
    const page = pages[pageIndex];
    if (!page) continue;

    const placement = placementForPage(page);
    const box = fieldRectUpright(field, placement.width, placement.height);

    if (placement.isIdentity) {
      // Upright page starting at (0, 0): upright space is the page's own space.
      await drawFieldValue(page, field, box, ctx);
      continue;
    }

    // Turned or offset page: draw in upright space and let the matrix put it on the sheet.
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...placement.matrix),
    );
    try {
      await drawFieldValue(page, field, box, ctx);
    } finally {
      page.pushOperators(popGraphicsState());
    }
  }
}
