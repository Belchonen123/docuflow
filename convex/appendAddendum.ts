"use node";

import { createHash } from "crypto";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";
import { appendAddendumPageToPdf } from "./lib/pdfAddendum";
import { extractTextFromPdfBytes } from "./lib/pdfExtractText";

export const appendAddendumPage = action({
  args: {
    documentId: v.id("documents"),
    title: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const createdByEmail = (await requireUserEmail(ctx)).trim();
    const meta = await ctx.runQuery(internal.documents.getDocumentForAppendAddendum, {
      documentId: args.documentId,
      createdByEmail,
    });
    if (!meta) {
      throw new Error("Unauthorized or document is not editable");
    }

    const blob = await ctx.storage.get(meta.storageId);
    if (!blob) {
      throw new Error("PDF not found in storage");
    }

    const buf = await blob.arrayBuffer();
    const merged = await appendAddendumPageToPdf(
      new Uint8Array(buf),
      args.title.trim() || "Addendum",
      args.body.trim(),
    );

    const extracted = await extractTextFromPdfBytes(merged);
    const hashHex = createHash("sha256").update(merged).digest("hex");

    const pdfBlob = new Blob([Buffer.from(merged)], { type: "application/pdf" });
    const newStorageId = await ctx.storage.store(pdfBlob);

    await ctx.runMutation(internal.documents.finalizeAddendumPdf, {
      documentId: args.documentId,
      newStorageId,
      pageCount: meta.pageCount + 1,
      extractedFullText: extracted.text,
      extractedPageTexts: extracted.pageTexts,
      documentHash: hashHex,
    });

    await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
      documentId: args.documentId,
      fullText: extracted.text,
      pageTexts: extracted.pageTexts,
      skipAutoPlacement: true,
    });
  },
});
