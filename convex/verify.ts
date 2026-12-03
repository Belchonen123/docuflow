import { v } from "convex/values";
import { query } from "./_generated/server";

/**
 * Looks up a document by SHA-256 of the issued signed PDF (`signedDocumentHash`).
 */
export const verifyDocument = query({
  args: { documentHash: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("documents")
      .withIndex("by_hash", (q) =>
        q.eq("signedDocumentHash", args.documentHash),
      )
      .first();

    if (!doc) {
      return { found: false as const };
    }

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", doc._id))
      .collect();

    recipients.sort((a, b) => a.order - b.order);

    const auditEvents = await ctx.db
      .query("auditLog")
      .withIndex("by_document", (q) => q.eq("documentId", doc._id))
      .collect();
    const completedAt =
      auditEvents.find((e) => e.event === "document.completed")?.timestamp ??
      null;

    return {
      found: true as const,
      documentId: doc._id,
      title: doc.title,
      status: doc.status,
      signedDocumentHash: doc.signedDocumentHash ?? "",
      createdAt: doc._creationTime,
      completedAt,
      certificateGeneratedAt: doc.certificateGeneratedAt ?? null,
      signers: recipients.map((r) => ({
        name: r.name,
        email: r.email,
        signedAt: r.signedAt,
        status: r.status,
      })),
    };
  },
});

/** Public kiosk lookup by Convex document id (completed envelopes only). */
export const verifyLookupByDocumentId = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (
      !doc ||
      doc.status !== "completed" ||
      !doc.signedDocumentHash?.trim()
    ) {
      return { found: false as const };
    }

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", doc._id))
      .collect();

    recipients.sort((a, b) => a.order - b.order);

    const auditEvents = await ctx.db
      .query("auditLog")
      .withIndex("by_document", (q) => q.eq("documentId", doc._id))
      .collect();
    const completedAt =
      auditEvents.find((e) => e.event === "document.completed")?.timestamp ??
      null;

    return {
      found: true as const,
      documentId: doc._id,
      title: doc.title,
      status: doc.status,
      signedDocumentHash: doc.signedDocumentHash,
      createdAt: doc._creationTime,
      completedAt,
      certificateGeneratedAt: doc.certificateGeneratedAt ?? null,
      signers: recipients.map((r) => ({
        name: r.name,
        email: r.email,
        signedAt: r.signedAt,
        status: r.status,
      })),
    };
  },
});
