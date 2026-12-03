"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { buildLocalAnalysis } from "./lib/localAiFallback";

const MAX_FULL_TEXT = 80_000;

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

function normalizeRiskItems(raw: Record<string, unknown>): Array<{
  clauseTitle: string;
  severity: "low" | "medium" | "high";
  description: string;
  mitigation?: string;
  location?: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
}> {
  type RiskRow = {
    clauseTitle: string;
    severity: "low" | "medium" | "high";
    description: string;
    mitigation?: string;
    location?: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    };
  };

  const parseOne = (
    item: unknown,
    i: number,
  ): RiskRow | null => {
    if (!item || typeof item !== "object") return null;
    const o = item as Record<string, unknown>;
    const clauseTitle =
      typeof o.clauseTitle === "string" ? o.clauseTitle.trim() : "";
    const description =
      typeof o.description === "string" ? o.description.trim() : "";
    let severity: "low" | "medium" | "high" = "medium";
    if (o.severity === "low" || o.severity === "medium" || o.severity === "high") {
      severity = o.severity;
    }
    const mitigation =
      typeof o.mitigation === "string" && o.mitigation.trim().length > 0
        ? o.mitigation.trim()
        : undefined;

    let location:
      | {
          page: number;
          x: number;
          y: number;
          width: number;
          height: number;
        }
      | undefined;
    if (o.location && typeof o.location === "object") {
      const L = o.location as Record<string, unknown>;
      const page =
        typeof L.page === "number"
          ? Math.max(0, Math.floor(L.page))
          : 0;
      location = {
        page,
        x: clampPct(typeof L.x === "number" ? L.x : 0),
        y: clampPct(typeof L.y === "number" ? L.y : 0),
        width: clampPct(typeof L.width === "number" ? L.width : 12),
        height: clampPct(typeof L.height === "number" ? L.height : 8),
      };
    }

    const titleOut =
      clauseTitle.length > 0
        ? clauseTitle
        : description.slice(0, 120) || `Clause risk ${i + 1}`;
    const descOut =
      description.length > 0 ? description : clauseTitle || titleOut;

    return {
      clauseTitle: titleOut,
      severity,
      description: descOut,
      ...(mitigation !== undefined ? { mitigation } : {}),
      ...(location !== undefined ? { location } : {}),
    };
  };

  const structured = Array.isArray(raw.riskItems) ? raw.riskItems : [];
  const parsed: RiskRow[] = [];
  for (let i = 0; i < structured.length; i++) {
    const one = parseOne(structured[i], i);
    if (one) parsed.push(one);
  }
  if (parsed.length > 0) return parsed;

  const legacy = Array.isArray(raw.risks)
    ? raw.risks.filter((x): x is string => typeof x === "string")
    : [];
  return legacy.map((text, i) => ({
    clauseTitle: text.trim().slice(0, 200) || `Risk ${i + 1}`,
    severity: "medium" as const,
    description: text.trim(),
    mitigation: undefined,
    location: undefined,
  }));
}

function normalizeAnalysis(raw: Record<string, unknown>): {
  documentType: string;
  summary: string;
  suggestedFields: Array<{
    type: string;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    label: string;
    reasoning: string;
    confidence: number;
  }>;
  keyTerms: string[];
  riskItems: Array<{
    clauseTitle: string;
    severity: "low" | "medium" | "high";
    description: string;
    mitigation?: string;
    location?: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    };
  }>;
  clauseLocations?: Array<{ term: string; excerpt: string }>;
} {
  const documentType =
    typeof raw.documentType === "string" ? raw.documentType : "Unknown";
  const summary =
    typeof raw.summary === "string"
      ? raw.summary
      : "No summary available.";

  const suggestedRaw = Array.isArray(raw.suggestedFields)
    ? raw.suggestedFields
    : [];
  const suggestedFields = suggestedRaw.map((item, i) => {
    const o =
      item !== null && typeof item === "object"
        ? (item as Record<string, unknown>)
        : {};
    const type = typeof o.type === "string" ? o.type : "signature";
    const page = typeof o.page === "number" ? o.page : 0;
    const label =
      typeof o.label === "string" ? o.label : `Field ${i + 1}`;
    const reasoning =
      typeof o.reasoning === "string"
        ? o.reasoning
        : "";
    const confidence = clamp01(
      typeof o.confidence === "number" ? o.confidence : 0.5,
    );
    return {
      type,
      page,
      x: clampPct(typeof o.x === "number" ? o.x : 10),
      y: clampPct(typeof o.y === "number" ? o.y : 10),
      width: clampPct(typeof o.width === "number" ? o.width : 25),
      height: clampPct(typeof o.height === "number" ? o.height : 8),
      label,
      reasoning,
      confidence,
    };
  });

  const keyTerms = Array.isArray(raw.keyTerms)
    ? raw.keyTerms.filter((x): x is string => typeof x === "string")
    : [];

  let clauseLocations: Array<{ term: string; excerpt: string }> | undefined;
  if (Array.isArray(raw.clauseLocations)) {
    const rows: Array<{ term: string; excerpt: string }> = [];
    for (const item of raw.clauseLocations) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const term = typeof o.term === "string" ? o.term.trim() : "";
      const excerpt = typeof o.excerpt === "string" ? o.excerpt.trim() : "";
      if (term && excerpt) rows.push({ term, excerpt });
    }
    if (rows.length > 0) clauseLocations = rows;
  }

  const riskItems = normalizeRiskItems(raw);

  return {
    documentType,
    summary,
    suggestedFields,
    keyTerms,
    riskItems,
    ...(clauseLocations !== undefined ? { clauseLocations } : {}),
  };
}

