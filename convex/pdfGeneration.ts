"use node";

/** Builds the signed PDF once every signer has finished. Field stamping lives in `lib/pdfFieldStamp.ts`. */

import { createHash } from "crypto";
import type { GenericActionCtx } from "convex/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { DataModel, Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { evaluateCondition } from "./lib/conditions";
import {
  embedRasterBytes,
  fieldValueMap,
  stampFieldsOnPdf,
} from "./lib/pdfFieldStamp";

type LoadedPdfDoc = Awaited<ReturnType<typeof PDFDocument.load>>;

type FieldDoc = Doc<"signatureFields">;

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

    const valueMap = fieldValueMap(fields);

    await stampFieldsOnPdf(pdfDoc, fields, {
      valueMap,
      recipientName: (id) => recipientById.get(id)?.name,
    });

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
