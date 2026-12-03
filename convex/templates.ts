import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  fieldOptionRowValidator,
  fieldValidationValidator,
  reminderScheduleValidator,
} from "./validators";
import { requireUserEmail } from "./lib/requireAuth";
import { DEFAULT_REMINDER_SCHEDULE } from "./reminders";

const templateVariableValidator = v.object({
  key: v.string(),
  label: v.string(),
  type: v.union(
    v.literal("text"),
    v.literal("number"),
    v.literal("date"),
    v.literal("currency"),
    v.literal("select"),
  ),
  required: v.boolean(),
  defaultValue: v.optional(v.string()),
  options: v.optional(v.array(v.string())),
  description: v.optional(v.string()),
  aiSuggested: v.optional(v.boolean()),
});

/** Matches templates.fieldDefinitions in schema.ts */
const templateFieldDefinitionValidator = v.object({
  type: v.string(),
  page: v.number(),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  role: v.string(),
  label: v.string(),
  required: v.boolean(),
  defaultValue: v.optional(v.string()),
  lockedAfterPrefill: v.optional(v.boolean()),
  autoFillToday: v.optional(v.boolean()),
  validation: v.optional(fieldValidationValidator),
  options: v.optional(v.array(fieldOptionRowValidator)),
  groupKey: v.optional(v.string()),
  formula: v.optional(v.string()),
  attachmentMaxMb: v.optional(v.number()),
  attachmentMimeAccept: v.optional(v.string()),
  helpText: v.optional(v.string()),
});

function labelForFieldType(type: string): string {
  const t = type.toLowerCase();
  if (t === "initial") return "Initial";
  if (t === "date") return "Date";
  if (t === "text") return "Text";
  if (t === "checkbox") return "Check";
  return "Signature";
}

function looksLikeEmail(s: string): boolean {
  const t = s.trim();
  return (
    t.includes("@") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)
  );
}

function deriveSignerRoles(recipients: Doc<"recipients">[]): {
  roles: string[];
  roleByRecipientId: Map<Id<"recipients">, string>;
} {
  const sorted = [...recipients].sort((a, b) => a.order - b.order);
  const used = new Set<string>();
  const roles: string[] = [];
  const roleByRecipientId = new Map<Id<"recipients">, string>();
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i]!;
    let base = r.name.trim();
    if (!base || looksLikeEmail(base)) {
      base = `Signer ${i + 1}`;
    }
    let candidate = base;
    let n = 2;
    while (used.has(candidate)) {
      candidate = `${base} (${n})`;
      n += 1;
    }
    used.add(candidate);
    roles.push(candidate);
    roleByRecipientId.set(r._id, candidate);
  }
  return { roles, roleByRecipientId };
}

/** Ensures template roles / defaults never carry obvious signer emails (unit-style guard). */
function assertTemplateHasNoSensitiveDefaults(
  fieldDefinitions: Array<{ role: string; label: string; defaultValue?: string }>,
  roles: string[],
): void {
  for (const role of roles) {
    if (looksLikeEmail(role)) {
      throw new Error(
        "template_pii_check_failed: role must not look like an email",
      );
    }
  }
  for (const f of fieldDefinitions) {
    const dv = f.defaultValue?.trim() ?? "";
    if (dv && looksLikeEmail(dv)) {
      throw new Error(
        "template_pii_check_failed: field default must not look like an email",
      );
    }
  }
}

function randomShareToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function templateWithUrls(ctx: QueryCtx, row: Doc<"templates">) {
  const thumbnailUrl = row.thumbnailStorageId
    ? await ctx.storage.getUrl(row.thumbnailStorageId)
    : null;
  return { ...row, thumbnailUrl };
}

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const email = (await requireUserEmail(ctx)).trim();
    const rows = await ctx.db
      .query("templates")
      .withIndex("by_creator", (q) => q.eq("createdByEmail", email))
      .collect();
    rows.sort((a, b) => b._creationTime - a._creationTime);
    return Promise.all(rows.map((r) => templateWithUrls(ctx, r)));
  },
});

