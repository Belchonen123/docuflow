import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  formatSigningStampServer,
  validateFieldValue,
} from "./lib/fieldValidation";
import { evaluateCondition } from "./lib/conditions";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  action,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import {
  fieldConditionOrNullValidator,
  fieldConditionValidator,
  fieldOptionRowValidator,
  fieldPaymentSpecValidator,
  fieldValidationValidator,
} from "./validators";
import { requireUserEmail } from "./lib/requireAuth";
import {
  copyTemplateRoutingRulesToDocument,
  evaluateRules,
  templateFieldKey,
} from "./routingEngine";
import { DEFAULT_REMINDER_SCHEDULE } from "./reminders";
import {
  buildSubstitutionMap,
  substitute,
  type TemplateVariableSpec,
} from "./lib/variableSubstitution";
import { remapFieldBox, validatePageMap } from "./lib/pageRemap";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUserEmail(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const createDocument = mutation({
  args: {
    title: v.string(),
    originalFilename: v.string(),
    storageId: v.id("_storage"),
    documentHash: v.string(),
    pageCount: v.number(),
    expiresInDays: v.optional(v.number()),
    extractedFullText: v.optional(v.string()),
    extractedPageTexts: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const creatorEmail = await requireUserEmail(ctx);
    const expiresInDays = args.expiresInDays ?? 30;
    const expiresAt = Date.now() + expiresInDays * 86400000;
    const extracted = args.extractedFullText?.trim() ?? "";
    const documentId = await ctx.db.insert("documents", {
      title: args.title,
      originalFilename: args.originalFilename,
      storageId: args.storageId,
      status: "draft",
      createdBy: creatorEmail,
      expiresAt,
      documentHash: args.documentHash,
      pageCount: args.pageCount,
      signingMode: "sequential",
      reminderSchedule: DEFAULT_REMINDER_SCHEDULE,
      ...(args.extractedFullText !== undefined
        ? { extractedFullText: args.extractedFullText }
        : {}),
      ...(args.extractedPageTexts !== undefined
        ? { extractedPageTexts: args.extractedPageTexts }
        : {}),
      ...(extracted.length > 0 ? { aiAnalysisPending: true } : {}),
    });
    await ctx.db.insert("auditLog", {
      documentId,
      event: "document.created",
      timestamp: Date.now(),
    });

    if (extracted.length > 0) {
      await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
        documentId,
        fullText: extracted,
        pageTexts: args.extractedPageTexts ?? [],
      });
    }

    return documentId;
  },
});

/**
 * Replace a draft's PDF with one edited in the browser (Edit PDF step).
 *
 * Only drafts: once a document is sent, signers have seen its pages and the server refuses.
 * Placed fields follow their pages through `pageMap` (see lib/pageRemap); a field on a deleted
 * page is removed. The previous file stays in storage and is named in the audit entry.
 */
export const replaceDraftPdf = mutation({
  args: {
    documentId: v.id("documents"),
    storageId: v.id("_storage"),
    documentHash: v.string(),
    extractedFullText: v.string(),
    extractedPageTexts: v.array(v.string()),
    pageMap: v.array(
      v.object({ from: v.union(v.number(), v.null()), rot: v.number() }),
    ),
  },
  handler: async (ctx, args) => {
    const creatorEmail = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== creatorEmail) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error(
        "This document has already been sent, so its pages can no longer be edited.",
      );
    }
    if (!/^[0-9a-f]{64}$/.test(args.documentHash)) {
      throw new Error("Invalid document hash");
    }
    const file = await ctx.db.system.get(args.storageId);
    if (!file || file.size < 5) {
      throw new Error("The edited PDF was not uploaded.");
    }
    validatePageMap(args.pageMap, doc.pageCount ?? Number.MAX_SAFE_INTEGER);

    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    const removed = new Set<Id<"signatureFields">>();
    let fieldsMoved = 0;
    for (const field of fields) {
      const next = remapFieldBox(field, args.pageMap);
      if (!next) {
        removed.add(field._id);
        continue;
      }
      if (
        next.page !== field.page ||
        next.x !== field.x ||
        next.y !== field.y ||
        next.width !== field.width ||
        next.height !== field.height
      ) {
        await ctx.db.patch(field._id, {
          page: next.page,
          x: clampPct(next.x),
          y: clampPct(next.y),
          width: clampPct(next.width),
          height: clampPct(next.height),
        });
        fieldsMoved += 1;
      }
    }
    for (const field of fields) {
      if (removed.has(field._id)) {
        await ctx.db.delete(field._id);
      } else if (
        field.condition &&
        removed.has(field.condition.dependsOnFieldId as Id<"signatureFields">)
      ) {
        await ctx.db.patch(field._id, { condition: undefined });
      }
    }

    await ctx.db.patch(args.documentId, {
      storageId: args.storageId,
      pageCount: args.pageMap.length,
      extractedFullText: args.extractedFullText,
      extractedPageTexts: args.extractedPageTexts,
      documentHash: args.documentHash,
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.pdf_edited",
      timestamp: Date.now(),
      metadata: {
        previousStorageId: doc.storageId,
        previousDocumentHash: doc.documentHash,
        pageCount: args.pageMap.length,
        fieldsMoved,
        fieldsRemoved: removed.size,
      },
    });

    return { fieldsMoved, fieldsRemoved: removed.size };
  },
});

/** Stable dummy inbox domain until creator assigns real recipient emails in the editor. */
function placeholderDraftRecipientEmail(orderIndex: number): string {
  const suffix =
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `draft-pending.${orderIndex}.${suffix}@placeholder.invalid`;
}

function randomRecipientAccessToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export const createDocumentFromDraft = mutation({
  args: {
    title: v.string(),
    originalFilename: v.string(),
    storageId: v.id("_storage"),
    documentHash: v.string(),
    pageCount: v.number(),
    extractedFullText: v.string(),
    extractedPageTexts: v.optional(v.array(v.string())),
    /** Latest edited document body from the draft UI (plain/HTML-ish); length logged only. */
    generatedText: v.string(),
    parties: v.array(
      v.object({
        name: v.string(),
        role: v.string(),
      }),
    ),
    auditMeta: v.object({
      documentType: v.string(),
      descriptionLength: v.number(),
      jurisdiction: v.optional(v.string()),
      tone: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    const creatorEmail = (await requireUserEmail(ctx)).trim();
    const expiresInDays = 30;
    const expiresAt = Date.now() + expiresInDays * 86400000;

    const extracted = args.extractedFullText?.trim() ?? "";
    const pages = args.extractedPageTexts ?? [];

    const documentId = await ctx.db.insert("documents", {
      title: args.title.trim(),
      originalFilename: args.originalFilename.trim(),
      storageId: args.storageId,
      status: "draft",
      createdBy: creatorEmail,
      expiresAt,
      documentHash: args.documentHash,
      pageCount: args.pageCount,
      signingMode: "sequential",
      reminderSchedule: DEFAULT_REMINDER_SCHEDULE,
      ...(extracted.length > 0 ? { extractedFullText: args.extractedFullText } : {}),
      ...(pages.length > 0 ? { extractedPageTexts: pages } : {}),
      ...(extracted.length > 0 ? { aiAnalysisPending: true } : {}),
    });

    await ctx.db.insert("auditLog", {
      documentId,
      event: "document.created",
      timestamp: Date.now(),
    });

    await ctx.db.insert("auditLog", {
      documentId,
      event: "document.created_via_ai_draft",
      timestamp: Date.now(),
      metadata: {
        documentType: args.auditMeta.documentType,
        descriptionLength: args.auditMeta.descriptionLength,
        jurisdiction: args.auditMeta.jurisdiction,
        tone: args.auditMeta.tone,
        generatedTextLength: args.generatedText.length,
      },
    });

    const partyRows = args.parties.filter((p) => p.name.trim().length > 0);
    if (partyRows.length === 0) {
      throw new Error("At least one party with a name is required");
    }

    for (let i = 0; i < partyRows.length; i++) {
      const p = partyRows[i];
      const role = p.role.trim();
      const baseName = p.name.trim() || `Party ${i + 1}`;
      const displayName = role ? `${baseName} (${role})` : baseName;

      const recipientId = await ctx.db.insert("recipients", {
        documentId,
        name: displayName,
        email: placeholderDraftRecipientEmail(i),
        order: i,
        accessToken: randomRecipientAccessToken(),
        status: "pending",
      });

      await ctx.db.insert("auditLog", {
        documentId,
        recipientId,
        event: "recipient.added",
        timestamp: Date.now(),
      });
    }

    if (extracted.length > 0) {
      await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
        documentId,
        fullText: extracted,
        pageTexts: pages.length > 0 ? pages : [extracted],
      });
    }

    return documentId;
  },
});

function mapAiStringToFieldType(
  raw: string,
): "signature" | "initial" | "date" | "text" {
  const t = raw.toLowerCase().trim();
  if (t === "initial") return "initial";
  if (t === "date") return "date";
  if (t === "text") return "text";
  return "signature";
}

function aiAutoRequiredForFieldType(
  ft: "signature" | "initial" | "date" | "text",
): boolean {
  return ft !== "text";
}

const aiSuggestedFieldBaseValidator = v.object({
  type: v.string(),
  page: v.number(),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  label: v.string(),
  reasoning: v.string(),
  confidence: v.number(),
  autoAppliedFieldId: v.optional(v.id("signatureFields")),
});

const aiRiskItemValidator = v.object({
  clauseTitle: v.string(),
  severity: v.union(
    v.literal("low"),
    v.literal("medium"),
    v.literal("high"),
  ),
  description: v.string(),
  mitigation: v.optional(v.string()),
  location: v.optional(
    v.object({
      page: v.number(),
      x: v.number(),
      y: v.number(),
      width: v.number(),
      height: v.number(),
    }),
  ),
});

const aiAnalysisValidator = v.object({
  documentType: v.string(),
  summary: v.string(),
  suggestedFields: v.array(aiSuggestedFieldBaseValidator),
  keyTerms: v.array(v.string()),
  riskItems: v.array(aiRiskItemValidator),
  risks: v.optional(v.array(v.string())),
  clauseLocations: v.optional(
    v.array(
      v.object({
        term: v.string(),
        excerpt: v.string(),
      }),
    ),
  ),
});

