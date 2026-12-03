"use node";

import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { appendRedlinePackageToPdf } from "./lib/pdfRedlineAppend";
import { extractTextFromPdfBytes } from "./lib/pdfExtractText";
import { requireUserEmail } from "./lib/requireAuth";
import { buildLocalRedlines } from "./lib/localAiFallback";

const COOLDOWN_MS = 86_400_000;
const MAX_REDLINES = 30;

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 10;
  return Math.max(0, Math.min(100, n));
}

function clampPageIdx(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

function perspectiveLabel(
  reviewPerspective: string | undefined,
  createdByEmail: string,
): string {
  const p = reviewPerspective?.trim();
  if (p && p.length > 0) return p;
  const local = createdByEmail.split("@")[0] ?? "";
  const spaced = local.replace(/[._-]+/g, " ").trim();
  return spaced.length > 0 ? spaced : "the document creator";
}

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

function normalizeRedline(
  raw: Record<string, unknown>,
  i: number,
): {
  status: "pending";
  type: "insert" | "delete" | "modify";
  page: number;
  anchorText: string;
  originalText?: string;
  proposedText?: string;
  reasoning: string;
  severity: "low" | "medium" | "high";
  location: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  createdAt: number;
} | null {
  const t = raw.type;
  const type =
    t === "insert" || t === "delete" || t === "modify" ? t : null;
  if (!type) return null;

  let severity: "low" | "medium" | "high" = "medium";
  const sev = raw.severity;
  if (sev === "low" || sev === "medium" || sev === "high") severity = sev;

  const anchorText =
    typeof raw.anchorText === "string"
      ? raw.anchorText.trim()
      : typeof raw.anchor === "string"
        ? raw.anchor.trim()
        : "";
  const reasoning =
    typeof raw.reasoning === "string"
      ? raw.reasoning.trim()
      : typeof raw.rationale === "string"
        ? raw.rationale.trim()
        : "";

  const originalText =
    typeof raw.originalText === "string" ? raw.originalText.trim() : undefined;
  const proposedText =
    typeof raw.proposedText === "string"
      ? raw.proposedText.trim()
      : typeof raw.replacementText === "string"
        ? raw.replacementText.trim()
        : undefined;

  if (!anchorText && type !== "insert") return null;
  if (type === "insert" && !anchorText && !(proposedText && proposedText.length > 0)) {
    return null;
  }
  if (!reasoning) return null;

  let loc = raw.location;
  if (!loc || typeof loc !== "object") loc = {};
  const L = loc as Record<string, unknown>;
  const pageNum = clampPageIdx(
    typeof L.page === "number"
      ? L.page
      : typeof raw.page === "number"
        ? raw.page
        : 0,
  );
  const location = {
    page: pageNum,
    x: clampPct(typeof L.x === "number" ? L.x : 8),
    y: clampPct(typeof L.y === "number" ? L.y : 10),
    width: clampPct(typeof L.width === "number" ? L.width : 84),
    height: clampPct(typeof L.height === "number" ? L.height : 12),
  };

  const anchorOut =
    anchorText ||
    (type === "insert" ? `insertion-${i + 1}` : `anchor-${i + 1}`);

  const createdAt = Date.now();

  return {
    status: "pending",
    type,
    page: pageNum,
    anchorText: anchorOut.slice(0, 4000),
    ...(originalText !== undefined && originalText.length > 0
      ? { originalText: originalText.slice(0, 12000) }
      : {}),
    ...(proposedText !== undefined && proposedText.length > 0
      ? { proposedText: proposedText.slice(0, 12000) }
      : {}),
    reasoning: reasoning.slice(0, 8000),
    severity,
    location,
    createdAt,
  };
}

const REDLINE_SCHEMA = `Return ONLY valid JSON: a single array (max ${MAX_REDLINES} items) of objects, each:
{
  "type": "insert" | "delete" | "modify",
  "anchorText": string (verbatim substring from the contract to anchor the edit — required for delete/modify; for insert, anchor near insertion point or section heading),
  "originalText": string | null (required for delete/modify — exact passage to remove/replace),
  "proposedText": string | null (required for insert/modify — replacement or new language),
  "reasoning": string (short rationale),
  "severity": "low" | "medium" | "high",
  "location": {
    "page": number (0-based page index),
    "x": number (0-100 from left),
    "y": number (0-100 from top),
    "width": number,
    "height": number (percent of page)
  }
}

Prefer concrete edits over vague commentary.`;

export const generateRedlines = action({
  args: {
    documentId: v.id("documents"),
    forceRegenerate: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ count: number }> => {
    const email = (await requireUserEmail(ctx)).trim();
    const meta = await ctx.runQuery(
      internal.documents.getDocumentForRedlineGeneration,
      {
        documentId: args.documentId,
        createdByEmail: email,
      },
    );
    if (!meta) {
      throw new Error("Document not found or redlines are only available for drafts");
    }

    const last = meta.redlinesLastGeneratedAt;
    const force = args.forceRegenerate === true;
    if (!force && last !== undefined && Date.now() - last < COOLDOWN_MS) {
      throw new Error(
        "Redlines were generated in the last 24 hours. Use “Regenerate redlines” to run again.",
      );
    }

    const fullText = meta.extractedFullText.trim();
    if (fullText.length < 80) {
      throw new Error("Not enough extracted text to review — re-upload or wait for text extraction.");
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const now = Date.now();
      const rows = buildLocalRedlines(fullText);
      await ctx.runMutation(internal.redlines.deletePendingRedlinesForDocument, {
        documentId: args.documentId,
      });
      const count: number = await ctx.runMutation(
        internal.redlines.insertRedlinesFromAi,
        {
          documentId: args.documentId,
          rows,
          setGeneratedAt: now,
        },
      );
      return { count };
    }

    const perspective = perspectiveLabel(meta.reviewPerspective, email);

    const pageTexts: string[] = meta.extractedPageTexts ?? [];
    const pageHint =
      pageTexts.length > 0
        ? `\n\nPage excerpts (0-indexed):\n${pageTexts
            .map(
              (t: string, i: number) =>
                `--- page ${i} ---\n${t.slice(0, 6000)}`,
            )
            .join("\n")
            .slice(0, 36_000)}`
        : "";

    const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";
    const client = new Anthropic({ apiKey });

    const systemPrompt = `You are a contracts reviewer. ${REDLINE_SCHEMA}

Review from the perspective of: ${perspective}. Identify language that should be changed to be fairer or clearer for that party. Output concise, actionable redlines only — no preamble outside the JSON array.`;

    const userPrompt = `Document title: ${meta.title}\n\nFull text:\n${fullText.slice(0, 72_000)}${pageHint}`;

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
      console.error("[generateRedlines]", e);
      throw new Error(
        e instanceof Error ? e.message : "AI redline generation failed",
      );
    }

    let arr: unknown[];
    try {
      arr = extractJsonArray(textOut);
    } catch (e) {
      console.error("[generateRedlines] parse", e);
      throw new Error("Could not parse redlines JSON from AI");
    }

    const now = Date.now();
    const rows: NonNullable<ReturnType<typeof normalizeRedline>>[] = [];
    for (let i = 0; i < arr.length && rows.length < MAX_REDLINES; i++) {
      const item = arr[i];
      if (!item || typeof item !== "object") continue;
      const row = normalizeRedline(item as Record<string, unknown>, rows.length);
      if (row) rows.push(row);
    }

    await ctx.runMutation(internal.redlines.deletePendingRedlinesForDocument, {
      documentId: args.documentId,
    });

    const count: number = await ctx.runMutation(
      internal.redlines.insertRedlinesFromAi,
      {
        documentId: args.documentId,
        rows,
        setGeneratedAt: now,
      },
    );

    return { count };
  },
});

