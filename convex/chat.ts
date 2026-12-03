import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";

export const listAiChatMessages = query({
  args: {
    documentId: v.id("documents"),
    viewerEmail: v.string(),
    /** When omitted, load creator-only thread. When set, that signer’s private thread. */
    signingRecipientId: v.optional(v.id("recipients")),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return [];

    if (args.signingRecipientId === undefined) {
      if (
        doc.createdBy.trim().toLowerCase() !==
        args.viewerEmail.trim().toLowerCase()
      ) {
        return [];
      }
      const rows = await ctx.db
        .query("aiChatMessages")
        .withIndex("by_document_and_time", (q) =>
          q.eq("documentId", args.documentId),
        )
        .filter((q) => q.eq(q.field("authorRecipientId"), undefined))
        .collect();
      rows.sort((a, b) => a.createdAt - b.createdAt);
      return rows;
    }

    const recipient = await ctx.db.get(args.signingRecipientId);
    if (
      !recipient ||
      recipient.documentId !== args.documentId ||
      recipient.email.trim().toLowerCase() !==
        args.viewerEmail.trim().toLowerCase()
    ) {
      return [];
    }

    const rows = await ctx.db
      .query("aiChatMessages")
      .withIndex("by_document_and_time", (q) =>
        q.eq("documentId", args.documentId),
      )
      .filter((q) =>
        q.eq(q.field("authorRecipientId"), args.signingRecipientId),
      )
      .collect();
    rows.sort((a, b) => a.createdAt - b.createdAt);
    return rows;
  },
});

export const clearAiChatConversation = mutation({
  args: {
    documentId: v.id("documents"),
    viewerEmail: v.string(),
    signingRecipientId: v.optional(v.id("recipients")),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new Error("Document not found");

    if (args.signingRecipientId === undefined) {
      if (
        doc.createdBy.trim().toLowerCase() !==
        args.viewerEmail.trim().toLowerCase()
      ) {
        throw new Error("Unauthorized");
      }
      const rows = await ctx.db
        .query("aiChatMessages")
        .withIndex("by_document_and_time", (q) =>
          q.eq("documentId", args.documentId),
        )
        .filter((q) => q.eq(q.field("authorRecipientId"), undefined))
        .collect();
      for (const r of rows) {
        await ctx.db.delete(r._id);
      }
      return { deleted: rows.length };
    }

    const recipient = await ctx.db.get(args.signingRecipientId);
    if (
      !recipient ||
      recipient.documentId !== args.documentId ||
      recipient.email.trim().toLowerCase() !==
        args.viewerEmail.trim().toLowerCase()
    ) {
      throw new Error("Unauthorized");
    }

    const rows = await ctx.db
      .query("aiChatMessages")
      .withIndex("by_document_and_time", (q) =>
        q.eq("documentId", args.documentId),
      )
      .filter((q) =>
        q.eq(q.field("authorRecipientId"), args.signingRecipientId),
      )
      .collect();
    for (const r of rows) {
      await ctx.db.delete(r._id);
    }
    return { deleted: rows.length };
  },
});

export const loadAiChatContextInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;

    const fullText = (doc.extractedFullText ?? "").slice(0, 60_000);

    const analysis = doc.aiAnalysis;
    const riskItems = analysis?.riskItems ?? [];

    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();

    const fieldSummaries = fields.map((f) => ({
      id: f._id,
      type: f.type,
      page: f.page,
      recipientId: f.recipientId,
      required: f.required,
    }));

    return {
      title: doc.title,
      pageCount: doc.pageCount ?? 1,
      fullText,
      summary: analysis?.summary ?? "",
      keyTerms: analysis?.keyTerms ?? [],
      riskItems: riskItems.slice(0, 80).map((r) => ({
        clauseTitle: r.clauseTitle,
        severity: r.severity,
        description: r.description.slice(0, 1200),
      })),
      fields: fieldSummaries,
    };
  },
});

export const listRecentAiChatInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
    authorRecipientId: v.optional(v.id("recipients")),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    const all = await ctx.db
      .query("aiChatMessages")
      .withIndex("by_document_and_time", (q) =>
        q.eq("documentId", args.documentId),
      )
      .filter((q) =>
        args.authorRecipientId === undefined
          ? q.eq(q.field("authorRecipientId"), undefined)
          : q.eq(q.field("authorRecipientId"), args.authorRecipientId),
      )
      .collect();
    all.sort((a, b) => a.createdAt - b.createdAt);
    const lim = Math.max(1, Math.min(40, args.limit));
    return all.slice(-lim);
  },
});

export const insertAiChatMessageInternal = internalMutation({
  args: {
    documentId: v.id("documents"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    authorEmail: v.optional(v.string()),
    authorRecipientId: v.optional(v.id("recipients")),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("aiChatMessages", {
      documentId: args.documentId,
      role: args.role,
      content: args.content,
      authorEmail: args.authorEmail,
      authorRecipientId: args.authorRecipientId,
      createdAt: Date.now(),
    });
  },
});

export const auditAiChatInternal = internalMutation({
  args: {
    documentId: v.id("documents"),
    recipientId: v.optional(v.id("recipients")),
    role: v.union(v.literal("user"), v.literal("assistant")),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: "ai_chat.message_sent",
      timestamp: Date.now(),
      metadata: { role: args.role },
    });
  },
});

export const validateCreatorForAiChatInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
    authorEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (
      !doc ||
      doc.createdBy.trim().toLowerCase() !== args.authorEmail.trim().toLowerCase()
    ) {
      return { ok: false as const };
    }
    return { ok: true as const };
  },
});

export const validateSignerForAiChatInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
    signingToken: v.string(),
    recipientId: v.id("recipients"),
  },
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.recipientId);
    if (
      !r ||
      r.documentId !== args.documentId ||
      r.accessToken !== args.signingToken.trim()
    ) {
      return { ok: false as const };
    }
    return { ok: true as const, recipientEmail: r.email };
  },
});

export const deleteAiChatMessageInternal = internalMutation({
  args: {
    messageId: v.id("aiChatMessages"),
  },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.messageId);
  },
});