export const setAIAnalysis = internalMutation({
  args: {
    id: v.id("documents"),
    aiAnalysis: aiAnalysisValidator,
    skipAutoPlacement: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.id);
    if (!doc) {
      throw new Error("Document not found");
    }

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.id))
      .collect();
    recipients.sort((a, b) => a.order - b.order);
    const firstRecipientId = recipients[0]?._id;

    const pageCount = Math.max(1, doc.pageCount ?? 1);

    const nextSuggested: Array<{
      type: string;
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
      label: string;
      reasoning: string;
      confidence: number;
      autoAppliedFieldId?: Id<"signatureFields">;
    }> = [];

    const skipAuto = args.skipAutoPlacement === true;

    for (const sf of args.aiAnalysis.suggestedFields) {
      let autoAppliedFieldId = sf.autoAppliedFieldId;
      const confidence = sf.confidence ?? 0;

      const ft = mapAiStringToFieldType(sf.type);
      const canAuto =
        !skipAuto && confidence >= 0.85 && autoAppliedFieldId === undefined;

      if (canAuto) {
        const pdfPage = Math.min(
          Math.max(1, Math.floor(sf.page) + 1),
          pageCount,
        );
        const required = aiAutoRequiredForFieldType(ft);

        const fieldId = await ctx.db.insert("signatureFields", {
          documentId: args.id,
          ...(firstRecipientId ? { recipientId: firstRecipientId } : {}),
          type: ft,
          page: pdfPage,
          x: clampPct(sf.x),
          y: clampPct(sf.y),
          width: clampPct(sf.width),
          height: clampPct(sf.height),
          required,
        });
        autoAppliedFieldId = fieldId;
      }

      nextSuggested.push({
        type: sf.type,
        page: sf.page,
        x: sf.x,
        y: sf.y,
        width: sf.width,
        height: sf.height,
        label: sf.label,
        reasoning: sf.reasoning,
        confidence,
        ...(autoAppliedFieldId !== undefined
          ? { autoAppliedFieldId }
          : {}),
      });
    }

    await ctx.db.patch(args.id, {
      aiAnalysis: {
        ...args.aiAnalysis,
        suggestedFields: nextSuggested,
      },
      aiAnalysisPending: false,
    });
  },
});

export const logAiInferenceDismissed = mutation({
  args: {
    documentId: v.id("documents"),
    fieldId: v.id("signatureFields"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    const field = await ctx.db.get(args.fieldId);
    if (!field || field.documentId !== args.documentId) {
      throw new Error("Field not found");
    }
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "ai.inference_dismissed",
      timestamp: Date.now(),
      metadata: { fieldId: args.fieldId },
    });
  },
});

export const getDocumentForAiAnalysis = internalQuery({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    return {
      storageId: doc.storageId,
      pageCount: doc.pageCount ?? 1,
      extractedFullText: doc.extractedFullText ?? "",
      extractedPageTexts: doc.extractedPageTexts ?? [],
      aiAnalysis: doc.aiAnalysis ?? null,
    };
  },
});

/** Single-page text + storage for manual field-type inference (no multi-page payload). */
export const getDocumentForFieldInference = internalQuery({
  args: {
    documentId: v.id("documents"),
    page: v.number(),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      return { ok: false as const, reason: "not_found" };
    }
    if (doc.createdBy.trim() !== args.createdByEmail.trim()) {
      return { ok: false as const, reason: "unauthorized" };
    }
    if (doc.status !== "draft") {
      return { ok: false as const, reason: "not_draft" };
    }
    const pageCount = doc.pageCount ?? 1;
    const page = Math.min(Math.max(1, Math.floor(args.page)), pageCount);
    const texts = doc.extractedPageTexts ?? [];
    const pageText =
      texts.length >= page ? (texts[page - 1] ?? "").trim() : "";
    return {
      ok: true as const,
      storageId: doc.storageId,
      page,
      pageText,
    };
  },
});

export const scheduleAiReanalyze = mutation({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }
    const extracted = doc.extractedFullText?.trim() ?? "";
    if (!extracted) {
      throw new Error(
        "No stored extracted text for this document. Re-upload the PDF to enable analysis.",
      );
    }
    const pages =
      doc.extractedPageTexts && doc.extractedPageTexts.length > 0
        ? doc.extractedPageTexts
        : [extracted];
    await ctx.db.patch(args.documentId, { aiAnalysisPending: true });
    await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
      documentId: args.documentId,
      fullText: extracted,
      pageTexts: pages,
      forceReanalyze: true,
    });
  },
});

export const dismissRiskClause = mutation({
  args: {
    documentId: v.id("documents"),
    clauseTitle: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    const title = args.clauseTitle.trim();
    if (!title) {
      throw new Error("clauseTitle required");
    }
    const prev = doc.dismissedRiskClauses ?? [];
    if (prev.includes(title)) {
      return;
    }
    await ctx.db.patch(args.documentId, {
      dismissedRiskClauses: [...prev, title],
    });
  },
});

export const rejectAiAutoAppliedField = mutation({
  args: {
    documentId: v.id("documents"),
    suggestionIndex: v.number(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc?.aiAnalysis) {
      throw new Error("No AI analysis");
    }
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }
    const list = doc.aiAnalysis.suggestedFields;
    const sf = list[args.suggestionIndex];
    if (!sf?.autoAppliedFieldId) {
      throw new Error("Nothing to reject at this index");
    }
    await ctx.db.delete(sf.autoAppliedFieldId);
    const next = list.map((s, i) => {
      if (i !== args.suggestionIndex) return s;
      const { autoAppliedFieldId: _a, ...rest } = s;
      return rest;
    });
    await ctx.db.patch(args.documentId, {
      aiAnalysis: { ...doc.aiAnalysis, suggestedFields: next },
    });
  },
});

export const getDocument = query({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    const document = await ctx.db.get(args.id);
    if (!document) {
      return null;
    }
    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.id))
      .collect();
    recipients.sort((a, b) => a.order - b.order);
    const signatureFields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) => q.eq("documentId", args.id))
      .collect();
    return { document, recipients, signatureFields };
  },
});

export const getDocumentPdfUrl = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      return null;
    }
    return await ctx.storage.getUrl(doc.storageId);
  },
});

export const getDocumentPreviewUrl = query({
  args: {
    documentId: v.id("documents"),
    token: v.string(),
    variant: v.optional(v.union(v.literal("current"), v.literal("signed"))),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    const viewer = args.token.trim().toLowerCase();
    if (!viewer || doc.createdBy.trim().toLowerCase() !== viewer) {
      return null;
    }

    const variant = args.variant ?? "current";
    const storageTarget =
      variant === "signed" && doc.status === "completed" && doc.signedStorageId
        ? doc.signedStorageId
        : doc.storageId;

    return await ctx.storage.getUrl(storageTarget);
  },
});

export const getDocumentByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) {
      return { error: "invalid_token" as const };
    }
    if (recipient.status === "skipped") {
      return { error: "skipped" as const, documentId: recipient.documentId };
    }
    if (recipient.status === "signed") {
      return {
        error: "already_signed" as const,
        documentId: recipient.documentId,
      };
    }
    if (recipient.status === "declined") {
      return { error: "declined" as const, documentId: recipient.documentId };
    }

    const document = await ctx.db.get(recipient.documentId);
    if (!document) {
      return { error: "invalid_token" as const, documentId: recipient.documentId };
    }

    if (document.status === "voided") {
      return { error: "voided" as const, documentId: document._id };
    }
    if (
      document.expiresAt !== undefined &&
      Date.now() > document.expiresAt
    ) {
      return { error: "expired" as const, documentId: document._id };
    }

    const allFields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) =>
        q.eq("documentId", recipient.documentId),
      )
      .collect();
    const fields = allFields.filter(
      (f) => f.recipientId === recipient._id,
    );

    const pdfUrl = await ctx.storage.getUrl(document.storageId);

    const vm = recipient.verificationMethod ?? "none";
    const verified = recipient.verifiedAt !== undefined;
    const locked =
      recipient.verificationLocked === true &&
      !verified &&
      (vm === "sms" || vm === "kba");

    function maskPhoneForSigner(phone: string): string {
      const digits = phone.replace(/\D/g, "");
      const last = digits.slice(-4).padStart(4, "0");
      return `***-***-${last}`;
    }

    const attempts = recipient.verificationAttempts ?? 0;
    const attemptsRemaining = Math.max(0, 5 - attempts);

    const identityVerification =
      vm === "none"
        ? {
            needsVerification: false,
            locked: false,
            method: "none" as const,
            attemptsRemaining: 5,
          }
        : {
            needsVerification: !verified && !locked,
            locked,
            method: vm,
            attemptsRemaining,
            ...(vm === "sms" && recipient.phone
              ? { maskedPhone: maskPhoneForSigner(recipient.phone) }
              : {}),
            ...(vm === "kba" && recipient.verificationKbaQuestion
              ? { question: recipient.verificationKbaQuestion }
              : {}),
          };

    return {
      recipient,
      document,
      fields,
      documentFields: allFields,
      pdfUrl,
      identityVerification,
    };
  },
});

/** Lightweight connectivity check for signing UI (periodic ping). */
export const signingSessionPing = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) return { ok: false as const, reason: "invalid" as const };
    if (recipient.status === "signed" || recipient.status === "declined" || recipient.status === "skipped") {
      return { ok: false as const, reason: "closed" as const };
    }

    const document = await ctx.db.get(recipient.documentId);
    if (!document) return { ok: false as const, reason: "invalid" as const };
    if (document.status === "voided") {
      return { ok: false as const, reason: "voided" as const };
    }
    if (
      document.expiresAt !== undefined &&
      Date.now() > document.expiresAt
    ) {
      return { ok: false as const, reason: "expired" as const };
    }

    return { ok: true as const };
  },
});

export const declineSigning = mutation({
  args: {
    token: v.string(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const trimmed = args.reason.trim();
    if (trimmed.length < 10) {
      throw new Error("reason_too_short");
    }

    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) {
      throw new Error("invalid_token");
    }
    if (recipient.status === "signed") {
      throw new Error("already_signed");
    }
    if (recipient.status === "declined") {
      throw new Error("already_declined");
    }

    const document = await ctx.db.get(recipient.documentId);
    if (!document) {
      throw new Error("invalid_document");
    }
    if (document.status === "voided") {
      throw new Error("voided");
    }
    if (
      document.expiresAt !== undefined &&
      Date.now() > document.expiresAt
    ) {
      throw new Error("expired");
    }

    const now = Date.now();

    await ctx.db.patch(recipient._id, {
      status: "declined",
      declineReason: trimmed,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "recipient.declined",
      timestamp: now,
      metadata: { reason: trimmed },
    });

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) =>
        q.eq("documentId", recipient.documentId),
      )
      .collect();

    const allDeclined =
      recipients.length > 0 &&
      recipients.every((r) => r.status === "declined");

    if (allDeclined) {
      await ctx.db.patch(document._id, { status: "voided" });
      await ctx.db.insert("auditLog", {
        documentId: document._id,
        recipientId: undefined,
        event: "document.voided",
        timestamp: Date.now(),
        metadata: { reason: "all_recipients_declined" },
      });
    }

    return { ok: true as const };
  },
});

export const recordView = mutation({
  args: { token: v.string(), userAgent: v.string() },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) return;

    if (recipient.status === "notified") {
      await ctx.db.patch(recipient._id, {
        status: "viewed",
        viewedAt: Date.now(),
        userAgent: args.userAgent,
      });
      await ctx.db.insert("auditLog", {
        documentId: recipient.documentId,
        recipientId: recipient._id,
        event: "recipient.viewed",
        timestamp: Date.now(),
        userAgent: args.userAgent,
      });
    }
  },
});

