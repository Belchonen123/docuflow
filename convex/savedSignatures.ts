import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

const MAX_PER_BUCKET = 5;
const MAX_DATA_URL_CHARS = 1_500_000;

function normEmail(e: string): string {
  return e.trim().toLowerCase();
}

async function recipientFromToken(
  ctx: QueryCtx | MutationCtx,
  token: string,
): Promise<Doc<"recipients"> | null> {
  return await ctx.db
    .query("recipients")
    .withIndex("by_token", (q) => q.eq("accessToken", token.trim()))
    .unique();
}

async function trimToCap(
  ctx: MutationCtx,
  recipientEmail: string,
  fieldType: "signature" | "initial",
): Promise<void> {
  const rows = await ctx.db
    .query("savedSignatures")
    .withIndex("by_email_fieldType", (q) =>
      q.eq("recipientEmail", recipientEmail).eq("fieldType", fieldType),
    )
    .collect();
  rows.sort((a, b) => a.createdAt - b.createdAt);
  while (rows.length >= MAX_PER_BUCKET) {
    const oldest = rows.shift();
    if (oldest) await ctx.db.delete(oldest._id);
  }
}

export const listSavedSignaturesForSigner = query({
  args: {
    token: v.string(),
    fieldType: v.union(v.literal("signature"), v.literal("initial")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) return [];

    const email = normEmail(recipient.email);
    const lim = Math.min(12, Math.max(1, args.limit ?? 6));

    const rows = await ctx.db
      .query("savedSignatures")
      .withIndex("by_email_fieldType", (q) =>
        q.eq("recipientEmail", email).eq("fieldType", args.fieldType),
      )
      .collect();

    rows.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    return rows.slice(0, lim).map((r) => ({
      _id: r._id,
      dataUrl: r.dataUrl,
      mode: r.mode,
      fontFamily: r.fontFamily,
      fieldType: r.fieldType,
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
    }));
  },
});

export const saveSignature = mutation({
  args: {
    token: v.string(),
    dataUrl: v.string(),
    mode: v.union(v.literal("draw"), v.literal("type"), v.literal("upload")),
    fontFamily: v.optional(v.string()),
    fieldType: v.union(v.literal("signature"), v.literal("initial")),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) {
      throw new Error("Unauthorized");
    }
    const url = args.dataUrl.trim();
    if (!url.startsWith("data:image/png") || url.length > MAX_DATA_URL_CHARS) {
      throw new Error("invalid_signature_data");
    }

    const email = normEmail(recipient.email);
    const now = Date.now();

    await trimToCap(ctx, email, args.fieldType);

    return await ctx.db.insert("savedSignatures", {
      recipientEmail: email,
      dataUrl: url,
      mode: args.mode,
      fontFamily: args.fontFamily,
      fieldType: args.fieldType,
      createdAt: now,
      lastUsedAt: now,
    });
  },
});

export const deleteSavedSignature = mutation({
  args: {
    token: v.string(),
    id: v.id("savedSignatures"),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) {
      throw new Error("Unauthorized");
    }
    const email = normEmail(recipient.email);
    const row = await ctx.db.get(args.id);
    if (!row || row.recipientEmail !== email) {
      throw new Error("Not found");
    }
    await ctx.db.delete(args.id);
  },
});

export const touchSavedSignature = mutation({
  args: {
    token: v.string(),
    id: v.id("savedSignatures"),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) {
      throw new Error("Unauthorized");
    }
    const email = normEmail(recipient.email);
    const row = await ctx.db.get(args.id);
    if (!row || row.recipientEmail !== email) {
      throw new Error("Not found");
    }
    await ctx.db.patch(args.id, { lastUsedAt: Date.now() });
  },
});
