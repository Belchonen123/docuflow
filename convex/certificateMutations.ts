/**
 * Certificate DB patches — kept out of `"use node"` (certificate.ts) because
 * only actions may live in Node.js modules.
 */

import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

export const patchCertificateGenerationResult = internalMutation({
  args: {
    documentId: v.id("documents"),
    certificateStorageId: v.optional(v.id("_storage")),
    certificateGeneratedAt: v.number(),
    certificateVersion: v.number(),
    certificatePdfByteLength: v.optional(v.number()),
    combinedStorageId: v.optional(v.id("_storage")),
    combinedPdfByteLength: v.optional(v.number()),
    clearCombinedWhenSkipped: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const patch: Record<string, unknown> = {
      certificateGeneratedAt: args.certificateGeneratedAt,
      certificateVersion: args.certificateVersion,
    };
    if (args.certificateStorageId !== undefined) {
      patch.certificateStorageId = args.certificateStorageId;
    }
    if (args.certificatePdfByteLength !== undefined) {
      patch.certificatePdfByteLength = args.certificatePdfByteLength;
    }
    if (args.clearCombinedWhenSkipped) {
      patch.combinedStorageId = undefined;
      patch.combinedPdfByteLength = undefined;
    }
    if (args.combinedStorageId !== undefined) {
      patch.combinedStorageId = args.combinedStorageId;
    }
    if (args.combinedPdfByteLength !== undefined) {
      patch.combinedPdfByteLength = args.combinedPdfByteLength;
    }
    await ctx.db.patch(args.documentId, patch);
  },
});