export const submitAttachmentForField = mutation({
  args: {
    token: v.string(),
    fieldId: v.id("signatureFields"),
    storageId: v.id("_storage"),
    filename: v.string(),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) {
      throw new Error("invalid_token");
    }
    if (recipient.status !== "viewed" && recipient.status !== "notified") {
      throw new Error("invalid_status");
    }

    const field = await ctx.db.get(args.fieldId);
    if (!field || field.recipientId !== recipient._id) {
      throw new Error("invalid_field");
    }
    if (field.type !== "attachment") {
      throw new Error("invalid_field_type");
    }

    const meta = await ctx.storage.getMetadata(args.storageId);
    if (!meta) {
      throw new Error("attachment_not_found");
    }

    const maxMb = field.attachmentMaxMb ?? 10;
    if (meta.size > maxMb * 1024 * 1024) {
      throw new Error("attachment_too_large");
    }

    const accept = field.attachmentMimeAccept?.trim();
    const ct = (meta.contentType ?? "").toLowerCase();
    const lowerName = args.filename.trim().toLowerCase();
    if (accept && accept !== "*" && accept.length > 0) {
      const parts = accept
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);
      const ok = parts.some((p) => {
        if (p === "*/*") return true;
        if (p.endsWith("/*")) return ct.startsWith(p.slice(0, -1));
        if (p.startsWith(".")) return lowerName.endsWith(p);
        return ct === p;
      });
      if (!ok && ct) {
        throw new Error("attachment_type_not_allowed");
      }
    }

    const safeName = args.filename.trim().slice(0, 512) || "attachment";
    const payload = JSON.stringify({
      storageId: args.storageId,
      filename: safeName,
    });

    await ctx.db.patch(args.fieldId, {
      attachmentStorageId: args.storageId,
      attachmentFilename: safeName,
      value: payload,
    });
  },
});

export const acknowledgeSignatureConsent = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token.trim()))
      .unique();

    if (!recipient) {
      throw new Error("invalid_token");
    }

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "signature.consent_acknowledged",
      timestamp: Date.now(),
      metadata: { source: "signature_input" },
    });
  },
});

export const submitSignature = mutation({
  args: {
    token: v.string(),
    fieldValues: v.array(
      v.object({
        fieldId: v.id("signatureFields"),
        value: v.string(),
      }),
    ),
    userAgent: v.string(),
    confirmedName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();

    if (!recipient) {
      throw new Error("invalid_token");
    }
    if (recipient.status !== "viewed" && recipient.status !== "notified") {
      throw new Error("invalid_status");
    }

    const document = await ctx.db.get(recipient.documentId);
    if (!document) {
      throw new Error("invalid_document");
    }
    if (document.status === "voided") {
      throw new Error("voided");
    }
    if (
      document.expiresAt !== undefined &&
      Date.now() > document.expiresAt
    ) {
      throw new Error("expired");
    }
    if (document.status === "draft") {
      throw new Error("invalid_document");
    }

    const vm = recipient.verificationMethod ?? "none";
    if (vm === "sms" || vm === "kba") {
      if (!recipient.verifiedAt) {
        if (recipient.verificationLocked === true) {
          throw new Error("verification_locked");
        }
        throw new Error("verification_required");
      }
    }

    const recipientFields = await ctx.db
      .query("signatureFields")
      .withIndex("by_recipient", (q) =>
        q.eq("recipientId", recipient._id),
      )
      .collect();

    const documentFields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) =>
        q.eq("documentId", recipient.documentId),
      )
      .collect();

    const valueMap: Record<string, string | undefined> = {};
    for (const fv of args.fieldValues) {
      valueMap[fv.fieldId as string] = fv.value;
    }
    for (const f of documentFields) {
      const id = f._id as string;
      if (valueMap[id] === undefined && f.value !== undefined) {
        valueMap[id] = f.value;
      }
    }

    const fieldVisible = (f: Doc<"signatureFields">) =>
      evaluateCondition(f.condition, documentFields, valueMap);

    for (const fv of args.fieldValues) {
      const field = recipientFields.find((f) => f._id === fv.fieldId);
      if (!field) {
        throw new Error("invalid_field");
      }
    }

    for (const field of recipientFields) {
      if (!field.required) continue;
      if (!fieldVisible(field)) continue;
      const sub = args.fieldValues.find((fv) => fv.fieldId === field._id);
      const trimmed = sub?.value.trim() ?? "";
      if (field.type === "checkbox") {
        if (sub === undefined || (trimmed !== "true" && trimmed !== "false")) {
          throw new Error("missing_required_fields");
        }
      } else if (field.type === "attachment") {
        const ok =
          field.attachmentStorageId !== undefined || trimmed.length > 0;
        if (!ok) {
          throw new Error("missing_required_fields");
        }
      } else if (field.type === "formula") {
        if (trimmed.length === 0) {
          throw new Error("missing_required_fields");
        }
      } else if (trimmed.length === 0) {
        throw new Error("missing_required_fields");
      }
    }

    const now = Date.now();

    for (const field of recipientFields) {
      const rule = field.validation?.rule;
      if (rule === undefined || rule === "none") continue;
      if (field.type !== "text" && field.type !== "date") continue;
      if (!fieldVisible(field)) continue;

      const sub = args.fieldValues.find((fv) => fv.fieldId === field._id);
      let raw = sub?.value ?? "";
      if (field.type === "date" && field.autoFillToday === true) {
        raw = formatSigningStampServer(now);
      }

      const trimmed = raw.trim();
      if (!field.required && trimmed.length === 0) continue;

      const vr = validateFieldValue(raw, field.validation, field.type);
      if (!vr.ok) {
        throw new Error(
          `validation_failed:${vr.error ?? "Invalid value"}`,
        );
      }
    }

    for (const fv of args.fieldValues) {
      const field = recipientFields.find((f) => f._id === fv.fieldId);
      if (!field) {
        throw new Error("invalid_field");
      }
      if (!fieldVisible(field)) continue;
      await ctx.db.patch(fv.fieldId, {
        value: fv.value,
        signedAt: now,
      });
    }

    await evaluateRules(ctx, {
      documentId: recipient.documentId,
      submissionRecipientId: recipient._id,
    });

    await ctx.db.patch(recipient._id, {
      status: "signed",
      signedAt: now,
      userAgent: args.userAgent,
      ...(args.confirmedName !== undefined && args.confirmedName.trim().length > 0
        ? { confirmedName: args.confirmedName.trim() }
        : {}),
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "recipient.signed",
      timestamp: now,
      userAgent: args.userAgent,
    });

    await ctx.scheduler.runAfter(0, internal.documents.checkDocumentCompletion, {
      documentId: recipient.documentId,
    });
  },
});

export const updateDocumentTitle = mutation({
  args: {
    documentId: v.id("documents"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }
    await ctx.db.patch(args.documentId, {
      title: args.title.trim() || doc.title,
    });
  },
});

export const addRecipient = mutation({
  args: {
    documentId: v.id("documents"),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    accessToken: v.string(),
    verificationMethod: v.optional(
      v.union(v.literal("none"), v.literal("sms"), v.literal("kba")),
    ),
    verificationKbaQuestion: v.optional(v.string()),
    verificationKbaAnswerHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const existing = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    const maxOrder = existing.reduce((m, r) => Math.max(m, r.order), -1);
    const order = maxOrder + 1;

    const vm = args.verificationMethod ?? "none";
    let phoneOut = args.phone?.trim();
    let verificationMethodOut: "sms" | "kba" | undefined;
    let kbaQ: string | undefined;
    let kbaH: string | undefined;

    if (vm === "sms") {
      if (!phoneOut?.length) {
        throw new Error("SMS verification requires a phone number.");
      }
      verificationMethodOut = "sms";
    } else if (vm === "kba") {
      const q = args.verificationKbaQuestion?.trim();
      const h = args.verificationKbaAnswerHash?.trim();
      if (!q || !h) {
        throw new Error(
          "Security question verification requires a question and answer.",
        );
      }
      verificationMethodOut = "kba";
      kbaQ = q;
      kbaH = h;
    }

    const recipientId = await ctx.db.insert("recipients", {
      documentId: args.documentId,
      name: args.name.trim(),
      email: args.email.trim(),
      ...(phoneOut !== undefined && phoneOut.length > 0
        ? { phone: phoneOut }
        : {}),
      order,
      accessToken: args.accessToken,
      status: "pending",
      ...(verificationMethodOut ? { verificationMethod: verificationMethodOut } : {}),
      ...(vm === "kba" && kbaQ && kbaH
        ? {
            verificationKbaQuestion: kbaQ,
            verificationKbaAnswerHash: kbaH,
          }
        : {}),
    });

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId,
      event: "recipient.added",
      timestamp: Date.now(),
    });

    return recipientId;
  },
});

export const removeRecipient = mutation({
  args: { recipientId: v.id("recipients") },
  handler: async (ctx, args) => {
    const recipient = await ctx.db.get(args.recipientId);
    if (!recipient) {
      throw new Error("Recipient not found");
    }

    const doc = await ctx.db.get(recipient.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_recipient", (q) => q.eq("recipientId", args.recipientId))
      .collect();
    for (const field of fields) {
      await ctx.db.delete(field._id);
    }

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: args.recipientId,
      event: "recipient.removed",
      timestamp: Date.now(),
    });

    await ctx.db.delete(args.recipientId);
  },
});

export const reorderRecipients = mutation({
  args: {
    documentId: v.id("documents"),
    orderedIds: v.array(v.id("recipients")),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const existing = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    const idSet = new Set(existing.map((r) => r._id));
    if (args.orderedIds.length !== existing.length) {
      throw new Error("Must reorder all recipients for this document");
    }
    for (const id of args.orderedIds) {
      if (!idSet.has(id)) {
        throw new Error("Invalid recipient id");
      }
    }

    for (let i = 0; i < args.orderedIds.length; i++) {
      await ctx.db.patch(args.orderedIds[i], { order: i });
    }

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "recipients.reordered",
      timestamp: Date.now(),
    });
  },
});

/** One-time backfill for legacy documents missing signingMode. */
export const backfillSigningModeSequential = internalMutation({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db.query("documents").collect();
    let patched = 0;
    for (const d of docs) {
      if (d.signingMode === undefined) {
        await ctx.db.patch(d._id, { signingMode: "sequential" });
        patched += 1;
      }
    }
    return { patched };
  },
});

export const setSigningMode = mutation({
  args: {
    documentId: v.id("documents"),
    signingMode: v.union(v.literal("sequential"), v.literal("parallel")),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "draft") {
      throw new Error("Signing mode locked once document is sent");
    }
    const prev = doc.signingMode ?? "sequential";
    if (prev === args.signingMode) {
      return;
    }
    await ctx.db.patch(args.documentId, { signingMode: args.signingMode });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.signing_mode_changed",
      timestamp: Date.now(),
      metadata: { previous: prev, next: args.signingMode },
    });
  },
});

const signatureFieldType = v.union(
  v.literal("signature"),
  v.literal("initial"),
  v.literal("date"),
  v.literal("text"),
  v.literal("checkbox"),
  v.literal("radio"),
  v.literal("dropdown"),
  v.literal("attachment"),
  v.literal("formula"),
  v.literal("payment"),
);

