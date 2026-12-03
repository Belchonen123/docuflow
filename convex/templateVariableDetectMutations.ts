import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

export const applyDetectedVariables = internalMutation({
  args: {
    templateId: v.id("templates"),
    variables: v.array(
      v.object({
        key: v.string(),
        label: v.string(),
        type: v.union(
          v.literal("text"),
          v.literal("number"),
          v.literal("date"),
          v.literal("currency"),
          v.literal("select"),
        ),
        required: v.boolean(),
        defaultValue: v.optional(v.string()),
        options: v.optional(v.array(v.string())),
        description: v.optional(v.string()),
        aiSuggested: v.optional(v.boolean()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.templateId);
    if (!t) return;

    await ctx.db.patch(args.templateId, {
      variables: args.variables,
    });

    await ctx.db.insert("auditLog", {
      templateId: args.templateId,
      event: "template.variables_detected",
      timestamp: Date.now(),
      metadata: {
        variableKeys: args.variables.map((x) => x.key).sort(),
        count: args.variables.length,
      },
    });
  },
});
