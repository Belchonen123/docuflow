"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";

export const explainClause = action({
  args: {
    token: v.string(),
    documentId: v.id("documents"),
    pageText: v.string(),
    fieldLabel: v.string(),
  },
  handler: async (ctx, args) => {
    const verified = await ctx.runQuery(
      internal.documents.verifySignerAccessToken,
      {
        token: args.token,
        documentId: args.documentId,
      },
    );
    if (!verified.ok) {
      return {
        explanation:
          "We couldn't verify your signing session. Refresh the page and try again.",
      };
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return { explanation: "AI not configured." };

    const model =
      process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";

    const client = new Anthropic({ apiKey });

    try {
      const response = await client.messages.create({
        model,
        max_tokens: 600,
        system: `You explain legal documents in plain English to non-lawyers. Be concise (3-5 sentences). Highlight any obligations, penalties, or things they should be cautious about. Never say "consult a lawyer" — just explain clearly. Do not output preamble. Use a warm, reassuring tone that respects how stressful signing can feel.`,
        messages: [
          {
            role: "user",
            content: `I'm about to sign as "${args.fieldLabel}". Here's the page I'm signing:

${args.pageText.slice(0, 6000)}

What am I agreeing to in plain English?`,
          },
        ],
      });

      const textBlock = response.content.find((b) => b.type === "text");
      return {
        explanation:
          textBlock?.type === "text" ? textBlock.text : "Unable to generate.",
      };
    } catch (e) {
      console.error("explainClause Anthropic error:", e);
      return {
        explanation:
          "We couldn't generate an explanation right now. You can still read the page above — try again in a moment.",
      };
    }
  },
});