function severityRank(s: "low" | "medium" | "high"): number {
  if (s === "high") return 0;
  if (s === "medium") return 1;
  return 2;
}

function buildSummaryAndRevised(
  rows: Array<{
    type: "insert" | "delete" | "modify";
    anchorText: string;
    originalText?: string;
    proposedText?: string;
    reasoning: string;
    severity: "low" | "medium" | "high";
  }>,
): { summary: string; revised: string } {
  const sorted = [...rows].sort((a, b) => {
    const dr = severityRank(a.severity) - severityRank(b.severity);
    return dr !== 0 ? dr : a.anchorText.localeCompare(b.anchorText);
  });

  let summary = "";
  sorted.forEach((r, i) => {
    summary += `${i + 1}. [${r.severity.toUpperCase()}] ${r.type.toUpperCase()}\n`;
    summary += `Anchor: ${r.anchorText}\n`;
    if (r.originalText) summary += `Original: ${r.originalText}\n`;
    if (r.proposedText) summary += `Proposed: ${r.proposedText}\n`;
    summary += `Reason: ${r.reasoning}\n\n`;
  });

  let revised = "";
  sorted.forEach((r, i) => {
    revised += `Change ${i + 1} — ${r.type.toUpperCase()} (${r.severity})\n`;
    revised += `Context anchor: ${r.anchorText}\n`;
    if (r.type === "delete") {
      revised += `Remove: ${r.originalText ?? "(see anchor)"}\n\n`;
    } else if (r.type === "insert") {
      revised += `Insert: ${r.proposedText ?? ""}\n\n`;
    } else {
      revised += `Replace:\nFROM: ${r.originalText ?? ""}\nTO: ${r.proposedText ?? ""}\n\n`;
    }
  });

  return { summary, revised };
}

export const applyAcceptedRedlines = action({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args): Promise<{ applied: number }> => {
    const email = (await requireUserEmail(ctx)).trim();

    const accepted: Doc<"redlines">[] = await ctx.runQuery(
      internal.redlines.listAcceptedUnappliedForDocument,
      {
        documentId: args.documentId,
        createdByEmail: email,
      },
    );

    if (accepted.length === 0) {
      throw new Error("No accepted redlines to apply");
    }

    const meta = await ctx.runQuery(internal.documents.getDocumentForAppendAddendum, {
      documentId: args.documentId,
      createdByEmail: email,
    });
    if (!meta) {
      throw new Error("Unauthorized or document is not editable");
    }

    const { summary, revised } = buildSummaryAndRevised(accepted);

    const blob = await ctx.storage.get(meta.storageId);
    if (!blob) {
      throw new Error("PDF not found in storage");
    }

    const buf = await blob.arrayBuffer();
    const merged = await appendRedlinePackageToPdf(
      new Uint8Array(buf),
      summary,
      revised,
    );

    const extracted = await extractTextFromPdfBytes(merged);
    const hashHex = createHash("sha256").update(merged).digest("hex");

    const pdfBlob = new Blob([Buffer.from(merged)], {
      type: "application/pdf",
    });
    const newStorageId = await ctx.storage.store(pdfBlob);

    await ctx.runMutation(internal.documents.finalizeRedlineApplyPdf, {
      documentId: args.documentId,
      newStorageId,
      pageCount: extracted.pageTexts.length,
      extractedFullText: extracted.text,
      extractedPageTexts: extracted.pageTexts,
      documentHash: hashHex,
      appliedRedlineIds: accepted.map((r) => r._id),
    });

    await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
      documentId: args.documentId,
      fullText: extracted.text,
      pageTexts: extracted.pageTexts,
      skipAutoPlacement: true,
    });

    return { applied: accepted.length };
  },
});
