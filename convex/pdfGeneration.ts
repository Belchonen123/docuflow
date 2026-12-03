"use node";

/**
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

import { createHash } from "crypto";
import type { GenericActionCtx } from "convex/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { PDFImage } from "pdf-lib";
import type { PDFFont } from "pdf-lib";
import type { PDFPage } from "pdf-lib";
import type { DataModel, Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { evaluateCondition } from "./lib/conditions";
import {
  evaluateFormula,
  formatFormulaNumber,
} from "./lib/formulaEvaluator";

type LoadedPdfDoc = Awaited<ReturnType<typeof PDFDocument.load>>;

type FieldDoc = Doc<"signatureFields">;

/** Points rectangle of field in PDF user space (origin bottom-left). */
function fieldRectPdf(
  field: FieldDoc,
  pageWidth: number,
  pageHeight: number,
): { x: number; y: number; width: number; height: number } {
  const width = (field.width / 100) * pageWidth;
  const height = (field.height / 100) * pageHeight;
  const x = (field.x / 100) * pageWidth;
  /** Top-left percent → PDF bottom-left y for the same box (pdf-lib origin bottom-left). */
  const y = pageHeight - (field.y / 100) * pageHeight - height;
  return { x, y, width, height };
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

async function embedRasterBytes(
  pdfDoc: LoadedPdfDoc,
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
  pdfDoc: LoadedPdfDoc,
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

async function appendAttachmentPagesFromStorage(
  ctx: GenericActionCtx<DataModel>,
  pdfDoc: LoadedPdfDoc,
  storageId: string,
  filename: string,
) {
  const blob = await ctx.storage.get(storageId as `${string}`);
  if (!blob) return;
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (
    buf.length >= 4 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46
  ) {
    try {
      const src = await PDFDocument.load(buf);
      const copied = await pdfDoc.copyPages(src, src.getPageIndices());
      for (const p of copied) {
        pdfDoc.addPage(p);
      }
      return;
    } catch {
      /* fall through */
    }
  }
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const img = await embedRasterBytes(pdfDoc, buf);
  if (img) {
    const page = pdfDoc.addPage([612, 792]);
    const scaled = img.scale(Math.min(520 / img.width, 680 / img.height));
    const iw = scaled.width;
    const ih = scaled.height;
    const px = (612 - iw) / 2;
    const py = (792 - ih) / 2;
    page.drawImage(img, { x: px, y: py, width: iw, height: ih });
    page.drawText(filename.slice(0, 120), {
      x: 40,
      y: 36,
      size: 9,
      font: helvetica,
      color: rgb(0.3, 0.3, 0.3),
    });
    return;
  }
  const page = pdfDoc.addPage([612, 792]);
  page.drawText(`Attachment (not embedded): ${filename.slice(0, 200)}`, {
    x: 50,
    y: 720,
    size: 11,
    font: helvetica,
  });
}

async function verifySignedPdfRoundtrip(
  ctx: GenericActionCtx<DataModel>,
  signedBytes: Uint8Array,
  expectedPageCount: number,
): Promise<void> {
  let tempId: string | null = null;
  try {
    tempId = await ctx.storage.store(
      new Blob([Buffer.from(signedBytes)], { type: "application/pdf" }),
    );
    const blob = await ctx.storage.get(tempId);
    if (!blob) {
      throw new Error("verify_signed_pdf: temp fetch returned null");
    }
    const buf = new Uint8Array(await blob.arrayBuffer());
    const verified = await PDFDocument.load(buf);
    const n = verified.getPageCount();
    if (n !== expectedPageCount) {
      throw new Error(
        `verify_signed_pdf: page count mismatch after round-trip (expected ${expectedPageCount}, got ${n})`,
      );
    }
  } finally {
    if (tempId) {
      await ctx.storage.delete(tempId);
    }
  }
}

export const generateSignedPDF = internalAction({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc) throw new Error("Document not found");

    const blob = await ctx.storage.get(doc.storageId);
    if (!blob) throw new Error("Original PDF missing");
    const originalBytes = await blob.arrayBuffer();

    const pdfDoc = await PDFDocument.load(originalBytes);
    const pages = pdfDoc.getPages();

    const fields: FieldDoc[] = await ctx.runQuery(
      internal.documents.getFieldsInternal,
      { documentId: args.documentId },
    );

    const recipients: Doc<"recipients">[] = await ctx.runQuery(
      internal.documents.getRecipientsInternal,
      { documentId: args.documentId },
    );
    const recipientById = new Map(
      recipients.map((r: Doc<"recipients">) => [r._id as string, r]),
    );

    const valueMap: Record<string, string | undefined> = {};
    for (const f of fields) {
      if (f.value !== undefined) {
        valueMap[f._id as string] = f.value;
      }
    }

    const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

    for (const field of fields) {
      if (!evaluateCondition(field.condition, fields, valueMap)) continue;

      const pageIndex = field.page - 1;
      const page = pages[pageIndex];
      if (!page) continue;

      const { width: pw, height: ph } = page.getSize();
      const { x, y, width: w, height: h } = fieldRectPdf(field, pw, ph);

      if (field.type === "signature" || field.type === "initial") {
        const img = await embedImageFromFieldValue(pdfDoc, field.value);
        if (img) {
          page.drawImage(img, { x, y, width: w, height: h });
        } else if (field.type === "initial") {
          const recipient = recipientById.get(field.recipientId as string);
          const label = initialsFromRecipientName(recipient?.name ?? "");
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
        continue;
      }

      if (field.type === "checkbox") {
        drawCheckbox(page, x, y, w, h, checkboxIsChecked(field.value), helvetica);
        continue;
      }

      if (field.type === "radio") {
        drawRadioFieldPdf(page, field, x, y, w, h, helvetica);
        continue;
      }

      if (field.type === "dropdown") {
        const rawDv = field.value?.trim() ?? "";
        const disp = dropdownPdfLabel(field, rawDv);
        if (!disp) continue;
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
        continue;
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
        continue;
      }

      if (field.type === "formula") {
        const txtFx = formulaPdfText(field, fields, valueMap);
        if (!txtFx) continue;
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
        continue;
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
        continue;
      }

      const raw = field.value?.trim();
      if (!raw) continue;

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
        continue;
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

    const attachmentsToAppend = fields.filter(
      (f: FieldDoc) =>
        f.type === "attachment" &&
        evaluateCondition(f.condition, fields, valueMap) &&
        f.attachmentStorageId,
    );
    for (const af of attachmentsToAppend) {
      await appendAttachmentPagesFromStorage(
        ctx,
        pdfDoc,
        af.attachmentStorageId as string,
        af.attachmentFilename ?? "attachment",
      );
    }

    const expectedPageCount = pdfDoc.getPageCount();
    const signedBytes = await pdfDoc.save();

    await verifySignedPdfRoundtrip(ctx, signedBytes, expectedPageCount);

    const signedDocumentHash = createHash("sha256")
      .update(Buffer.from(signedBytes))
      .digest("hex");

    const storageId = await ctx.storage.store(
      new Blob([Buffer.from(signedBytes)], { type: "application/pdf" }),
    );

    await ctx.runMutation(internal.documents.markDocumentCompleted, {
      id: args.documentId,
      signedStorageId: storageId,
      signedDocumentHash,
      signedPdfByteLength: signedBytes.length,
    });

    await ctx.scheduler.runAfter(0, internal.certificate.generateCertificate, {
      documentId: args.documentId,
    });

    return storageId;
  },
});

export { appendAddendumPageToPdf } from "./lib/pdfAddendum";
