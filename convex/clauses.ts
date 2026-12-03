import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const listSavedClauses = query({
  args: { userEmail: v.string() },
  handler: async (ctx, args) => {
    const email = args.userEmail.trim();
    const rows = await ctx.db
      .query("savedClauses")
      .withIndex("by_user", (q) => q.eq("userEmail", email))
      .collect();
    return rows.sort((a, b) => {
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
      return b.createdAt - a.createdAt;
    });
  },
});

export const saveClause = mutation({
  args: {
    userEmail: v.string(),
    title: v.string(),
    category: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const userEmail = args.userEmail.trim();
    const title = args.title.trim();
    const category = args.category.trim();
    const body = args.body.trim();
    if (!userEmail || !title || !body) {
      throw new Error("Email, title, and body are required");
    }
    return await ctx.db.insert("savedClauses", {
      userEmail,
      title,
      category: category || "General",
      body,
      createdAt: Date.now(),
      usageCount: 0,
    });
  },
});

export const deleteSavedClause = mutation({
  args: {
    id: v.id("savedClauses"),
    userEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    const email = args.userEmail.trim();
    if (!row || row.userEmail.trim() !== email) {
      throw new Error("Clause not found");
    }
    await ctx.db.delete(args.id);
  },
});

export const incrementClauseUsage = mutation({
  args: { id: v.id("savedClauses") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) throw new Error("Clause not found");
    await ctx.db.patch(args.id, { usageCount: row.usageCount + 1 });
  },
});
