import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";

export const saveComparison = mutation({
  args: {
    titleA: v.string(),
    titleB: v.string(),
    documentIdA: v.optional(v.id("documents")),
    documentIdB: v.optional(v.id("documents")),
    items: v.array(v.any()),
  },
  handler: async (ctx, args) => {
    const createdBy = (await requireUserEmail(ctx)).trim();
    await ctx.db.insert("comparisons", {
      createdBy,
      titleA: args.titleA.trim(),
      titleB: args.titleB.trim(),
      documentIdA: args.documentIdA,
      documentIdB: args.documentIdB,
      items: args.items,
      createdAt: Date.now(),
    });
  },
});