function extractJsonObject(text: string): Record<string, unknown> {
  const cleaned = text.replace(/```json\n?|```/gi, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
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

const ANALYSIS_JSON_SCHEMA = `Return ONLY valid JSON with no preamble matching this schema:
{
  "documentType": string (e.g. "NDA", "Employment Contract", "Lease"),
  "summary": string (2-3 sentences plain English),
  "suggestedFields": [{
    "type": "signature" | "initial" | "date" | "text",
    "page": number (0-indexed page index; first page is 0),
    "x": number (0-100, percentage from LEFT of page),
    "y": number (0-100, percentage from TOP of page),
    "width": number, "height": number (percent of page width/height),
    "label": string (e.g. "Tenant signature"),
    "reasoning": string (brief),
    "confidence": number (0 to 1, how sure you are about type AND position)
  }],
  "keyTerms": [string],
  "riskItems": [{
    "clauseTitle": string (short heading for the problematic clause),
    "severity": "low" | "medium" | "high",
    "description": string (what the risk is in plain English),
    "mitigation": string (optional — concrete fairness / drafting fix you would suggest),
    "location": {
      "page": number (0-indexed, same convention as suggestedFields),
      "x": number, "y": number, "width": number, "height": number
    } (optional — include when you can bound the clause visually; omit this field entirely if unknown)
  }],
  "clauseLocations": [optional array of { "term": string, "excerpt": string } — short verbatim excerpts for each key term]
}

RISK ANALYSIS: Identify clauses likely to favor one party unfairly, impose unusual obligations, or omit standard protections — for example one-way indemnification, missing or asymmetric limitation of liability, overly broad non-competes or IP assignment, automatic renewal without reasonable notice, confidentiality traps, payment / penalty imbalances, or jurisdictional / venue traps when inappropriate.

Use PAGE IMAGES when provided to place signature-field coordinates AND risk clause bounding boxes at visible paragraph blocks. Coordinates must align with how text appears on the rasterized page (same percent grid as the signature placement fields). Confidence must reflect visual certainty of placement. Aim for at least a few riskItems on substantive contracts when issues exist; omit empty fluff.`;

export const analyzeDocument = internalAction({
  args: {
    documentId: v.id("documents"),
    fullText: v.string(),
    pageTexts: v.array(v.string()),
    forceReanalyze: v.optional(v.boolean()),
    skipAutoPlacement: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const fallback = buildLocalAnalysis(args.fullText, args.pageTexts);
      await ctx.runMutation(internal.documents.setAIAnalysis, {
        id: args.documentId,
        aiAnalysis: fallback,
        ...(args.skipAutoPlacement === true
          ? { skipAutoPlacement: true }
          : {}),
      });
      console.warn("ANTHROPIC_API_KEY not set; used local AI analysis fallback");
      return;
    }

    const meta = await ctx.runQuery(internal.documents.getDocumentForAiAnalysis, {
      documentId: args.documentId,
    });
    if (!meta) {
      console.warn("analyzeDocument: document not found");
      return;
    }

    const fullText =
      meta.extractedFullText.trim().length > 0
        ? meta.extractedFullText
        : args.fullText;
    const pageTexts: string[] =
      meta.extractedPageTexts.length > 0
        ? meta.extractedPageTexts
        : args.pageTexts;

    const model =
      process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";

    const client = new Anthropic({ apiKey });

    const hasExistingSuggestions =
      (meta.aiAnalysis?.suggestedFields?.length ?? 0) > 0;
    const useVision =
      args.forceReanalyze === true || !hasExistingSuggestions;

    let cachedVisionImages: string[] | null = null;

    if (useVision) {
      const visionResult = await ctx.runAction(
        internal.aiVision.renderPdfPagesToPngBase64,
        { storageId: meta.storageId },
      );
      if (visionResult.ok && visionResult.imagesBase64.length > 0) {
        cachedVisionImages = visionResult.imagesBase64;
      } else {
        console.warn(
          "[analyzeDocument] Vision unavailable; falling back to text-only:",
          visionResult.ok ? "empty" : visionResult.error,
        );
      }
    }

    const pageHint =
      pageTexts.length > 0
        ? `\n\nPage excerpts (0-indexed):\n${pageTexts
            .map(
              (t: string, i: number) =>
                `--- page ${i} ---\n${t.slice(0, 6000)}`,
            )
            .join("\n")
            .slice(0, 40_000)}`
        : "";

    const systemPrompt = `You are analyzing a document that will be sent for digital signature. ${ANALYSIS_JSON_SCHEMA}

When images are provided, align coordinates with visible lines and labels on each page image. When images are not provided, infer approximate positions from text context only and use lower confidence for signature fields where uncertain; still emit riskItems when textual analysis reveals unfair clauses (omit risk locations if you cannot infer boxes). Be concise on reasoning.`;

    let response: Anthropic.Messages.Message;

    try {
      if (cachedVisionImages !== null && cachedVisionImages.length > 0) {
        const blocks: Anthropic.Messages.ContentBlockParam[] = [];
        const imgs = cachedVisionImages;
        const n = imgs.length;
        for (let i = 0; i < n; i++) {
          const b64 = imgs[i];
          const excerpt = pageTexts[i]?.slice(0, 8000) ?? "";
          blocks.push({
            type: "image",
            source: {
              type: "base64",
              media_type: "image/png",
              data: b64,
            },
          });
          blocks.push({
            type: "text",
            text: `Page ${i} (0-indexed) — extracted text excerpt:\n${excerpt}`,
          });
        }
        if (pageTexts.length > imgs.length) {
          blocks.push({
            type: "text",
            text: `Additional page text (pages beyond rendered images):\n${pageTexts
              .slice(imgs.length)
              .map(
                (t: string, j: number) =>
                  `--- page ${j + imgs.length} ---\n${t.slice(0, 6000)}`,
              )
              .join("\n")}`,
          });
        }
        blocks.push({
          type: "text",
          text: `Full document text:\n${fullText.slice(0, MAX_FULL_TEXT)}`,
        });

        response = await client.messages.create({
          model,
          max_tokens: 6000,
          system: systemPrompt,
          messages: [{ role: "user", content: blocks }],
        });
      } else {
        const userPrompt = `Analyze this document.${pageHint}\n\nFull text:\n${fullText.slice(0, MAX_FULL_TEXT)}`;
        response = await client.messages.create({
          model,
          max_tokens: 6000,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });
      }
    } catch (e) {
      console.error("Anthropic request failed:", e);
      if (cachedVisionImages !== null) {
        console.warn("[analyzeDocument] Retrying text-only after multimodal failure");
        try {
          const userPrompt = `Analyze this document.${pageHint}\n\nFull text:\n${fullText.slice(0, MAX_FULL_TEXT)}`;
          response = await client.messages.create({
            model,
            max_tokens: 6000,
            system: systemPrompt,
            messages: [{ role: "user", content: userPrompt }],
          });
        } catch (e2) {
          console.error("Anthropic text-only retry failed:", e2);
          return;
        }
      } else {
        return;
      }
    }

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      console.error("Anthropic response missing text block");
      return;
    }

    let analysisRaw: Record<string, unknown>;
    try {
      analysisRaw = extractJsonObject(textBlock.text);
    } catch (e) {
      console.error("Failed to parse AI analysis:", e);
      return;
    }

    let normalized;
    try {
      normalized = normalizeAnalysis(analysisRaw);
    } catch (e) {
      console.error("Failed to normalize AI analysis:", e);
      return;
    }

    await ctx.runMutation(internal.documents.setAIAnalysis, {
      id: args.documentId,
      aiAnalysis: normalized,
      ...(args.skipAutoPlacement === true
        ? { skipAutoPlacement: true }
        : {}),
    });
  },
});
