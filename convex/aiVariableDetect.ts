"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { labelToVariableKey } from "./lib/variableSubstitution";

function extractJsonArray(text: string): unknown[] {
  const cleaned = text.replace(/```json\n?|```/gi, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (Array.isArray(parsed)) return parsed;
  } catch {
    /* fall through */
  }
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start >= 0 && end > start) {
    const sliced = cleaned.slice(start, end + 1);
    const parsed = JSON.parse(sliced) as unknown;
    if (Array.isArray(parsed)) return parsed;
  }
  throw new Error("Could not parse AI response as JSON array");
}

function normalizeVarType(
  raw: unknown,
): "text" | "number" | "date" | "currency" | "select" {
  const s = String(raw ?? "")
    .toLowerCase()
    .trim();
  if (s === "number" || s === "numeric" || s === "integer") return "number";
  if (s === "date" || s === "datetime") return "date";
  if (
    s === "currency" ||
    s === "money" ||
    s === "dollar" ||
    s === "amount"
  ) {
    return "currency";
  }
  if (s === "select" || s === "choice" || s === "enum") return "select";
  return "text";
}

export const detectVariables = internalAction({
  args: {
    templateId: v.id("templates"),
    pdfText: v.string(),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      console.warn(
        "[aiVariableDetect] ANTHROPIC_API_KEY missing; skipping detection",
      );
      return;
    }
    const client = new Anthropic({ apiKey });
    const model =
      process.env.ANTHROPIC_VARIABLE_DETECT_MODEL ??
      process.env.ANTHROPIC_MODEL ??
      "claude-sonnet-4-20250514";

    const instructions = `Identify likely template variables in this document. Variables are values that should change each time this template is used: party names, dates, dollar amounts, addresses, percentages, jurisdiction-specific terms.

Return ONLY a JSON array (no markdown fences) of up to 15 objects with this exact shape:
{"key": string, "label": string, "type": string, "suggestedExample": string}

Rules:
- key: snake_case identifier (e.g. customer_name, monthly_fee).
- label: short human label for forms.
- type: one of text, number, date, currency, select.
- suggestedExample: short example value or phrase from context (for descriptions).

If nothing sensible is found, return [].`;

    const trimmed = args.pdfText.trim().slice(0, 78_000);
    if (!trimmed.length) {
      return;
    }

    const msg = await client.messages.create({
      model,
      max_tokens: 4096,
      messages: [
        {
          role: "user",
          content: `${instructions}\n\n---\nDOCUMENT TEXT:\n${trimmed}`,
        },
      ],
    });

    const block = msg.content[0];
    const textOut =
      block?.type === "text"
        ? block.text
        : msg.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");

    let rows: unknown[];
    try {
      rows = extractJsonArray(textOut);
    } catch (e) {
      console.warn("[aiVariableDetect] parse failed:", e);
      return;
    }

    const variables: Array<{
      key: string;
      label: string;
      type: "text" | "number" | "date" | "currency" | "select";
      required: boolean;
      description?: string;
      aiSuggested: boolean;
    }> = [];
    const seen = new Set<string>();
    for (const raw of rows.slice(0, 15)) {
      if (!raw || typeof raw !== "object") continue;
      const o = raw as Record<string, unknown>;
      const label =
        typeof o.label === "string" && o.label.trim()
          ? o.label.trim()
          : typeof o.key === "string"
            ? o.key.trim()
            : "";
      if (!label) continue;
      let key =
        typeof o.key === "string" && o.key.trim()
          ? o.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_")
          : labelToVariableKey(label);
      key = key.replace(/^_+|_+$/g, "") || "variable";
      let candidate = key;
      let n = 2;
      while (seen.has(candidate)) {
        candidate = `${key}_${n}`;
        n += 1;
      }
      seen.add(candidate);
      const type = normalizeVarType(o.type);
      const suggestedExample =
        typeof o.suggestedExample === "string"
          ? o.suggestedExample.trim()
          : "";
      variables.push({
        key: candidate,
        label,
        type,
        required: false,
        description: suggestedExample || undefined,
        aiSuggested: true,
      });
    }

    if (variables.length === 0) {
      return;
    }

    await ctx.runMutation(
      internal.templateVariableDetectMutations.applyDetectedVariables,
      {
        templateId: args.templateId,
        variables,
      },
    );
  },
});