export const listTemplateCategories = query({
  args: {},
  handler: async (ctx) => {
    const email = (await requireUserEmail(ctx)).trim();
    const rows = await ctx.db
      .query("templates")
      .withIndex("by_creator", (q) => q.eq("createdByEmail", email))
      .collect();
    const cats = new Set<string>();
    for (const r of rows) {
      const c = r.category?.trim();
      if (c) cats.add(c);
    }
    return [...cats].sort((a, b) => a.localeCompare(b));
  },
});

export const getTemplate = query({
  args: {
    templateId: v.id("templates"),
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== email) {
      return null;
    }
    const thumbnailUrl = t.thumbnailStorageId
      ? await ctx.storage.getUrl(t.thumbnailStorageId)
      : null;
    const pdfUrl = await ctx.storage.getUrl(t.baseStorageId);
    return { ...t, thumbnailUrl, pdfUrl };
  },
});

/** Public read-only preview for shared links (no auth). */
export const getTemplateByShareToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const token = args.token.trim();
    if (!token) return null;
    const t = await ctx.db
      .query("templates")
      .withIndex("by_share_token", (q) => q.eq("shareToken", token))
      .unique();
    if (!t || t.shareLinkEnabled === false) return null;

    const thumbnailUrl = t.thumbnailStorageId
      ? await ctx.storage.getUrl(t.thumbnailStorageId)
      : null;
    const pdfUrl = await ctx.storage.getUrl(t.baseStorageId);

    return {
      templateId: t._id,
      name: t.name,
      description: t.description,
      pageCount: t.pageCount,
      fieldDefinitions: t.fieldDefinitions,
      roles: t.roles,
      category: t.category,
      thumbnailUrl,
      pdfUrl,
      createdByEmail: t.createdByEmail,
      variables: t.variables ?? [],
    };
  },
});

export const listDocumentsUsingTemplate = query({
  args: { templateId: v.id("templates") },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const tmpl = await ctx.db.get(args.templateId);
    if (!tmpl || tmpl.createdByEmail.trim() !== email) {
      return [];
    }
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_source_template", (q) =>
        q.eq("sourceTemplateId", args.templateId),
      )
      .collect();
    docs.sort((a, b) => b._creationTime - a._creationTime);
    return docs.slice(0, 50).map((d) => ({
      _id: d._id,
      title: d.title,
      status: d.status,
      _creationTime: d._creationTime,
    }));
  },
});

export const createTemplateFromDocument = mutation({
  args: {
    documentId: v.id("documents"),
    name: v.string(),
    description: v.optional(v.string()),
    category: v.optional(v.string()),
    autoDetectVariables: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc) {
      throw new Error("Document not found");
    }
    const allowedStatus =
      doc.status === "draft" ||
      doc.status === "sent" ||
      doc.status === "partially_signed" ||
      doc.status === "completed";
    if (!allowedStatus) {
      throw new Error(
        "Only draft, sent, partially signed, or completed documents can become templates",
      );
    }
    if (doc.createdBy.trim() !== creator) {
      throw new Error("Not authorized");
    }

    const recipients = await ctx.db
      .query("recipients")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();

    const fields = await ctx.db
      .query("signatureFields")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();

    if (recipients.length === 0) {
      throw new Error("Add at least one recipient before saving a template");
    }
    if (fields.length === 0) {
      throw new Error(
        "Place at least one field on the PDF before saving a template",
      );
    }

    const { roles, roleByRecipientId } = deriveSignerRoles(recipients);

    const baseStorageId = doc.storageId;
    const documentHash = doc.documentHash?.trim() ?? "";

    const fieldDefinitions = fields.map((f) => {
      if (f.recipientId === undefined) {
        throw new Error(
          "Assign every field to a recipient before saving a template",
        );
      }
      const role = roleByRecipientId.get(f.recipientId);
      if (!role) {
        throw new Error("Missing role for field recipient");
      }
      const label = f.helpText?.trim() || labelForFieldType(f.type);
      const base = {
        type: f.type,
        page: f.page,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        role,
        label,
        required: f.required,
      };
      return {
        ...base,
        ...(f.type === "date" && f.autoFillToday !== undefined
          ? { autoFillToday: f.autoFillToday }
          : {}),
        ...(f.validation ? { validation: f.validation } : {}),
        ...(f.options && f.options.length > 0 ? { options: f.options } : {}),
        ...(f.groupKey ? { groupKey: f.groupKey } : {}),
        ...(f.formula?.trim() ? { formula: f.formula.trim() } : {}),
        ...(f.attachmentMaxMb !== undefined
          ? { attachmentMaxMb: f.attachmentMaxMb }
          : {}),
        ...(f.attachmentMimeAccept?.trim()
          ? { attachmentMimeAccept: f.attachmentMimeAccept.trim() }
          : {}),
        ...(f.helpText?.trim() ? { helpText: f.helpText.trim() } : {}),
      };
    });

    assertTemplateHasNoSensitiveDefaults(fieldDefinitions, roles);

    const cat = args.category?.trim();

    const templateId = await ctx.db.insert("templates", {
      name: args.name.trim(),
      description: args.description?.trim(),
      ...(cat ? { category: cat } : {}),
      createdByEmail: creator,
      baseStorageId,
      documentHash,
      pageCount: doc.pageCount ?? 1,
      aiAnalysis: doc.aiAnalysis ?? undefined,
      fieldDefinitions,
      roles,
      variables: [],
      reminderSchedule: doc.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE,
      usageCount: 0,
      lastUsedAt: undefined,
    });

    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: "template.created_from_document",
      timestamp: Date.now(),
      metadata: {
        templateId,
        autoDetectVariables: args.autoDetectVariables !== false,
      },
    });

    const wantAi = args.autoDetectVariables !== false;
    const extracted = doc.extractedFullText?.trim() ?? "";
    if (wantAi && extracted.length > 0) {
      await ctx.scheduler.runAfter(
        0,
        internal.aiVariableDetect.detectVariables,
        {
          templateId,
          pdfText: extracted.slice(0, 80_000),
        },
      );
    }

    return templateId;
  },
});

