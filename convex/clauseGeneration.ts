"use node";

import Anthropic from "@anthropic-ai/sdk";
import { action } from "./_generated/server";
import { v } from "convex/values";

const CUSTOM_CLAUSE_SYSTEM = `Generate a single legal clause based on the description. Return only the clause text — one paragraph or short numbered subclauses. No preamble, no markdown.`;

/** Anthropic must run in a Node action; queries/mutations live in clauses.ts */
export const generateCustomClause = action({
  args: {
    description: v.string(),
    documentContext: v.string(),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const description = args.description.trim() || "the requested subject";
      const text = `The parties agree that ${description}. Each party will act reasonably, cooperate in good faith, and document any material changes to this clause in a written amendment signed by the parties.`;
      return { text };
    }

    const model =
      process.env.ANTHROPIC_CLAUSE_MODEL ??
      process.env.ANTHROPIC_DRAFTING_MODEL ??
      "claude-sonnet-4-20250514";

    const client = new Anthropic({ apiKey });

    const userMessage = [
      "Clause requested:",
      args.description.trim(),
      "",
      "Context from the current draft (for consistency only; do not repeat unrelated provisions):",
      args.documentContext.trim().slice(0, 12000),
    ].join("\n");

    const response = await client.messages.create({
      model,
      max_tokens: 1500,
      system: CUSTOM_CLAUSE_SYSTEM,
      messages: [{ role: "user", content: userMessage }],
    });

    const textPart = response.content.find((b) => b.type === "text");
    if (!textPart || textPart.type !== "text") {
      throw new Error("Model returned no text content");
    }

    const text = textPart.text.trim();
    if (text.length < 20) {
      throw new Error("Generated clause was too short");
    }

    return { text };
  },
});
