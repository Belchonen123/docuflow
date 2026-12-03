"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import type { DataModel, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import type { GenericActionCtx } from "convex/server";
import { extractTextFromPdfBytes } from "./lib/pdfExtractText";
import { requireUserEmail } from "./lib/requireAuth";

type ActionCtx = GenericActionCtx<DataModel>;

const MAX_COMPARE_CHARS = 80_000;
const MAX_ITEMS = 50;

export type ComparisonItem = {
  changeType: "added" | "removed" | "modified" | "cosmetic";
  clauseTitle: string;
  summaryA: string | null;
  summaryB: string | null;
  changeDescription: string;
  severity: "low" | "medium" | "high";
  recommendation: string;
};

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

function normalizeComparisonItem(
  raw: Record<string, unknown>,
  i: number,
): ComparisonItem | null {
  const ct = raw.changeType ?? raw.type;
  let changeType: ComparisonItem["changeType"] | null = null;
  if (
    ct === "added" ||
    ct === "removed" ||
    ct === "modified" ||
    ct === "cosmetic"
  ) {
    changeType = ct;
  }
  if (!changeType) return null;

  const clauseTitle =
    typeof raw.clauseTitle === "string"
      ? raw.clauseTitle.trim()
      : typeof raw.title === "string"
        ? raw.title.trim()
        : "";

  const summaryA =
    raw.summaryA === null || raw.summaryA === undefined
      ? null
      : typeof raw.summaryA === "string"
        ? raw.summaryA.trim()
        : null;
  const summaryB =
    raw.summaryB === null || raw.summaryB === undefined
      ? null
      : typeof raw.summaryB === "string"
        ? raw.summaryB.trim()
        : null;

  const changeDescription =
    typeof raw.changeDescription === "string"
      ? raw.changeDescription.trim()
      : typeof raw.description === "string"
        ? raw.description.trim()
        : "";

  let severity: ComparisonItem["severity"] = "medium";
  const sev = raw.severity;
  if (sev === "low" || sev === "medium" || sev === "high") severity = sev;

  const recommendation =
    typeof raw.recommendation === "string"
      ? raw.recommendation.trim()
      : typeof raw.recommend === "string"
        ? raw.recommend.trim()
        : "";

  const titleOut =
    clauseTitle.length > 0 ? clauseTitle : `Change ${i + 1}`;
  const descOut =
    changeDescription.length > 0
      ? changeDescription
      : "Semantic difference between versions.";

  return {
    changeType,
    clauseTitle: titleOut.slice(0, 500),
    summaryA: summaryA && summaryA.length > 0 ? summaryA.slice(0, 12000) : null,
    summaryB: summaryB && summaryB.length > 0 ? summaryB.slice(0, 12000) : null,
    changeDescription: descOut.slice(0, 8000),
    severity,
    recommendation:
      recommendation.length > 0 ? recommendation.slice(0, 8000) : "Review with counsel if needed.",
  };
}

const COMPARE_SCHEMA = `Return ONLY valid JSON: a single array (max ${MAX_ITEMS} items). Each object must match:
{
  "changeType": "added" | "removed" | "modified" | "cosmetic",
  "clauseTitle": string,
  "summaryA": string | null (excerpt or summary from Version A, or null if not present),
  "summaryB": string | null (excerpt or summary from Version B, or null if not present),
  "changeDescription": string (what changed and why it matters),
  "severity": "low" | "medium" | "high",
  "recommendation": string (brief practical recommendation)
}

Semantic rules:
- "added": clause exists meaningfully only in Version B.
- "removed": clause exists meaningfully only in Version A.
- "modified": substantive legal or business change between versions.
- "cosmetic": wording/formatting only (pagination, headings, typos) without legal substance.

Prioritize material differences. High severity for liability, indemnity, IP, non-compete, term/duration, termination, payment.`;

async function compareTextsWithAi(
  textA: string,
  textB: string,
  titleA: string,
  titleB: string,
): Promise<ComparisonItem[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    const a = textA.replace(/\s+/g, " ").trim();
    const b = textB.replace(/\s+/g, " ").trim();
    if (a === b) {
      return [
        {
          changeType: "cosmetic",
          clauseTitle: "No material text difference detected",
          summaryA: titleA,
          summaryB: titleB,
          changeDescription:
            "The local comparison fallback did not detect a substantive text difference.",
          severity: "low",
          recommendation: "Review formatting visually if needed.",
        },
      ];
    }
    return [
      {
        changeType: "modified",
        clauseTitle: "Document text changed",
        summaryA: a.slice(0, 700),
        summaryB: b.slice(0, 700),
        changeDescription:
          "The local comparison fallback detected different extracted text between the two versions.",
        severity: "medium",
        recommendation:
          "Review the highlighted summaries and run provider-backed AI for a clause-by-clause semantic comparison when configured.",
      },
    ];
  }
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";
  const client = new Anthropic({ apiKey });

  const systemPrompt = `Compare these two contract versions semantically. Identify clauses that exist in only one version, clauses with substantive changes, and clauses with cosmetic-only changes. ${COMPARE_SCHEMA}

Output concise entries only — no preamble outside the JSON array.`;

  const userPrompt = `Version A title: ${titleA}\n\nVersion B title: ${titleB}\n\n--- Version A ---\n${textA}\n\n--- Version B ---\n${textB}`;

  let textOut: string;
  try {
    const response = await client.messages.create({
      model,
      max_tokens: 8192,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    });
    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") {
      throw new Error("Empty AI response");
    }
    textOut = block.text;
  } catch (e) {
    console.error("[compareTextsWithAi]", e);
    throw new Error(
      e instanceof Error ? e.message : "AI comparison failed",
    );
  }

  const arr = extractJsonArray(textOut);
  const out: ComparisonItem[] = [];
  for (let i = 0; i < Math.min(arr.length, MAX_ITEMS); i++) {
    const row = arr[i];
    if (!row || typeof row !== "object") continue;
    const one = normalizeComparisonItem(row as Record<string, unknown>, i);
    if (one) out.push(one);
  }
  return out;
}