export const setTemplateThumbnail = mutation({
  args: {
    templateId: v.id("templates"),
    thumbnailStorageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    const prev = t.thumbnailStorageId;
    await ctx.db.patch(args.templateId, {
      thumbnailStorageId: args.thumbnailStorageId,
    });
    if (prev && prev !== args.thumbnailStorageId) {
      await ctx.storage.delete(prev);
    }
  },
});

export const updateTemplate = mutation({
  args: {
    templateId: v.id("templates"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    category: v.optional(v.union(v.string(), v.null())),
    fieldDefinitions: v.optional(v.array(templateFieldDefinitionValidator)),
    roles: v.optional(v.array(v.string())),
    variables: v.optional(v.array(templateVariableValidator)),
    reminderSchedule: v.optional(reminderScheduleValidator),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }

    const nextRoles = args.roles ?? t.roles;
    const nextFields = args.fieldDefinitions ?? t.fieldDefinitions;

    if (args.roles !== undefined || args.fieldDefinitions !== undefined) {
      const roleSet = new Set(nextRoles);
      for (const fd of nextFields) {
        if (!roleSet.has(fd.role)) {
          throw new Error(
            `Field "${fd.label}" references unknown role "${fd.role}"`,
          );
        }
      }
    }

    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) patch.name = args.name.trim();
    if (args.description !== undefined) patch.description = args.description.trim();
    if (args.category !== undefined) {
      patch.category =
        args.category === null ? undefined : args.category.trim() || undefined;
    }
    if (args.fieldDefinitions !== undefined) {
      patch.fieldDefinitions = args.fieldDefinitions;
    }
    if (args.roles !== undefined) patch.roles = args.roles;
    if (args.variables !== undefined) patch.variables = args.variables;
    if (args.reminderSchedule !== undefined) {
      patch.reminderSchedule = args.reminderSchedule;
    }

    if (Object.keys(patch).length === 0) return;

    await ctx.db.patch(args.templateId, patch);

    await ctx.db.insert("auditLog", {
      templateId: args.templateId,
      event: "template.updated",
      timestamp: Date.now(),
      metadata: { keys: Object.keys(patch) },
    });
  },
});

export const toggleFavorite = mutation({
  args: { templateId: v.id("templates") },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    await ctx.db.patch(args.templateId, {
      isFavorite: !(t.isFavorite === true),
    });
  },
});

