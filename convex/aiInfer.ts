"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";
import { extractSurroundingTextFromPdfBytes } from "./lib/pdfSurroundingText";

const MODEL = "claude-haiku-4-5-20251001";
const MAX_CONTEXT_CHARS = 12_000;
const MAX_TOKENS = 500;

type InferTextRule =
  | "none"
  | "email"
  | "phone_us"
  | "ssn"
  | "zip_us"
  | "number";

const TEXT_INFER_RULES = new Set<string>([
  "none",
  "email",
  "phone_us",
  "ssn",
  "zip_us",
  "number",
]);

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function extractJsonObject(text: string): Record<string, unknown> {
  const cleaned = text.replace(/```json\n?|```/gi, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* fall through */
  }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const sliced = cleaned.slice(start, end + 1);
    const parsed = JSON.parse(sliced) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }
  throw new Error("Could not parse AI response as JSON object");
}

function normalizeSuggestedType(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizeSuggestedValidation(
  raw: unknown,
): { rule: InferTextRule; errorMessage?: string } | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const ruleRaw =
    typeof o.rule === "string" ? o.rule.trim().toLowerCase() : "none";
  const rule: InferTextRule = TEXT_INFER_RULES.has(ruleRaw)
    ? (ruleRaw as InferTextRule)
    : "none";
  if (typeof o.errorMessage === "string" && o.errorMessage.trim()) {
    return { rule, errorMessage: o.errorMessage.trim() };
  }
  return { rule };
}

export const inferFieldType = action({
  args: {
    documentId: v.id("documents"),
    page: v.number(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
  },
  handler: async (ctx, args) => {
    const createdByEmail = (await requireUserEmail(ctx)).trim();
    const meta = await ctx.runQuery(
      internal.documents.getDocumentForFieldInference,
      {
        documentId: args.documentId,
        createdByEmail,
        page: args.page,
      },
    );

    if (!meta.ok) {
      console.warn("[aiInfer] blocked:", meta.reason);
      return null;
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey?.trim()) {
      return null;
    }

    const fieldPct = {
      x: Math.max(0, Math.min(100, args.x)),
      y: Math.max(0, Math.min(100, args.y)),
      width: Math.max(0.1, Math.min(100, args.width)),
      height: Math.max(0.1, Math.min(100, args.height)),
    };

    let surrounding = "";
    try {
      const blob = await ctx.storage.get(meta.storageId);
      if (blob) {
        const buf = await blob.arrayBuffer();
        surrounding = await extractSurroundingTextFromPdfBytes(
          new Uint8Array(buf),
          meta.page,
          fieldPct,
        );
      }
    } catch (e) {
      console.warn("[aiInfer] pdf geometry extraction failed:", e);
    }

    const cx = fieldPct.x + fieldPct.width / 2;
    const cy = fieldPct.y + fieldPct.height / 2;

    let contextBlock: string;
    if (surrounding.trim().length >= 12) {
      contextBlock = surrounding.trim().slice(0, MAX_CONTEXT_CHARS);
    } else {
      const fallback = meta.pageText.trim().slice(0, MAX_CONTEXT_CHARS);
      contextBlock = [
        "(PDF word geometry unavailable or sparse; use label positions.)",
        `Field bounding box (percent of page, origin top-left): x=${fieldPct.x.toFixed(2)}, y=${fieldPct.y.toFixed(2)}, width=${fieldPct.width.toFixed(2)}, height=${fieldPct.height.toFixed(2)}.`,
        `Approximate center: (${cx.toFixed(2)}%, ${cy.toFixed(2)}%).`,
        "Full text for this page only:",
        fallback,
      ].join("\n");
    }

    const client = new Anthropic({ apiKey });

    const userPrompt = [
      `A user placed a field on page ${meta.page} (1-based page index).`,
      `Field box as percentage of page width/height (0–100): x=${fieldPct.x}, y=${fieldPct.y}, width=${fieldPct.width}, height=${fieldPct.height}.`,
      "",
      "Surrounding / page text for this region:",
      contextBlock,
      "",
      `Respond with ONLY JSON: {"suggestedType": string, "suggestedValidation": object | null, "confidence": number, "reasoning": string}.`,
      `suggestedType must be one of: signature, initial, date, text, checkbox, radio, dropdown.`,
      `If suggestedType is text, suggestedValidation must be like {"rule":"none"|"email"|"phone_us"|"ssn"|"zip_us"|"number"} or null.`,
      `Use null for suggestedValidation when not applicable.`,
    ].join("\n");

    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system:
          "You classify PDF form fields from nearby labels. Output JSON only, no markdown.",
        messages: [{ role: "user", content: userPrompt }],
      });

      const textBlock = response.content.find((b) => b.type === "text");
      if (!textBlock || textBlock.type !== "text") {
        return null;
      }

      const raw = extractJsonObject(textBlock.text);
      const suggestedType = normalizeSuggestedType(
        typeof raw.suggestedType === "string" ? raw.suggestedType : "text",
      );
      const confidence = clamp01(
        typeof raw.confidence === "number" ? raw.confidence : 0,
      );
      const reasoning =
        typeof raw.reasoning === "string"
          ? raw.reasoning.trim()
          : "";

      let suggestedValidation = normalizeSuggestedValidation(
        raw.suggestedValidation,
      );
      if (suggestedType !== "text") {
        suggestedValidation = undefined;
      }

      return {
        suggestedType,
        ...(suggestedValidation !== undefined
          ? { suggestedValidation }
          : {}),
        confidence,
        reasoning,
      };
    } catch (e) {
      console.error("[aiInfer] Claude error:", e);
      return null;
    }
  },
});
