import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  query,
} from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";

const severityValidator = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

export const listForDocument = query({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const viewer = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== viewer) {
      return [];
    }
    const rows = await ctx.db
      .query("redlines")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    rows.sort((a, b) => b.createdAt - a.createdAt);
    return rows;
  },
});

/** Pending redline counts per document id string -> count (creator scope). */
export const pendingCountsForCreator = query({
  args: {},
  handler: async (ctx) => {
    const email = (await requireUserEmail(ctx)).trim();
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_createdBy", (q) => q.eq("createdBy", email))
      .collect();
    const out: Record<string, number> = {};
    for (const d of docs) {
      const pending = await ctx.db
        .query("redlines")
        .withIndex("by_doc_and_status", (q) =>
          q.eq("documentId", d._id).eq("status", "pending"),
        )
        .collect();
      if (pending.length > 0) {
        out[String(d._id)] = pending.length;
      }
    }
    return out;
  },
});

export const setReviewPerspective = mutation({
  args: {
    documentId: v.id("documents"),
    reviewPerspective: v.string(),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== creator) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "draft") {
      throw new Error("Document is not editable");
    }
    await ctx.db.patch(args.documentId, {
      reviewPerspective: args.reviewPerspective.trim() || undefined,
    });
  },
});

export const listAcceptedUnappliedForDocument = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== args.createdByEmail.trim()) {
      return [];
    }
    const rows = await ctx.db
      .query("redlines")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    return rows.filter(
      (r) => r.status === "accepted" && r.appliedAt === undefined,
    );
  },
});

async function assertRedlineEditable(
  ctx: MutationCtx,
  redlineId: Id<"redlines">,
): Promise<{
  documentId: Id<"documents">;
  status: string;
  appliedAt?: number;
}> {
  const row = (await ctx.db.get(redlineId)) as {
    documentId: Id<"documents">;
    status: string;
    appliedAt?: number;
  } | null;
  if (!row) throw new Error("Redline not found");
  const doc = await ctx.db.get(row.documentId);
  const d = doc as { createdBy: string; status: string } | null;
  const creatorEmail = (await requireUserEmail(ctx)).trim();
  if (!d || d.createdBy.trim() !== creatorEmail) {
    throw new Error("Unauthorized");
  }
  if (d.status !== "draft") {
    throw new Error("Document must be draft");
  }
  if (row.appliedAt !== undefined) {
    throw new Error("This redline has already been applied");
  }
  return row;
}

export const acceptRedline = mutation({
  args: {
    redlineId: v.id("redlines"),
  },
  handler: async (ctx, args) => {
    await assertRedlineEditable(ctx, args.redlineId);
    const row = await ctx.db.get(args.redlineId);
    const r = row as { status: string; documentId: Id<"documents"> } | null;
    if (!r || r.status !== "pending") {
      throw new Error("Only pending redlines can be accepted");
    }
    await ctx.db.patch(args.redlineId, { status: "accepted" });
    await ctx.db.insert("auditLog", {
      documentId: r.documentId,
      event: "redline.accepted",
      timestamp: Date.now(),
      metadata: { redlineId: args.redlineId },
    });
  },
});

export const rejectRedline = mutation({
  args: {
    redlineId: v.id("redlines"),
  },
  handler: async (ctx, args) => {
    await assertRedlineEditable(ctx, args.redlineId);
    const row = await ctx.db.get(args.redlineId);
    const r = row as { status: string; documentId: Id<"documents"> } | null;
    if (!r || r.status !== "pending") {
      throw new Error("Only pending redlines can be rejected");
    }
    await ctx.db.patch(args.redlineId, { status: "rejected" });
    await ctx.db.insert("auditLog", {
      documentId: r.documentId,
      event: "redline.rejected",
      timestamp: Date.now(),
      metadata: { redlineId: args.redlineId },
    });
  },
});

export const bulkAcceptHighSeverity = mutation({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const creatorEmail = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    const d = doc as { createdBy: string; status: string } | null;
    if (!d || d.createdBy.trim() !== creatorEmail) {
      throw new Error("Unauthorized");
    }
    if (d.status !== "draft") {
      throw new Error("Document must be draft");
    }
    const pending = await ctx.db
      .query("redlines")
      .withIndex("by_doc_and_status", (q) =>
        q.eq("documentId", args.documentId).eq("status", "pending"),
      )
      .collect();
    const highs = pending.filter((r) => r.severity === "high");
    const now = Date.now();
    for (const r of highs) {
      if (r.appliedAt !== undefined) continue;
      await ctx.db.patch(r._id, { status: "accepted" });
      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        event: "redline.accepted",
        timestamp: now,
        metadata: { redlineId: r._id, bulk: true },
      });
    }
    return { accepted: highs.length };
  },
});

const redlineInsertValidator = v.object({
  status: v.literal("pending"),
  type: v.union(
    v.literal("insert"),
    v.literal("delete"),
    v.literal("modify"),
  ),
  page: v.number(),
  anchorText: v.string(),
  originalText: v.optional(v.string()),
  proposedText: v.optional(v.string()),
  reasoning: v.string(),
  severity: severityValidator,
  location: v.object({
    page: v.number(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
  }),
  createdAt: v.number(),
});

export const insertRedlinesFromAi = internalMutation({
  args: {
    documentId: v.id("documents"),
    rows: v.array(redlineInsertValidator),
    setGeneratedAt: v.number(),
  },
  handler: async (ctx, args) => {
    let n = 0;
    for (const row of args.rows.slice(0, 30)) {
      await ctx.db.insert("redlines", {
        documentId: args.documentId,
        ...row,
      });
      n += 1;
    }
    await ctx.db.patch(args.documentId, {
      redlinesLastGeneratedAt: args.setGeneratedAt,
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "redline.generated",
      timestamp: args.setGeneratedAt,
      metadata: { count: n },
    });
    return n;
  },
});

export const deletePendingRedlinesForDocument = internalMutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const pending = await ctx.db
      .query("redlines")
      .withIndex("by_doc_and_status", (q) =>
        q.eq("documentId", args.documentId).eq("status", "pending"),
      )
      .collect();
    for (const r of pending) {
      await ctx.db.delete(r._id);
    }
    return pending.length;
  },
});