export const duplicateTemplate = mutation({
  args: {
    templateId: v.id("templates"),
    newName: v.string(),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const src = await ctx.db.get(args.templateId);
    if (!src || src.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    const name = args.newName.trim();
    if (!name) {
      throw new Error("Name required");
    }
    return await ctx.db.insert("templates", {
      name,
      description: src.description,
      category: src.category,
      createdByEmail: creator,
      baseStorageId: src.baseStorageId,
      documentHash: src.documentHash,
      pageCount: src.pageCount,
      aiAnalysis: src.aiAnalysis,
      fieldDefinitions: src.fieldDefinitions,
      roles: src.roles,
      variables: src.variables ?? [],
      reminderSchedule: src.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE,
      usageCount: 0,
      lastUsedAt: undefined,
      thumbnailStorageId: src.thumbnailStorageId,
      isFavorite: false,
    });
  },
});

/** Clone a publicly shared template into the current user's library. */
export const saveSharedTemplateToLibrary = mutation({
  args: {
    shareToken: v.string(),
    newName: v.string(),
  },
  handler: async (ctx, args) => {
    const token = args.shareToken.trim();
    const src = await ctx.db
      .query("templates")
      .withIndex("by_share_token", (q) => q.eq("shareToken", token))
      .unique();
    if (!src || src.shareLinkEnabled === false) {
      throw new Error("template_not_found");
    }
    const creator = (await requireUserEmail(ctx)).trim();
    const name = args.newName.trim();
    if (!name) {
      throw new Error("Name required");
    }
    return await ctx.db.insert("templates", {
      name,
      description: src.description,
      category: src.category,
      createdByEmail: creator,
      baseStorageId: src.baseStorageId,
      documentHash: src.documentHash,
      pageCount: src.pageCount,
      aiAnalysis: src.aiAnalysis,
      fieldDefinitions: src.fieldDefinitions,
      roles: src.roles,
      variables: src.variables ?? [],
      reminderSchedule: src.reminderSchedule ?? DEFAULT_REMINDER_SCHEDULE,
      usageCount: 0,
      lastUsedAt: undefined,
      thumbnailStorageId: src.thumbnailStorageId,
      isFavorite: false,
    });
  },
});

/** Update template variables (for editor / detail page). */
export const updateTemplateVariables = mutation({
  args: {
    templateId: v.id("templates"),
    variables: v.array(templateVariableValidator),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    await ctx.db.patch(args.templateId, {
      variables: args.variables,
    });
    await ctx.db.insert("auditLog", {
      templateId: args.templateId,
      event: "template.updated",
      timestamp: Date.now(),
      metadata: { keys: ["variables"] },
    });
  },
});

export const shareTemplate = mutation({
  args: { templateId: v.id("templates") },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    let token = t.shareToken?.trim();
    if (!token) {
      token = randomShareToken();
      await ctx.db.patch(args.templateId, {
        shareToken: token,
        shareLinkEnabled: true,
      });
    } else if (t.shareLinkEnabled === false) {
      await ctx.db.patch(args.templateId, { shareLinkEnabled: true });
    }
    return { token: token! };
  },
});

export const revokeShare = mutation({
  args: { templateId: v.id("templates") },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    await ctx.db.patch(args.templateId, {
      shareToken: undefined,
      shareLinkEnabled: undefined,
      sharedWithEmails: undefined,
    });
  },
});

export const setShareLinkEnabled = mutation({
  args: {
    templateId: v.id("templates"),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    if (!t.shareToken?.trim()) {
      throw new Error("share_token_missing");
    }
    await ctx.db.patch(args.templateId, {
      shareLinkEnabled: args.enabled,
    });
  },
});

export const appendSharedEmails = mutation({
  args: {
    templateId: v.id("templates"),
    emails: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    const merged = [...(t.sharedWithEmails ?? [])];
    const seen = new Set(merged.map((e) => e.trim().toLowerCase()));
    for (const raw of args.emails) {
      const one = raw.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(one)) continue;
      const low = one.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        merged.push(one);
      }
    }
    await ctx.db.patch(args.templateId, {
      sharedWithEmails: merged,
    });
  },
});

export const deleteTemplate = mutation({
  args: {
    templateId: v.id("templates"),
  },
  handler: async (ctx, args) => {
    const creator = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim() !== creator) {
      throw new Error("Template not found");
    }
    if (t.thumbnailStorageId) {
      await ctx.storage.delete(t.thumbnailStorageId);
    }
    await ctx.db.delete(args.templateId);
  },
});