const DEFAULT_INFER_OPTION_ROWS = [
  { label: "Option A", value: "a" },
  { label: "Option B", value: "b" },
];

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, n));
}

function parseTemplateFieldType(raw: string): Doc<"signatureFields">["type"] {
  const t = raw.toLowerCase().trim();
  switch (t) {
    case "signature":
      return "signature";
    case "initial":
      return "initial";
    case "date":
      return "date";
    case "text":
      return "text";
    case "checkbox":
      return "checkbox";
    case "radio":
      return "radio";
    case "dropdown":
      return "dropdown";
    case "attachment":
      return "attachment";
    case "formula":
      return "formula";
    case "payment":
      return "payment";
    default:
      return "signature";
  }
}

type TemplateRecipientInput = {
  name: string;
  email: string;
  phone?: string;
  role: string;
  accessToken: string;
};

async function insertDocumentFromTemplateCore(
  ctx: MutationCtx,
  template: Doc<"templates">,
  creator: string,
  templateRefId: Id<"templates">,
  args: {
    title: string;
    originalFilename: string;
    useTemplatePdf: boolean;
    storageId?: Id<"_storage">;
    documentHash?: string;
    pageCount?: number;
    expiresInDays?: number;
    extractedFullText?: string;
    extractedPageTexts?: string[];
    recipients: TemplateRecipientInput[];
  },
): Promise<Id<"documents">> {
  const usePdf = args.useTemplatePdf;
  const storageId = usePdf ? template.baseStorageId : args.storageId;
  if (!storageId) {
    throw new Error("storage_required");
  }

  const documentHash = (
    usePdf ? template.documentHash : args.documentHash?.trim()
  ) as string | undefined;
  if (!documentHash) {
    throw new Error("document_hash_required");
  }

  const pageCount = usePdf ? template.pageCount : args.pageCount;
  if (pageCount === undefined || pageCount < 1) {
    throw new Error("page_count_required");
  }

  const roleToRecipientInput = new Map<string, TemplateRecipientInput>();
  for (const r of args.recipients) {
    const role = r.role.trim();
    if (roleToRecipientInput.has(role)) {
      throw new Error("duplicate_role");
    }
    roleToRecipientInput.set(role, r);
  }

  for (const role of template.roles) {
    if (!roleToRecipientInput.has(role)) {
      throw new Error("missing_recipient_for_role");
    }
  }

  if (args.recipients.length !== template.roles.length) {
    throw new Error("recipient_count_mismatch");
  }

  const expiresInDays = args.expiresInDays ?? 30;
  const expiresAt = Date.now() + expiresInDays * 86400000;

  const extracted = args.extractedFullText?.trim() ?? "";
  const extPages = args.extractedPageTexts ?? [];

  const documentId = await ctx.db.insert("documents", {
    title: args.title.trim(),
    originalFilename: args.originalFilename.trim(),
    storageId,
    status: "draft",
    createdBy: creator,
    expiresAt,
    documentHash,
    pageCount,
    signingMode: "sequential",
    sourceTemplateId: templateRefId,
    reminderSchedule:
      template.reminderSchedule !== undefined
        ? template.reminderSchedule
        : DEFAULT_REMINDER_SCHEDULE,
    aiAnalysis:
      extracted.length > 0 ? undefined : usePdf ? template.aiAnalysis : undefined,
    ...(extracted.length > 0 ? { extractedFullText: args.extractedFullText } : {}),
    ...(extPages.length > 0 ? { extractedPageTexts: extPages } : {}),
    ...(extracted.length > 0 ? { aiAnalysisPending: true } : {}),
  });

  await ctx.db.insert("auditLog", {
    documentId,
    event: "document.created_from_template",
    timestamp: Date.now(),
    metadata: { templateId: templateRefId },
  });

  await ctx.db.patch(templateRefId, {
    usageCount: template.usageCount + 1,
    lastUsedAt: Date.now(),
  });

  const roleToRecipientId = new Map<string, Id<"recipients">>();

    let order = 0;
    for (const role of template.roles) {
      const rec = roleToRecipientInput.get(role)!;
      const recipientId: Id<"recipients"> = await ctx.db.insert("recipients", {
        documentId,
        name: rec.name.trim(),
        email: rec.email.trim(),
        phone: rec.phone?.trim(),
        order,
        accessToken: rec.accessToken.trim(),
        status: "pending",
        signingRole: role,
      });
      order += 1;
      roleToRecipientId.set(role, recipientId);

      await ctx.db.insert("auditLog", {
        documentId,
        recipientId,
        event: "recipient.added",
        timestamp: Date.now(),
      });
    }

    const templateFieldKeyToFieldId = new Map<string, Id<"signatureFields">>();

    for (const def of template.fieldDefinitions) {
      const recipientId = roleToRecipientId.get(def.role);
      if (!recipientId) {
        throw new Error("field_role_missing");
      }
      const ft = parseTemplateFieldType(def.type);
      const d = def as Doc<"templates">["fieldDefinitions"][number];
      const fieldId = await ctx.db.insert("signatureFields", {
        documentId,
        recipientId,
        type: ft,
        page: def.page,
        x: clampPct(def.x),
        y: clampPct(def.y),
        width: clampPct(def.width),
        height: clampPct(def.height),
        required: def.required,
        fieldLabel: def.label.trim(),
        ...(ft === "date" && d.autoFillToday !== undefined
          ? { autoFillToday: d.autoFillToday }
          : {}),
        ...(d.validation ? { validation: d.validation } : {}),
        ...(d.options && d.options.length > 0 ? { options: d.options } : {}),
        ...(d.groupKey ? { groupKey: d.groupKey } : {}),
        ...(d.formula?.trim() ? { formula: d.formula.trim() } : {}),
        ...(d.attachmentMaxMb !== undefined
          ? { attachmentMaxMb: d.attachmentMaxMb }
          : {}),
        ...(d.attachmentMimeAccept?.trim()
          ? { attachmentMimeAccept: d.attachmentMimeAccept.trim() }
          : {}),
        ...(d.helpText?.trim() ? { helpText: d.helpText.trim() } : {}),
      });
      templateFieldKeyToFieldId.set(
        templateFieldKey(def.role, def.label),
        fieldId,
      );
    }

    await copyTemplateRoutingRulesToDocument(
      ctx,
      templateRefId,
      documentId,
      templateFieldKeyToFieldId,
    );

  if (extracted.length > 0) {
    await ctx.scheduler.runAfter(0, internal.ai.analyzeDocument, {
      documentId,
      fullText: extracted,
      pageTexts: args.extractedPageTexts ?? [],
    });
  }

  return documentId;
}

