"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";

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

const FIELD_TYPES = [
  "signature",
  "initial",
  "date",
  "text",
  "checkbox",
  "radio",
  "dropdown",
  "attachment",
  "formula",
  "payment",
] as const;

type ParsedFieldAction = {
  type: "add_field" | "delete_field" | "move_field" | "assign_recipient";
  payload: Record<string, unknown>;
};

type FieldCommandContext = {
  title: string;
  pageCount: number;
  pageTexts: string[];
  recipients: Array<{
    id: string;
    name: string;
    email: string;
    order: number;
  }>;
  fields: Array<{
    id: string;
    type: string;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    recipientId?: string;
  }>;
};

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 10;
  return Math.max(0, Math.min(100, n));
}

function normalizePayload(
  type: string,
  raw: unknown,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  if (type === "add_field") {
    const fieldType = o.fieldType ?? o.type;
    const ft =
      typeof fieldType === "string"
        ? FIELD_TYPES.find((t) => t === fieldType.trim().toLowerCase())
        : undefined;
    if (!ft) return null;
    const page =
      typeof o.page === "number"
        ? Math.max(1, Math.floor(o.page))
        : typeof o.pdfPage === "number"
          ? Math.max(1, Math.floor(o.pdfPage))
          : 1;
    const recipientId =
      typeof o.recipientId === "string" ? o.recipientId.trim() : undefined;
    const x = clampPct(typeof o.x === "number" ? o.x : 50);
    const y = clampPct(typeof o.y === "number" ? o.y : 45);
    const width = clampPct(typeof o.width === "number" ? o.width : 25);
    const height = clampPct(typeof o.height === "number" ? o.height : 8);
    const required =
      typeof o.required === "boolean" ? o.required : true;
    const autoFillToday =
      typeof o.autoFillToday === "boolean" ? o.autoFillToday : undefined;
    return {
      fieldType: ft,
      page,
      recipientId: recipientId && recipientId.length > 0 ? recipientId : undefined,
      x,
      y,
      width,
      height,
      required,
      ...(autoFillToday !== undefined ? { autoFillToday } : {}),
    };
  }

  if (type === "delete_field") {
    const fieldId =
      typeof o.fieldId === "string"
        ? o.fieldId.trim()
        : typeof o.id === "string"
          ? o.id.trim()
          : "";
    if (!fieldId) return null;
    return { fieldId };
  }

  if (type === "move_field") {
    const fieldId =
      typeof o.fieldId === "string" ? o.fieldId.trim() : "";
    if (!fieldId) return null;
    const page =
      typeof o.page === "number"
        ? Math.max(1, Math.floor(o.page))
        : undefined;
    const patch: Record<string, unknown> = { fieldId };
    if (typeof o.x === "number") patch.x = clampPct(o.x);
    if (typeof o.y === "number") patch.y = clampPct(o.y);
    if (typeof o.width === "number") patch.width = clampPct(o.width);
    if (typeof o.height === "number") patch.height = clampPct(o.height);
    if (page !== undefined) patch.page = page;
    if (Object.keys(patch).length <= 1) return null;
    return patch;
  }

  if (type === "assign_recipient") {
    const fieldId =
      typeof o.fieldId === "string" ? o.fieldId.trim() : "";
    const recipientId =
      typeof o.recipientId === "string" ? o.recipientId.trim() : "";
    if (!fieldId || !recipientId) return null;
    return { fieldId, recipientId };
  }

  return null;
}

const SCHEMA = `Return ONLY valid JSON:
{
  "actions": Array<{
    "type": "add_field" | "delete_field" | "move_field" | "assign_recipient",
    "payload": object
  }>,
  "summary": string (short user-facing description of what will happen),
  "confidence": number between 0 and 1
}

Rules:
- Use recipientId values EXACTLY from the recipients list (Convex id strings).
- Use fieldId values EXACTLY from the existing fields list when deleting, moving, or reassigning.
- add_field payload: { fieldType, page (1-based PDF page number), x, y, width, height as percent 0-100 of page, recipientId optional, required optional boolean, autoFillToday optional for date fields }
- delete_field payload: { fieldId }
- move_field payload: { fieldId, page?, x?, y?, width?, height? } — include only fields that change
- assign_recipient payload: { fieldId, recipientId }
- For commands like "delete all signature fields", emit one delete_field per matching field id.
- If the command is ambiguous, harmful, or unrelated to fields, return actions: [] and explain in summary.
`;

