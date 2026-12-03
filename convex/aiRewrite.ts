"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";
import { localRewriteText } from "./lib/localAiFallback";

/** Matches convex/documents.DAILY_AI_DOC_LIMIT — combined rewrite + chat pool per doc/day. */
const DAILY_LIMIT = 50;

const PRESET_LABELS: Record<string, string> = {
  rewrite_formal:
    "Rewrite the following text in clear, formal legal English suitable for a contract. Preserve meaning and obligations.",
  rewrite_plain:
    "Rewrite the following text in plain language that a non-lawyer can understand. Preserve legal meaning.",
  rewrite_shorter:
    "Make the following text shorter while preserving essential obligations and meaning.",
  summarize: "Summarize the following text concisely.",
  explain_simply:
    "Explain the following text simply, as to someone unfamiliar with legal jargon.",
};

function buildUserPrompt(instruction: string, body: string): string {
  const trimmed = instruction.trim();
  const preset = PRESET_LABELS[trimmed];
  const directive =
    preset ??
    `Follow this user instruction carefully:\n${trimmed}`;
  return `${directive}\n\n---\n\nTEXT:\n${body}`;
}

export const rewriteText = action({
  args: {
    documentId: v.id("documents"),
    text: v.optional(v.string()),
    clauseFinderTerm: v.optional(v.string()),
    instruction: v.string(),
  },
  handler: async (ctx, args): Promise<{
    result: string;
    modelNotes: string;
    quotaExceeded?: boolean;
    remaining?: number;
  }> => {
    const createdByEmail = (await requireUserEmail(ctx)).trim();

    let trimmedText = (args.text ?? "").trim();
    const finder = args.clauseFinderTerm?.trim() ?? "";

    if (finder.length >= 2 && trimmedText.length < 20) {
      const meta = await ctx.runQuery(
        internal.documents.getRewriteDocContextInternal,
        {
          documentId: args.documentId,
          createdByEmail,
        },
      );
      const full = meta?.extractedFullText?.trim() ?? "";
      if (!full) {
        throw new Error(
          "No stored extracted text for this document — cannot locate clauses.",
        );
      }
      trimmedText = full.slice(0, 120_000);
      trimmedText = `[FIND clause(s) related to: "${finder}" within this document, then apply the transformation to THAT passage only.]\n\n${trimmedText}`;
    }

    if (trimmedText.length < 3) {
      throw new Error("Source text is too short");
    }

    const quota = await ctx.runQuery(internal.documents.getRewriteQuotaInternal, {
      documentId: args.documentId,
      createdByEmail,
    });
    if (!quota.ok) {
      throw new Error("Unauthorized");
    }
    if (quota.count >= DAILY_LIMIT) {
      return {
        result: "",
        modelNotes: "",
        quotaExceeded: true,
        remaining: 0,
      };
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey?.trim()) {
      await ctx.runMutation(internal.documents.incrementRewriteUsageInternal, {
        documentId: args.documentId,
        dateKey: quota.dateKey,
      });
      return {
        result: localRewriteText(args.instruction, trimmedText.slice(0, 20_000)),
        modelNotes: "Local fallback used because Anthropic is not configured.",
        remaining: Math.max(0, DAILY_LIMIT - quota.count - 1),
      };
    }

    const client = new Anthropic({ apiKey });
    const model =
      process.env.ANTHROPIC_REWRITE_MODEL ?? "claude-haiku-4-5-20251001";

    const system = `You transform legal or business text. Output ONLY the transformed passage — no preamble, no quotes, no explanation, no markdown fences unless the transformation itself requires code (unlikely).`;

    const userContent = buildUserPrompt(args.instruction, trimmedText.slice(0, 100_000));

    const response = await client.messages.create({
      model,
      max_tokens: 8192,
      system,
      messages: [{ role: "user", content: userContent }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    const result =
      textBlock && textBlock.type === "text"
        ? textBlock.text.trim()
        : "";

    await ctx.runMutation(internal.documents.incrementRewriteUsageInternal, {
      documentId: args.documentId,
      dateKey: quota.dateKey,
    });

    const nextQuota = await ctx.runQuery(
      internal.documents.getRewriteQuotaInternal,
      {
        documentId: args.documentId,
        createdByEmail,
      },
    );

    return {
      result,
      modelNotes: "",
      remaining:
        nextQuota.ok ? Math.max(0, DAILY_LIMIT - nextQuota.count) : undefined,
    };
  },
});