export const createFromTemplate = mutation({
  args: {
    templateId: v.id("templates"),
    title: v.string(),
    originalFilename: v.string(),
    useTemplatePdf: v.boolean(),
    storageId: v.optional(v.id("_storage")),
    documentHash: v.optional(v.string()),
    pageCount: v.optional(v.number()),
    expiresInDays: v.optional(v.number()),
    extractedFullText: v.optional(v.string()),
    extractedPageTexts: v.optional(v.array(v.string())),
    recipients: v.array(
      v.object({
        name: v.string(),
        email: v.string(),
        phone: v.optional(v.string()),
        role: v.string(),
        accessToken: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const template = await ctx.db.get(args.templateId);
    if (!template || template.createdByEmail.trim() !== creator) {
      throw new Error("template_not_found");
    }

    return insertDocumentFromTemplateCore(ctx, template, creator, args.templateId, {
      title: args.title,
      originalFilename: args.originalFilename,
      useTemplatePdf: args.useTemplatePdf,
      storageId: args.storageId,
      documentHash: args.documentHash,
      pageCount: args.pageCount,
      expiresInDays: args.expiresInDays,
      extractedFullText: args.extractedFullText,
      extractedPageTexts: args.extractedPageTexts,
      recipients: args.recipients,
    });
  },
});

/** Create a draft from a template accessed via a valid share link (any signed-in creator). */
export const createFromSharedTemplate = mutation({
  args: {
    shareToken: v.string(),
    title: v.string(),
    originalFilename: v.string(),
    useTemplatePdf: v.boolean(),
    storageId: v.optional(v.id("_storage")),
    documentHash: v.optional(v.string()),
    pageCount: v.optional(v.number()),
    expiresInDays: v.optional(v.number()),
    extractedFullText: v.optional(v.string()),
    extractedPageTexts: v.optional(v.array(v.string())),
    recipients: v.array(
      v.object({
        name: v.string(),
        email: v.string(),
        phone: v.optional(v.string()),
        role: v.string(),
        accessToken: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const token = args.shareToken.trim();
    const template = await ctx.db
      .query("templates")
      .withIndex("by_share_token", (q) => q.eq("shareToken", token))
      .unique();
    if (!template || template.shareLinkEnabled === false) {
      throw new Error("template_not_found");
    }

    const creator = (await requireUserEmail(ctx)).trim();

    return insertDocumentFromTemplateCore(ctx, template, creator, template._id, {
      title: args.title,
      originalFilename: args.originalFilename,
      useTemplatePdf: args.useTemplatePdf,
      storageId: args.storageId,
      documentHash: args.documentHash,
      pageCount: args.pageCount,
      expiresInDays: args.expiresInDays,
      extractedFullText: args.extractedFullText,
      extractedPageTexts: args.extractedPageTexts,
      recipients: args.recipients,
    });
  },
});


/**
 * Creates a new draft document by copying the template PDF and applying variable substitution.
 * Increments template usage and logs audit metadata with variable keys only (no values).
 */
export const createDocumentFromTemplate = mutation({
  args: {
    templateId: v.id("templates"),
    variables: v.record(v.string(), v.string()),
    recipients: v.array(
      v.object({
        role: v.string(),
        name: v.string(),
        email: v.string(),
        phone: v.optional(v.string()),
      }),
    ),
    originalFilename: v.optional(v.string()),
    expiresInDays: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Id<"documents">> => {
    const creator = (await requireUserEmail(ctx)).trim();
    const template = await ctx.db.get(args.templateId);
    if (!template || template.createdByEmail.trim() !== creator) {
      throw new Error("template_not_found");
    }

    const specs = (template.variables ?? []) as TemplateVariableSpec[];
    const { map: displayMap, errors } = buildSubstitutionMap(specs, args.variables);
    if (errors.length > 0) {
      throw new Error(errors.join(" "));
    }

    const logUnknown = (key: string) => {
      console.warn(`[createDocumentFromTemplate] Unknown placeholder key: ${key}`);
    };

    const title = substitute(template.name, displayMap, logUnknown).trim() || template.name;

    const documentHash = template.documentHash.trim();
    if (!documentHash) {
      throw new Error("template_pdf_missing");
    }
    const newStorageId = template.baseStorageId;

    const rawFn =
      args.originalFilename?.trim() ??
      `${substitute(template.name.replace(/\s+/g, "_"), displayMap, logUnknown)}.pdf`;
    const originalFilename = substitute(rawFn, displayMap, logUnknown);

    const roleToRecipientInput = new Map<
      string,
      (typeof args.recipients)[number]
    >();
    for (const r of args.recipients) {
      const role = r.role.trim();
      if (roleToRecipientInput.has(role)) {
        throw new Error("duplicate_role");
      }
      roleToRecipientInput.set(role, r);
    }

    for (const role of template.roles) {
      if (!roleToRecipientInput.has(role)) {
        throw new Error("missing_recipient_for_role");
      }
    }

    if (args.recipients.length !== template.roles.length) {
      throw new Error("recipient_count_mismatch");
    }

    const expiresInDays = args.expiresInDays ?? 30;
    const expiresAt = Date.now() + expiresInDays * 86400000;

    const documentId = await ctx.db.insert("documents", {
      title,
      originalFilename,
      storageId: newStorageId,
      status: "draft",
      createdBy: creator,
      expiresAt,
      documentHash,
      pageCount: template.pageCount,
      signingMode: "sequential",
      sourceTemplateId: template._id,
      reminderSchedule:
        template.reminderSchedule !== undefined
          ? template.reminderSchedule
          : DEFAULT_REMINDER_SCHEDULE,
      aiAnalysis: template.aiAnalysis,
    });

    await ctx.db.insert("auditLog", {
      documentId,
      event: "document.created_from_template",
      timestamp: Date.now(),
      metadata: {
        templateId: template._id,
        variableKeys: Object.keys(args.variables).sort(),
        recipientCount: args.recipients.length,
      },
    });

    await ctx.db.patch(template._id, {
      usageCount: template.usageCount + 1,
      lastUsedAt: Date.now(),
    });

    const roleToRecipientId = new Map<string, Id<"recipients">>();

    let order = 0;
    for (const role of template.roles) {
      const rec = roleToRecipientInput.get(role)!;
      const recipientId: Id<"recipients"> = await ctx.db.insert("recipients", {
        documentId,
        name: rec.name.trim(),
        email: rec.email.trim(),
        phone: rec.phone?.trim(),
        order,
        accessToken: randomRecipientAccessToken(),
        status: "pending",
        signingRole: role,
      });
      order += 1;
      roleToRecipientId.set(role, recipientId);

      await ctx.db.insert("auditLog", {
        documentId,
        recipientId,
        event: "recipient.added",
        timestamp: Date.now(),
      });
    }

    const templateFieldKeyToFieldId = new Map<string, Id<"signatureFields">>();

    for (const def of template.fieldDefinitions) {
      const recipientId = roleToRecipientId.get(def.role);
      if (!recipientId) {
        throw new Error("field_role_missing");
      }
      const ft = parseTemplateFieldType(def.type);
      const d = def as Doc<"templates">["fieldDefinitions"][number];
      const baseInsert = {
        documentId,
        recipientId,
        type: ft,
        page: def.page,
        x: clampPct(def.x),
        y: clampPct(def.y),
        width: clampPct(def.width),
        height: clampPct(def.height),
        required: def.required,
        fieldLabel: def.label.trim(),
      };
      const dv = def.defaultValue?.trim();
      const fieldId = await ctx.db.insert("signatureFields", {
        ...baseInsert,
        ...(ft === "text" && dv
          ? { value: substitute(dv, displayMap, logUnknown) }
          : {}),
        ...(ft === "text" && def.lockedAfterPrefill === true
          ? { lockedAfterPrefill: true }
          : {}),
        ...(ft === "date" && d.autoFillToday !== undefined
          ? { autoFillToday: d.autoFillToday }
          : {}),
        ...(d.validation ? { validation: d.validation } : {}),
        ...(d.options && d.options.length > 0 ? { options: d.options } : {}),
        ...(d.groupKey ? { groupKey: d.groupKey } : {}),
        ...(d.formula?.trim() ? { formula: d.formula.trim() } : {}),
        ...(d.attachmentMaxMb !== undefined
          ? { attachmentMaxMb: d.attachmentMaxMb }
          : {}),
        ...(d.attachmentMimeAccept?.trim()
          ? { attachmentMimeAccept: d.attachmentMimeAccept.trim() }
          : {}),
        ...(d.helpText?.trim() ? { helpText: d.helpText.trim() } : {}),
      });
      templateFieldKeyToFieldId.set(
        templateFieldKey(def.role, def.label),
        fieldId,
      );
    }

    await copyTemplateRoutingRulesToDocument(
      ctx,
      template._id,
      documentId,
      templateFieldKeyToFieldId,
    );

    return documentId;
  },
});

export const addField = mutation({
  args: {
    documentId: v.id("documents"),
    recipientId: v.optional(v.id("recipients")),
    type: signatureFieldType,
    page: v.number(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
    required: v.boolean(),
    autoFillToday: v.optional(v.boolean()),
    validation: v.optional(fieldValidationValidator),
    condition: v.optional(fieldConditionValidator),
    options: v.optional(v.array(fieldOptionRowValidator)),
    groupKey: v.optional(v.string()),
    formula: v.optional(v.string()),
    attachmentMaxMb: v.optional(v.number()),
    attachmentMimeAccept: v.optional(v.string()),
    payment: v.optional(fieldPaymentSpecValidator),
    helpText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    if (args.recipientId !== undefined) {
      const recipient = await ctx.db.get(args.recipientId);
      if (!recipient || recipient.documentId !== args.documentId) {
        throw new Error("Recipient not found for this document");
      }
    }

    const fieldId = await ctx.db.insert("signatureFields", {
      documentId: args.documentId,
      ...(args.recipientId ? { recipientId: args.recipientId } : {}),
      type: args.type,
      /** 1-based page index (same convention as pdf.js `pageNumber` / editor overlays). */
      page: args.page,
      x: clampPct(args.x),
      y: clampPct(args.y),
      width: clampPct(args.width),
      height: clampPct(args.height),
      required: args.required,
      ...(args.type === "date" && args.autoFillToday !== undefined
        ? { autoFillToday: args.autoFillToday }
        : {}),
      ...(args.validation !== undefined ? { validation: args.validation } : {}),
      ...(args.condition !== undefined ? { condition: args.condition } : {}),
      ...(args.options !== undefined ? { options: args.options } : {}),
      ...(args.groupKey !== undefined ? { groupKey: args.groupKey } : {}),
      ...(args.formula !== undefined ? { formula: args.formula } : {}),
      ...(args.attachmentMaxMb !== undefined
        ? { attachmentMaxMb: args.attachmentMaxMb }
        : {}),
      ...(args.attachmentMimeAccept !== undefined
        ? { attachmentMimeAccept: args.attachmentMimeAccept }
        : {}),
      ...(args.payment !== undefined ? { payment: args.payment } : {}),
      ...(args.helpText !== undefined ? { helpText: args.helpText } : {}),
    });

    return fieldId;
  },
});

export const updateField = mutation({
  args: {
    fieldId: v.id("signatureFields"),
    type: v.optional(signatureFieldType),
    /** 1-based page index (same as addField / pdf.js overlays). */
    page: v.optional(v.number()),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    required: v.optional(v.boolean()),
    autoFillToday: v.optional(v.boolean()),
    recipientId: v.optional(v.union(v.id("recipients"), v.null())),
    validation: v.optional(fieldValidationValidator),
    condition: v.optional(fieldConditionOrNullValidator),
    options: v.optional(v.array(fieldOptionRowValidator)),
    groupKey: v.optional(v.string()),
    formula: v.optional(v.string()),
    attachmentMaxMb: v.optional(v.number()),
    attachmentMimeAccept: v.optional(v.string()),
    payment: v.optional(fieldPaymentSpecValidator),
    helpText: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const field = await ctx.db.get(args.fieldId);
    if (!field) {
      throw new Error("Field not found");
    }

    const doc = await ctx.db.get(field.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const patch: {
      type?: Doc<"signatureFields">["type"];
      page?: number;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      required?: boolean;
      autoFillToday?: boolean;
      recipientId?: Id<"recipients">;
      value?: string;
      signedAt?: number;
      attachmentStorageId?: Id<"_storage">;
      attachmentFilename?: string;
      validation?: Doc<"signatureFields">["validation"];
      condition?: Doc<"signatureFields">["condition"];
      options?: Doc<"signatureFields">["options"];
      groupKey?: string;
      formula?: string;
      attachmentMaxMb?: number;
      attachmentMimeAccept?: string;
      payment?: Doc<"signatureFields">["payment"];
      helpText?: string;
    } = {};

    const targetType = args.type !== undefined ? args.type : field.type;

    const pageCount = Math.max(1, doc.pageCount ?? 1);

    if (args.page !== undefined) {
      patch.page = Math.min(
        Math.max(1, Math.floor(args.page)),
        pageCount,
      );
    }

    if (args.type !== undefined && args.type !== field.type) {
      patch.type = args.type;
      patch.value = undefined;
      patch.signedAt = undefined;
      patch.attachmentStorageId = undefined;
      patch.attachmentFilename = undefined;
      patch.condition = undefined;
      patch.validation = undefined;
      patch.options = undefined;
      patch.groupKey = undefined;
      patch.formula = undefined;
      patch.attachmentMaxMb = undefined;
      patch.attachmentMimeAccept = undefined;
      patch.payment = undefined;
      patch.autoFillToday = undefined;

      if (args.type === "radio") {
        patch.options = DEFAULT_INFER_OPTION_ROWS;
        patch.groupKey = `infer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      } else if (args.type === "dropdown") {
        patch.options = DEFAULT_INFER_OPTION_ROWS;
      }
    }

    if (args.x !== undefined) patch.x = clampPct(args.x);
    if (args.y !== undefined) patch.y = clampPct(args.y);
    if (args.width !== undefined) patch.width = clampPct(args.width);
    if (args.height !== undefined) patch.height = clampPct(args.height);
    if (args.required !== undefined) patch.required = args.required;
    if (args.autoFillToday !== undefined) {
      if (targetType !== "date") {
        throw new Error("autoFillToday applies only to date fields");
      }
      patch.autoFillToday = args.autoFillToday;
    }
    if (args.recipientId !== undefined) {
      if (args.recipientId === null) {
        patch.recipientId = undefined;
      } else {
        const recipient = await ctx.db.get(args.recipientId);
        if (!recipient || recipient.documentId !== field.documentId) {
          throw new Error("Recipient not found for this document");
        }
        patch.recipientId = args.recipientId;
      }
    }
    if (args.validation !== undefined) {
      patch.validation = args.validation;
    }
    if (args.condition !== undefined) {
      patch.condition =
        args.condition === null ? undefined : args.condition;
    }
    if (args.options !== undefined) patch.options = args.options;
    if (args.groupKey !== undefined) patch.groupKey = args.groupKey;
    if (args.formula !== undefined) patch.formula = args.formula;
    if (args.attachmentMaxMb !== undefined) {
      patch.attachmentMaxMb = args.attachmentMaxMb;
    }
    if (args.attachmentMimeAccept !== undefined) {
      patch.attachmentMimeAccept = args.attachmentMimeAccept;
    }
    if (args.payment !== undefined) patch.payment = args.payment;
    if (args.helpText !== undefined) {
      patch.helpText =
        args.helpText === null || args.helpText === ""
          ? undefined
          : args.helpText;
    }

    await ctx.db.patch(args.fieldId, patch);
  },
});

export const bulkUpdateFields = mutation({
  args: {
    documentId: v.id("documents"),
    updates: v.array(
      v.object({
        fieldId: v.id("signatureFields"),
        x: v.optional(v.number()),
        y: v.optional(v.number()),
        width: v.optional(v.number()),
        height: v.optional(v.number()),
        required: v.optional(v.boolean()),
        autoFillToday: v.optional(v.boolean()),
        recipientId: v.optional(v.union(v.id("recipients"), v.null())),
        validation: v.optional(fieldValidationValidator),
        condition: v.optional(fieldConditionOrNullValidator),
        options: v.optional(v.array(fieldOptionRowValidator)),
        groupKey: v.optional(v.string()),
        formula: v.optional(v.string()),
        attachmentMaxMb: v.optional(v.number()),
        attachmentMimeAccept: v.optional(v.string()),
        payment: v.optional(fieldPaymentSpecValidator),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const needsRecipients = args.updates.some(
      (u) => u.recipientId !== undefined,
    );
    const recipients = needsRecipients
      ? await ctx.db
          .query("recipients")
          .withIndex("by_document", (q) =>
            q.eq("documentId", args.documentId),
          )
          .collect()
      : [];

    const recipientOk = (rid: Id<"recipients">) =>
      recipients.some((r) => r._id === rid);

    for (const u of args.updates) {
      const field = await ctx.db.get(u.fieldId);
      if (!field || field.documentId !== args.documentId) {
        throw new Error("Field not found");
      }

      const patch: {
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        required?: boolean;
        autoFillToday?: boolean;
        recipientId?: Id<"recipients">;
        validation?: Doc<"signatureFields">["validation"];
        condition?: Doc<"signatureFields">["condition"];
        options?: Doc<"signatureFields">["options"];
        groupKey?: string;
        formula?: string;
        attachmentMaxMb?: number;
        attachmentMimeAccept?: string;
        payment?: Doc<"signatureFields">["payment"];
      } = {};

      if (u.x !== undefined) patch.x = clampPct(u.x);
      if (u.y !== undefined) patch.y = clampPct(u.y);
      if (u.width !== undefined) patch.width = clampPct(u.width);
      if (u.height !== undefined) patch.height = clampPct(u.height);
      if (u.required !== undefined) patch.required = u.required;
      if (u.autoFillToday !== undefined) {
        if (field.type !== "date") {
          throw new Error("autoFillToday applies only to date fields");
        }
        patch.autoFillToday = u.autoFillToday;
      }
      if (u.recipientId !== undefined) {
        if (u.recipientId === null) {
          patch.recipientId = undefined;
        } else {
          if (!recipientOk(u.recipientId)) {
            throw new Error("Recipient not found for this document");
          }
          patch.recipientId = u.recipientId;
        }
      }
      if (u.validation !== undefined) {
        patch.validation = u.validation;
      }
      if (u.condition !== undefined) {
        patch.condition = u.condition === null ? undefined : u.condition;
      }
      if (u.options !== undefined) patch.options = u.options;
      if (u.groupKey !== undefined) patch.groupKey = u.groupKey;
      if (u.formula !== undefined) patch.formula = u.formula;
      if (u.attachmentMaxMb !== undefined) patch.attachmentMaxMb = u.attachmentMaxMb;
      if (u.attachmentMimeAccept !== undefined) {
        patch.attachmentMimeAccept = u.attachmentMimeAccept;
      }
      if (u.payment !== undefined) patch.payment = u.payment;

      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(u.fieldId, patch);
      }
    }
  },
});

export const removeField = mutation({
  args: { fieldId: v.id("signatureFields") },
  handler: async (ctx, args) => {
    const field = await ctx.db.get(args.fieldId);
    if (!field) {
      throw new Error("Field not found");
    }

    const doc = await ctx.db.get(field.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    if (doc.status !== "draft") {
      throw new Error("Document must be draft");
    }

    const siblingFields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) =>
        q.eq("documentId", field.documentId),
      )
      .collect();

    let clearedConditionalReferences = 0;
    for (const f of siblingFields) {
      if (f.condition?.dependsOnFieldId === args.fieldId) {
        await ctx.db.patch(f._id, { condition: undefined });
        clearedConditionalReferences += 1;
      }
    }

    await ctx.db.insert("auditLog", {
      documentId: field.documentId,
      recipientId: field.recipientId,
      event: "field.removed",
      timestamp: Date.now(),
    });

    await ctx.db.delete(args.fieldId);

    return { clearedConditionalReferences };
  },
});

/**
 * Shared validation for {@link sendDocument} and {@link sendDocumentInPerson}.
 * Returns the document row and recipients sorted by signing order.
 */
async function assertDocumentReadyToSend(
  ctx: MutationCtx,
  documentId: Id<"documents">,
): Promise<{ doc: Doc<"documents">; recipients: Doc<"recipients">[] }> {
  const doc = await ctx.db.get(documentId);
  if (!doc) {
    throw new Error("Document not found");
  }
  if (doc.status !== "draft") {
    throw new Error("Document has already been sent");
  }

  const recipients = await ctx.db
    .query("recipients")
    .withIndex("by_document", (q) => q.eq("documentId", documentId))
    .collect();
  recipients.sort((a, b) => a.order - b.order);
  if (recipients.length === 0) {
    throw new Error("Add at least one recipient before sending.");
  }

  const fields = await ctx.db
    .query("signatureFields")
    .withIndex("by_document", (q) => q.eq("documentId", documentId))
    .collect();

  if (fields.some((f) => f.recipientId === undefined)) {
    throw new Error(
      "Every placed field must be assigned to a recipient before sending.",
    );
  }

  for (const r of recipients) {
    const hasRequired = fields.some(
      (f) => f.recipientId === r._id && f.required,
    );
    if (!hasRequired) {
      throw new Error(
        `Every recipient needs at least one required signature field. Missing for "${r.name}".`,
      );
    }
  }

  return { doc, recipients };
}

export const sendDocument = mutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const { doc, recipients } = await assertDocumentReadyToSend(
      ctx,
      args.documentId,
    );

    await ctx.db.patch(args.documentId, {
      status: "sent",
      sentAt: doc.sentAt ?? Date.now(),
      ...(doc.reminderSchedule === undefined
        ? { reminderSchedule: { ...DEFAULT_REMINDER_SCHEDULE } }
        : {}),
    });

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.sent",
      timestamp: Date.now(),
    });

    const signingMode = doc.signingMode ?? "sequential";

    if (signingMode === "parallel") {
      for (const recipient of recipients) {
        if (recipient.status === "skipped") continue;
        await ctx.scheduler.runAfter(0, internal.documents.sendRecipientEmail, {
          recipientId: recipient._id,
          documentId: args.documentId,
        });
      }
    } else {
      await ctx.scheduler.runAfter(0, internal.documents.sendRecipientEmail, {
        recipientId: recipients[0]._id,
        documentId: args.documentId,
      });
    }
  },
});

/** Same readiness checks as send, marks sent and audits, but does not email or schedule SMS. */
export const sendDocumentInPerson = mutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const { doc, recipients } = await assertDocumentReadyToSend(ctx, args.documentId);

    await ctx.db.patch(args.documentId, {
      status: "sent",
      sentAt: doc.sentAt ?? Date.now(),
      ...(doc.reminderSchedule === undefined
        ? { reminderSchedule: { ...DEFAULT_REMINDER_SCHEDULE } }
        : {}),
    });

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.sent_in_person",
      timestamp: Date.now(),
    });

    const first = recipients[0];
    const now = Date.now();
    await ctx.db.patch(first._id, {
      status: "viewed",
      viewedAt: now,
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: first._id,
      event: "recipient.viewed",
      timestamp: now,
      metadata: { source: "in_person_editor" },
    });

    return { accessToken: first.accessToken };
  },
});

export const getRecipientInternal = internalQuery({
  args: { id: v.id("recipients") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.id);
  },
});

/** Validates signing-link token matches document and signer may complete signing (used by aiExplain). */
export const verifySignerAccessToken = internalQuery({
  args: {
    token: v.string(),
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token))
      .unique();
    if (!recipient || recipient.documentId !== args.documentId) {
      return { ok: false as const };
    }
    if (recipient.status === "skipped") {
      return { ok: false as const };
    }
    if (recipient.status === "signed") {
      return { ok: false as const };
    }
    const document = await ctx.db.get(args.documentId);
    if (!document) {
      return { ok: false as const };
    }
    if (document.status === "draft" || document.status === "voided") {
      return { ok: false as const };
    }
    if (
      document.expiresAt !== undefined &&
      Date.now() > document.expiresAt
    ) {
      return { ok: false as const };
    }
    return { ok: true as const };
  },
});

export const getRecipientAndDocForSend = internalQuery({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.db.get(args.recipientId);
    const document = await ctx.db.get(args.documentId);
    if (
      !recipient ||
      !document ||
      recipient.documentId !== args.documentId
    ) {
      return null;
    }
    return { recipient, document };
  },
});

export const patchRecipientNotified = internalMutation({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.recipientId, { status: "notified" });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: "recipient.notified",
      timestamp: Date.now(),
    });
  },
});

export const recordRecipientSmsNotified = internalMutation({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: "recipient.sms_notified",
      timestamp: Date.now(),
    });
  },
});

export const sendRecipientEmail = internalAction({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(
      internal.documents.getRecipientAndDocForSend,
      {
        recipientId: args.recipientId,
        documentId: args.documentId,
      },
    );
    if (!bundle) {
      throw new Error("Recipient or document not found");
    }

    if (bundle.recipient.status === "skipped") {
      return;
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    if (!baseUrl) {
      throw new Error("NEXT_PUBLIC_APP_URL is not configured");
    }

    const signingUrl = `${baseUrl.replace(/\/$/, "")}/sign/${bundle.recipient.accessToken}`;

    await ctx.runAction(internal.email.sendSigningEmail, {
      to: bundle.recipient.email,
      recipientName: bundle.recipient.name,
      documentTitle: bundle.document.title,
      signingUrl,
      senderName: bundle.document.createdBy,
    });

    const phone = bundle.recipient.phone?.trim();
    if (phone) {
      await ctx.scheduler.runAfter(0, internal.sms.sendSigningSMS, {
        recipientId: args.recipientId,
        documentTitle: bundle.document.title,
        signingUrl,
      });
      await ctx.runMutation(internal.documents.recordRecipientSmsNotified, {
        recipientId: args.recipientId,
        documentId: args.documentId,
      });
    }

    await ctx.runMutation(internal.documents.patchRecipientNotified, {
      recipientId: args.recipientId,
      documentId: args.documentId,
    });
  },
});

export const sendReminderEmail = internalAction({
  args: { recipientId: v.id("recipients") },
  handler: async (ctx, args) => {
    const recipient = await ctx.runQuery(internal.documents.getRecipientInternal, {
      id: args.recipientId,
    });
    if (!recipient) {
      throw new Error("Recipient not found");
    }
    if (recipient.status !== "notified" && recipient.status !== "viewed") {
      throw new Error("Recipient is not awaiting signature");
    }

    const bundle = await ctx.runQuery(
      internal.documents.getRecipientAndDocForSend,
      {
        recipientId: args.recipientId,
        documentId: recipient.documentId,
      },
    );
    if (!bundle) {
      throw new Error("Recipient or document not found");
    }

    const doc = bundle.document;
    if (doc.status !== "sent" && doc.status !== "partially_signed") {
      throw new Error("Document is not out for signature");
    }
    if (doc.expiresAt !== undefined && doc.expiresAt <= Date.now()) {
      throw new Error("Document expired");
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    if (!baseUrl) {
      throw new Error("NEXT_PUBLIC_APP_URL is not configured");
    }

    const signingUrl = `${baseUrl.replace(/\/$/, "")}/sign/${bundle.recipient.accessToken}`;
    const senderName = bundle.document.createdBy;

    await ctx.runAction(internal.email.sendSigningReminderEmail, {
      to: bundle.recipient.email,
      recipientName: bundle.recipient.name,
      documentTitle: bundle.document.title,
      signingUrl,
      senderName,
    });

    const phone = bundle.recipient.phone?.trim();
    if (phone && bundle.recipient.smsOptOut !== true) {
      const smsBody = `Just a friendly nudge — ${senderName} is still waiting on your signature for "${bundle.document.title}". Sign here: ${signingUrl}`;
      await ctx.runAction(internal.sms.sendSMS, {
        to: phone,
        body: smsBody,
      });
    }
  },
});

export const markReminded = internalMutation({
  args: { recipientId: v.id("recipients") },
  handler: async (ctx, args) => {
    const recipient = await ctx.db.get(args.recipientId);
    if (!recipient) return;

    await ctx.db.patch(args.recipientId, {
      lastReminderAt: Date.now(),
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: args.recipientId,
      event: "recipient.reminder_sent",
      timestamp: Date.now(),
    });
  },
});

export const getDocumentInternal = internalQuery({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.id);
  },
});

/** Text source for semantic compare (creator must match). */
export const getDocumentForCompare = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    if (doc.createdBy.trim() !== args.createdByEmail.trim()) return null;
    return {
      title: doc.title,
      originalFilename: doc.originalFilename,
      extractedFullText: doc.extractedFullText,
      storageId: doc.storageId,
    };
  },
});

/** Context for AI natural-language field commands (creator must match; draft only). */
export const getEditorFieldCommandContext = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    if (doc.createdBy.trim() !== args.createdByEmail.trim()) return null;
    if (doc.status !== "draft") return null;

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    recipients.sort((a, b) => a.order - b.order);

    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) =>
        q.eq("documentId", args.documentId),
      )
      .collect();

    const pageTexts = doc.extractedPageTexts ?? [];
    const capped = pageTexts.map((t) => t.slice(0, 3000));

    return {
      title: doc.title,
      pageCount: doc.pageCount ?? Math.max(1, capped.length || 1),
      pageTexts: capped,
      recipients: recipients.map((r) => ({
        id: String(r._id),
        name: r.name,
        email: r.email,
        order: r.order,
      })),
      fields: fields.map((f) => ({
        id: String(f._id),
        type: f.type,
        page: f.page,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        recipientId:
          f.recipientId !== undefined ? String(f.recipientId) : null,
        required: f.required,
      })),
    };
  },
});

export const getFieldsInternal = internalQuery({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) =>
        q.eq("documentId", args.documentId),
      )
      .collect();
    fields.sort((a, b) => {
      if (a.page !== b.page) return a.page - b.page;
      return String(a._id).localeCompare(String(b._id));
    });
    return fields;
  },
});

export const getRecipientsInternal = internalQuery({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) =>
        q.eq("documentId", args.documentId),
      )
      .collect();
    recipients.sort((a, b) => a.order - b.order);
    return recipients;
  },
});

export const getAuditLogInternal = internalQuery({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const events = await ctx.db
      .query("auditLog")
      .withIndex("by_document", (q) =>
        q.eq("documentId", args.documentId),
      )
      .collect();
    events.sort((a, b) => a.timestamp - b.timestamp);
    return events;
  },
});

export const markDocumentCompleted = internalMutation({
  args: {
    id: v.id("documents"),
    signedStorageId: v.id("_storage"),
    signedDocumentHash: v.string(),
    signedPdfByteLength: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      signedStorageId: args.signedStorageId,
      signedDocumentHash: args.signedDocumentHash,
      status: "completed",
      ...(args.signedPdfByteLength !== undefined
        ? { signedPdfByteLength: args.signedPdfByteLength }
        : {}),
    });
    await ctx.db.insert("auditLog", {
      documentId: args.id,
      event: "document.completed",
      timestamp: Date.now(),
    });
  },
});

export const insertAuditEntry = internalMutation({
  args: {
    documentId: v.id("documents"),
    event: v.string(),
    timestamp: v.number(),
    recipientId: v.optional(v.id("recipients")),
    metadata: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: args.event,
      timestamp: args.timestamp,
      ...(args.recipientId ? { recipientId: args.recipientId } : {}),
      ...(args.metadata !== undefined ? { metadata: args.metadata } : {}),
    });
  },
});

export const setStatus = internalMutation({
  args: {
    id: v.id("documents"),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("partially_signed"),
      v.literal("completed"),
      v.literal("expired"),
      v.literal("voided"),
    ),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, { status: args.status });
  },
});

export const sendCompletionNotifications = internalAction({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc || doc.status !== "completed" || !doc.signedStorageId) {
      throw new Error(
        "Document must be completed with a signed PDF before completion emails",
      );
    }

    const recipients = await ctx.runQuery(
      internal.documents.getRecipientsInternal,
      { documentId: args.documentId },
    );

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    if (!baseUrl) {
      throw new Error("NEXT_PUBLIC_APP_URL is not configured");
    }

    // Prompt 13: signed PDF download page at this path.
    const downloadUrl = `${baseUrl.replace(/\/$/, "")}/documents/${args.documentId}/download`;
    const verifyUrl = `${baseUrl.replace(/\/$/, "")}/verify`;

    const uniqueTo = new Map<string, string>();
    const add = (raw: string) => {
      const t = raw.trim();
      if (!t) return;
      const key = t.toLowerCase();
      if (!uniqueTo.has(key)) uniqueTo.set(key, t);
    };

    add(doc.createdBy);
    for (const r of recipients) {
      add(r.email);
    }

    for (const to of uniqueTo.values()) {
      await ctx.runAction(internal.email.sendCompletionEmail, {
        to,
        documentTitle: doc.title,
        downloadUrl,
        verifyUrl,
      });
    }
  },
});

export const checkDocumentCompletion = internalAction({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc) {
      return;
    }

    const recipients: Doc<"recipients">[] = await ctx.runQuery(
      internal.documents.getRecipientsInternal,
      { documentId: args.documentId },
    );

    const signingMode = doc.signingMode ?? "sequential";

    const allSigned = recipients.every(
      (r: Doc<"recipients">) =>
        r.status === "signed" || r.status === "skipped",
    );

    if (allSigned) {
      await ctx.runAction(internal.pdfGeneration.generateSignedPDF, {
        documentId: args.documentId,
      });
      await ctx.runAction(internal.documents.sendCompletionNotifications, {
        documentId: args.documentId,
      });
      return;
    }

    if (signingMode === "parallel") {
      const signedCount = recipients.filter(
        (r: Doc<"recipients">) =>
          r.status === "signed" || r.status === "skipped",
      ).length;
      if (signedCount >= 1 && doc.status === "sent") {
        await ctx.runMutation(internal.documents.setStatus, {
          id: args.documentId,
          status: "partially_signed",
        });
      }
      return;
    }

    const nextRecipient = recipients
      .filter((r: Doc<"recipients">) => r.status === "pending")
      .sort(
        (a: Doc<"recipients">, b: Doc<"recipients">) => a.order - b.order,
      )[0];

    if (nextRecipient) {
      await ctx.runMutation(internal.documents.setStatus, {
        id: args.documentId,
        status: "partially_signed",
      });

      await ctx.runAction(internal.documents.sendRecipientEmail, {
        recipientId: nextRecipient._id,
        documentId: args.documentId,
      });
    }
  },
});

export const notifyPendingRecipientsVoided = internalAction({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc || doc.status !== "voided") return;

    const recipients: Doc<"recipients">[] = await ctx.runQuery(
      internal.documents.getRecipientsInternal,
      { documentId: args.documentId },
    );

    const pending = recipients.filter(
      (r: Doc<"recipients">) =>
        r.status === "pending" ||
        r.status === "notified" ||
        r.status === "viewed",
    );

    for (const r of pending) {
      await ctx.runAction(internal.email.sendDocumentVoidedEmail, {
        to: r.email,
        recipientName: r.name,
        documentTitle: doc.title,
      });
    }
  },
});

export const listDashboardDocuments = query({
  args: {},
  handler: async (ctx) => {
    const email = (await requireUserEmail(ctx)).trim();
    const documents = await ctx.db
      .query("documents")
      .withIndex("by_createdBy", (q) => q.eq("createdBy", email))
      .order("desc")
      .take(100);

    const rows: Array<{
      document: Doc<"documents">;
      recipients: Doc<"recipients">[];
    }> = [];

    for (const doc of documents) {
      const recipients = await ctx.db
        .query("recipients")
        .withIndex("by_document", (q) => q.eq("documentId", doc._id))
        .collect();
      recipients.sort((a, b) => a.order - b.order);

      rows.push({ document: doc, recipients });
    }

    return rows;
  },
});

export const voidDocument = mutation({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new Error("Document not found");
    const creator = (await requireUserEmail(ctx)).trim();
    if (doc.createdBy.trim() !== creator) {
      throw new Error("Unauthorized");
    }
    if (doc.status === "voided") {
      throw new Error("Document is already voided");
    }
    if (doc.status === "completed") {
      throw new Error("Cannot void a completed document");
    }

    await ctx.db.patch(args.documentId, { status: "voided" });

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.voided",
      timestamp: Date.now(),
    });

    await ctx.scheduler.runAfter(
      0,
      internal.documents.notifyPendingRecipientsVoided,
      { documentId: args.documentId },
    );
  },
});

export const authorizeSignedPdfDownload = query({
  args: {
    documentId: v.id("documents"),
    token: v.string(),
    /** combined (default) | signed | certificate — mirrors API query params */
    variant: v.optional(
      v.union(
        v.literal("combined"),
        v.literal("signed"),
        v.literal("certificate"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc?.signedStorageId || doc.status !== "completed") {
      return null;
    }
    const raw = args.token.trim();
    const creatorOk =
      doc.createdBy.trim().toLowerCase() === raw.toLowerCase();
    let recipientOk = false;
    if (!creatorOk) {
      const rec = await ctx.db
        .query("recipients")
        .withIndex("by_token", (q) => q.eq("accessToken", raw))
        .unique();
      recipientOk = Boolean(rec && rec.documentId === args.documentId);
    }
    if (!creatorOk && !recipientOk) {
      return null;
    }

    const variant = args.variant ?? "combined";

    let storageTarget = doc.signedStorageId;
    let suffixLabel = "signed";

    if (variant === "certificate") {
      if (!doc.certificateStorageId) return null;
      storageTarget = doc.certificateStorageId;
      suffixLabel = "certificate";
    } else if (variant === "combined") {
      if (doc.combinedStorageId) {
        storageTarget = doc.combinedStorageId;
        suffixLabel = "combined";
      } else {
        storageTarget = doc.signedStorageId;
        suffixLabel = "signed";
      }
    } else {
      storageTarget = doc.signedStorageId;
      suffixLabel = "signed";
    }

    const url = await ctx.storage.getUrl(storageTarget);
    if (!url) return null;
    let filename = doc.originalFilename?.trim() || "document.pdf";
    filename = filename.replace(/[^a-zA-Z0-9._\- ]+/g, "_").slice(0, 160);
    const base = filename.toLowerCase().endsWith(".pdf")
      ? filename.slice(0, -4)
      : filename;
    filename = `${base}-${suffixLabel}.pdf`;

    return { url, filename, variant: suffixLabel as "signed" | "certificate" | "combined" };
  },
});

/** Logs downloads for authorized downloader (creator email or recipient access token). */
export const logCertificateDownloadPublic = mutation({
  args: {
    documentId: v.id("documents"),
    token: v.string(),
    downloadKind: v.union(
      v.literal("certificate"),
      v.literal("combined"),
      v.literal("signed"),
    ),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc?.signedStorageId || doc.status !== "completed") {
      throw new Error("Unauthorized");
    }
    const raw = args.token.trim();
    const creatorOk =
      doc.createdBy.trim().toLowerCase() === raw.toLowerCase();
    let recipientOk = false;
    if (!creatorOk) {
      const rec = await ctx.db
        .query("recipients")
        .withIndex("by_token", (q) => q.eq("accessToken", raw))
        .unique();
      recipientOk = Boolean(rec && rec.documentId === args.documentId);
    }
    if (!creatorOk && !recipientOk) {
      throw new Error("Unauthorized");
    }
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event:
        args.downloadKind === "certificate"
          ? "certificate.downloaded"
          : "document.downloaded",
      timestamp: Date.now(),
      metadata: { downloadKind: args.downloadKind },
    });
    return { ok: true as const };
  },
});

export const regenerateCertificate = mutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new Error("Document not found");
    const viewer = (await requireUserEmail(ctx)).trim();
    if (doc.createdBy.trim().toLowerCase() !== viewer.toLowerCase()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "completed" || !doc.signedStorageId) {
      throw new Error("Document must be completed");
    }
    await ctx.scheduler.runAfter(0, internal.certificate.generateCertificate, {
      documentId: args.documentId,
      regenerate: true,
    });
    return { ok: true as const };
  },
});

/** Ordered newest-first. Requires creator email so audit data is not world-readable by document id alone. */
export const listAuditLog = query({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      return [];
    }
    const events = await ctx.db
      .query("auditLog")
      .withIndex("by_document", (q) =>
        q.eq("documentId", args.documentId),
      )
      .collect();
    events.sort((a, b) => b.timestamp - a.timestamp);
    return events;
  },
});

export const resendSigningInvitation = mutation({
  args: {
    documentId: v.id("documents"),
    recipientId: v.id("recipients"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new Error("Document not found");
    if (doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "sent" && doc.status !== "partially_signed") {
      throw new Error("Document is not out for signature");
    }
    const recipient = await ctx.db.get(args.recipientId);
    if (!recipient || recipient.documentId !== args.documentId) {
      throw new Error("Recipient not found");
    }
    if (recipient.status !== "pending") {
      throw new Error("Only pending recipients can receive a resend");
    }
    await ctx.scheduler.runAfter(0, internal.documents.sendRecipientEmail, {
      recipientId: args.recipientId,
      documentId: args.documentId,
    });
  },
});

export const listDocuments = query({
  args: {},
  handler: async (ctx) => {
    const email = (await requireUserEmail(ctx)).trim();
    return await ctx.db
      .query("documents")
      .withIndex("by_createdBy", (q) => q.eq("createdBy", email))
      .order("desc")
      .take(50);
  },
});

function utcYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export const getRewriteQuotaInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (
      !doc ||
      doc.createdBy.trim() !== args.createdByEmail.trim()
    ) {
      return { ok: false as const };
    }
    const dateKey = utcYmd();
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", dateKey),
      )
      .unique();
    const rewriteCalls = row?.rewriteCalls ?? 0;
    const chatCalls = row?.chatCalls ?? 0;
    const count = rewriteCalls + chatCalls;
    return { ok: true as const, count, dateKey, rewriteCalls, chatCalls };
  },
});

/** Combined daily AI budget (rewrites + chat messages). */
export const DAILY_AI_DOC_LIMIT = 50;

export const getRewriteQuota = query({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== (await requireUserEmail(ctx)).trim()) {
      return null;
    }
    const dateKey = utcYmd();
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", dateKey),
      )
      .unique();
    const rewriteCalls = row?.rewriteCalls ?? 0;
    const chatCalls = row?.chatCalls ?? 0;
    const count = rewriteCalls + chatCalls;
    const limit = DAILY_AI_DOC_LIMIT;
    return {
      count,
      rewriteCalls,
      chatCalls,
      limit,
      dateKey,
      remaining: Math.max(0, limit - count),
    };
  },
});

/** Combined AI budget for any viewer authorized on this document (creator or signer). */
export const getAiUsageBudget = query({
  args: {
    documentId: v.id("documents"),
    viewerEmail: v.string(),
    signingRecipientId: v.optional(v.id("recipients")),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;

    if (args.signingRecipientId === undefined) {
      if (
        doc.createdBy.trim().toLowerCase() !== args.viewerEmail.trim().toLowerCase()
      ) {
        return null;
      }
    } else {
      const r = await ctx.db.get(args.signingRecipientId);
      if (
        !r ||
        r.documentId !== doc._id ||
        r.email.trim().toLowerCase() !== args.viewerEmail.trim().toLowerCase()
      ) {
        return null;
      }
    }

    const dateKey = utcYmd();
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", dateKey),
      )
      .unique();
    const rewriteCalls = row?.rewriteCalls ?? 0;
    const chatCalls = row?.chatCalls ?? 0;
    const count = rewriteCalls + chatCalls;
    const limit = DAILY_AI_DOC_LIMIT;
    return {
      count,
      limit,
      remaining: Math.max(0, limit - count),
      dateKey,
    };
  },
});

export const incrementRewriteUsageInternal = internalMutation({
  args: {
    documentId: v.id("documents"),
    dateKey: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", args.dateKey),
      )
      .unique();
    if (row) {
      await ctx.db.patch(row._id, {
        rewriteCalls: row.rewriteCalls + 1,
      });
    } else {
      await ctx.db.insert("documentAiUsage", {
        documentId: args.documentId,
        dateKey: args.dateKey,
        rewriteCalls: 1,
        chatCalls: 0,
      });
    }
  },
});

export const incrementChatUsageInternal = internalMutation({
  args: {
    documentId: v.id("documents"),
    dateKey: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", args.dateKey),
      )
      .unique();
    if (row) {
      await ctx.db.patch(row._id, {
        chatCalls: (row.chatCalls ?? 0) + 1,
      });
    } else {
      await ctx.db.insert("documentAiUsage", {
        documentId: args.documentId,
        dateKey: args.dateKey,
        rewriteCalls: 0,
        chatCalls: 1,
      });
    }
  },
});

export const getAiBudgetForDocumentInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
  },
  handler: async (ctx, args) => {
    const dateKey = utcYmd();
    const row = await ctx.db
      .query("documentAiUsage")
      .withIndex("by_document_date", (q) =>
        q.eq("documentId", args.documentId).eq("dateKey", dateKey),
      )
      .unique();
    const rewriteCalls = row?.rewriteCalls ?? 0;
    const chatCalls = row?.chatCalls ?? 0;
    const count = rewriteCalls + chatCalls;
    const limit = DAILY_AI_DOC_LIMIT;
    return {
      count,
      dateKey,
      remaining: Math.max(0, limit - count),
      limit,
    };
  },
});

export const getRewriteDocContextInternal = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== args.createdByEmail.trim()) {
      return null;
    }
    return {
      extractedFullText: doc.extractedFullText ?? "",
    };
  },
});

export const getDocumentForAppendAddendum = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== args.createdByEmail.trim()) {
      return null;
    }
    if (doc.status !== "draft") return null;
    return {
      storageId: doc.storageId,
      pageCount: doc.pageCount ?? 1,
    };
  },
});

export const finalizeAddendumPdf = internalMutation({
  args: {
    documentId: v.id("documents"),
    newStorageId: v.id("_storage"),
    pageCount: v.number(),
    extractedFullText: v.string(),
    extractedPageTexts: v.array(v.string()),
    documentHash: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.documentId, {
      storageId: args.newStorageId,
      pageCount: args.pageCount,
      extractedFullText: args.extractedFullText,
      extractedPageTexts: args.extractedPageTexts,
      documentHash: args.documentHash,
      aiAnalysisPending: true,
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "document.addendum_added",
      timestamp: Date.now(),
      metadata: { pageCount: args.pageCount },
    });
  },
});

export const getDocumentForRedlineGeneration = internalQuery({
  args: {
    documentId: v.id("documents"),
    createdByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim() !== args.createdByEmail.trim()) {
      return null;
    }
    if (doc.status !== "draft") return null;
    return {
      extractedFullText: doc.extractedFullText ?? "",
      extractedPageTexts: doc.extractedPageTexts ?? [],
      reviewPerspective: doc.reviewPerspective,
      redlinesLastGeneratedAt: doc.redlinesLastGeneratedAt,
      title: doc.title,
    };
  },
});

export const finalizeRedlineApplyPdf = internalMutation({
  args: {
    documentId: v.id("documents"),
    newStorageId: v.id("_storage"),
    pageCount: v.number(),
    extractedFullText: v.string(),
    extractedPageTexts: v.array(v.string()),
    documentHash: v.string(),
    appliedRedlineIds: v.array(v.id("redlines")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.documentId, {
      storageId: args.newStorageId,
      pageCount: args.pageCount,
      extractedFullText: args.extractedFullText,
      extractedPageTexts: args.extractedPageTexts,
      documentHash: args.documentHash,
      aiAnalysisPending: true,
    });
    for (const id of args.appliedRedlineIds) {
      await ctx.db.patch(id, { appliedAt: now });
    }
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "redline.applied",
      timestamp: now,
      metadata: {
        redlineIds: args.appliedRedlineIds,
        count: args.appliedRedlineIds.length,
      },
    });
  },
});