async function extractAndClampFromStorage(
  ctx: ActionCtx,
  storageId: Id<"_storage">,
): Promise<{ text: string; truncated: boolean }> {
  const blob = await ctx.storage.get(storageId);
  if (!blob) {
    throw new Error("Uploaded file not found");
  }
  const buf = new Uint8Array(await blob.arrayBuffer());
  const { text } = await extractTextFromPdfBytes(buf);
  const truncated = text.length > MAX_COMPARE_CHARS;
  return { text: text.slice(0, MAX_COMPARE_CHARS), truncated };
}

async function extractAndClampFromDocument(
  ctx: ActionCtx,
  documentId: Id<"documents">,
  email: string,
): Promise<{ text: string; title: string; truncated: boolean }> {
  const meta = await ctx.runQuery(internal.documents.getDocumentForCompare, {
    documentId,
    createdByEmail: email,
  });
  if (!meta) {
    throw new Error("Document not found or access denied");
  }
  let text = (meta.extractedFullText ?? "").trim();
  let truncated = false;
  if (text.length < 80) {
    const blob = await ctx.storage.get(meta.storageId);
    if (!blob) {
      throw new Error("PDF missing for document");
    }
    const buf = new Uint8Array(await blob.arrayBuffer());
    const extracted = await extractTextFromPdfBytes(buf);
    text = extracted.text.trim();
  }
  if (text.length > MAX_COMPARE_CHARS) {
    truncated = true;
    text = text.slice(0, MAX_COMPARE_CHARS);
  }
  return {
    text,
    title: meta.title.trim() || meta.originalFilename || "Document",
    truncated,
  };
}

const sideValidator = v.union(
  v.object({
    kind: v.literal("storage"),
    storageId: v.id("_storage"),
    title: v.string(),
  }),
  v.object({
    kind: v.literal("document"),
    documentId: v.id("documents"),
  }),
);

async function resolveSide(
  ctx: ActionCtx,
  side:
    | { kind: "storage"; storageId: Id<"_storage">; title: string }
    | { kind: "document"; documentId: Id<"documents"> },
  email: string,
): Promise<{ text: string; title: string; truncated: boolean }> {
  if (side.kind === "storage") {
    const { text, truncated } = await extractAndClampFromStorage(
      ctx,
      side.storageId,
    );
    const title =
      side.title.trim().length > 0 ? side.title.trim() : "Uploaded PDF";
    return { text, title, truncated };
  }
  return extractAndClampFromDocument(ctx, side.documentId, email);
}

/** Semantic compare from plain text (truncates each side to ${MAX_COMPARE_CHARS} chars). */
export const compareDocuments = action({
  args: {
    textA: v.string(),
    textB: v.string(),
    titleA: v.string(),
    titleB: v.string(),
  },
  handler: async (_ctx, args) => {
    let textA = args.textA;
    let textB = args.textB;
    const truncatedA = textA.length > MAX_COMPARE_CHARS;
    const truncatedB = textB.length > MAX_COMPARE_CHARS;
    if (truncatedA) textA = textA.slice(0, MAX_COMPARE_CHARS);
    if (truncatedB) textB = textB.slice(0, MAX_COMPARE_CHARS);
    const items = await compareTextsWithAi(
      textA,
      textB,
      args.titleA.trim() || "Version A",
      args.titleB.trim() || "Version B",
    );
    return {
      items,
      truncatedA,
      truncatedB,
    };
  },
});

/** Extract plain text from a Convex storage PDF (for uploads / debugging). Caps at ${MAX_COMPARE_CHARS} characters. */
export const extractPdfTextFromStorage = action({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { text, truncated } = await extractAndClampFromStorage(
      ctx,
      args.storageId,
    );
    return { text, truncated };
  },
});

/** Full pipeline: resolve Version A/B from storage uploads or existing documents, then AI semantic diff. */
export const runComparison = action({
  args: {
    sideA: sideValidator,
    sideB: sideValidator,
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Valid creator email is required");
    }
    const A = await resolveSide(ctx, args.sideA, email);
    const B = await resolveSide(ctx, args.sideB, email);
    if (A.text.length < 40 || B.text.length < 40) {
      throw new Error(
        "Not enough extractable text in one or both PDFs. Try a different file or ensure text is selectable.",
      );
    }
    const items = await compareTextsWithAi(A.text, B.text, A.title, B.title);
    return {
      items,
      titleA: A.title,
      titleB: B.title,
      truncatedA: A.truncated,
      truncatedB: B.truncated,
    };
  },
});