export const parseFieldCommand = action({
  args: {
    documentId: v.id("documents"),
    command: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    actions: ParsedFieldAction[];
    summary: string;
    confidence: number;
  }> => {
    const email = (await requireUserEmail(ctx)).trim();
    const commandText = args.command.trim();
    if (commandText.length < 2) {
      return {
        actions: [] as Array<{
          type: "add_field" | "delete_field" | "move_field" | "assign_recipient";
          payload: Record<string, unknown>;
        }>,
        summary: "Enter a command describing what to change.",
        confidence: 0,
      };
    }

    const meta = (await ctx.runQuery(
      internal.documents.getEditorFieldCommandContext,
      {
        documentId: args.documentId,
        createdByEmail: email,
      },
    )) as FieldCommandContext | null;

    if (!meta) {
      throw new Error("Document not found or commands are only available on your drafts.");
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const lower = commandText.toLowerCase();
      const firstRecipientId = meta.recipients[0]?.id;
      const actions: ParsedFieldAction[] = [];

      const wantsDelete = /\b(delete|remove)\b/.test(lower);
      const targetType = FIELD_TYPES.find((t) => lower.includes(t.replace("_", " ")));
      if (wantsDelete && targetType) {
        for (const f of meta.fields) {
          if (f.type === targetType) {
            actions.push({ type: "delete_field", payload: { fieldId: f.id } });
          }
        }
        return {
          actions,
          summary:
            actions.length > 0
              ? `Remove ${actions.length} ${targetType} field${actions.length === 1 ? "" : "s"}.`
              : `No ${targetType} fields found to remove.`,
          confidence: actions.length > 0 ? 0.75 : 0.35,
        };
      }

      const addType =
        FIELD_TYPES.find((t) => lower.includes(t.replace("_", " "))) ??
        (lower.includes("sign") ? "signature" : undefined);
      if (/\b(add|place|insert|create)\b/.test(lower) && addType) {
        actions.push({
          type: "add_field",
          payload: {
            fieldType: addType,
            page: 1,
            recipientId: firstRecipientId,
            x: addType === "date" ? 62 : 56,
            y: addType === "date" ? 86 : 76,
            width: addType === "date" ? 20 : 30,
            height: addType === "date" ? 5 : 8,
            required: true,
            ...(addType === "date" ? { autoFillToday: true } : {}),
          },
        });
        return {
          actions,
          summary: `Add a ${addType} field${firstRecipientId ? " for the first recipient" : ""}.`,
          confidence: 0.6,
        };
      }

      return {
        actions,
        summary:
          "I can handle simple local commands like add signature, add date, or delete text fields. Configure the AI provider for more complex natural language edits.",
        confidence: 0.25,
      };
    }

    let pagesBlock = "";
    for (let i = 0; i < meta.pageTexts.length; i++) {
      const chunk = `\n--- PDF page ${i + 1} (use this page number for placement) ---\n${meta.pageTexts[i]}\n`;
      if (pagesBlock.length + chunk.length > 48_000) break;
      pagesBlock += chunk;
    }

    const userPayload = {
      documentTitle: meta.title,
      pageCount: meta.pageCount,
      command: commandText,
      recipients: meta.recipients,
      existingFields: meta.fields,
      pageTextExcerpts: pagesBlock || "(no extracted text — guess positions near center)",
    };

    const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";
    const client = new Anthropic({ apiKey });

    const systemPrompt = `You receive a natural language command from a document creator. Given the document's recipients (with names and ids), the field types available (${FIELD_TYPES.join(", ")}), and the page texts (per-page text excerpts with rough positions), parse the command into a structured action list. Return JSON only. If the command is ambiguous or you cannot identify a target, return an empty actions array with a clarifying summary.

${SCHEMA}`;

    let textOut: string;
    try {
      const response = await client.messages.create({
        model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [
          {
            role: "user",
            content: JSON.stringify(userPayload),
          },
        ],
      });
      const block = response.content.find((b) => b.type === "text");
      if (!block || block.type !== "text") {
        throw new Error("Empty AI response");
      }
      textOut = block.text;
    } catch (e) {
      console.error("[parseFieldCommand]", e);
      throw new Error(
        e instanceof Error ? e.message : "Failed to parse command",
      );
    }

    let raw: Record<string, unknown>;
    try {
      raw = extractJsonObject(textOut);
    } catch {
      return {
        actions: [],
        summary:
          "Could not read the assistant response. Try rephrasing your command.",
        confidence: 0,
      };
    }

    const summary =
      typeof raw.summary === "string"
        ? raw.summary.trim()
        : "Command processed.";
    let confidence = 0.7;
    if (typeof raw.confidence === "number" && Number.isFinite(raw.confidence)) {
      confidence = Math.max(0, Math.min(1, raw.confidence));
    }

    const rawActions = Array.isArray(raw.actions) ? raw.actions : [];
    const actions: ParsedFieldAction[] = [];

    for (const row of rawActions) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const t = r.type;
      const typ =
        t === "add_field" ||
        t === "delete_field" ||
        t === "move_field" ||
        t === "assign_recipient"
          ? t
          : null;
      if (!typ) continue;
      const payloadRaw = r.payload !== undefined ? r.payload : r;
      const payload = normalizePayload(typ, payloadRaw);
      if (!payload) continue;
      actions.push({ type: typ, payload });
    }

    return { actions, summary, confidence };
  },
});
