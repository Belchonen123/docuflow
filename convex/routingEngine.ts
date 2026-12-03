import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { requireUserEmail } from "./lib/requireAuth";

const routingTriggerValidator = v.object({
  fieldRoleOrId: v.string(),
  operator: v.union(
    v.literal("equals"),
    v.literal("not_equals"),
    v.literal("greater_than"),
    v.literal("less_than"),
    v.literal("contains"),
    v.literal("is_checked"),
    v.literal("is_unchecked"),
  ),
  value: v.optional(v.string()),
});

const routingActionValidator = v.object({
  type: v.union(
    v.literal("insert_recipient"),
    v.literal("skip_recipient"),
    v.literal("require_field"),
  ),
  recipientName: v.optional(v.string()),
  recipientEmail: v.optional(v.string()),
  recipientRole: v.optional(v.string()),
  insertAfterRole: v.optional(v.string()),
  targetRole: v.optional(v.string()),
  targetFieldKey: v.optional(v.string()),
});

export function templateFieldKey(role: string, label: string): string {
  return `${role.trim()}|${label.trim()}`;
}

function randomRecipientAccessToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function resolveTriggerField(
  key: string,
  fields: Doc<"signatureFields">[],
  recipientsById: Map<Id<"recipients">, Doc<"recipients">>,
): Doc<"signatureFields"> | null {
  const trimmed = key.trim();
  const byId = fields.find((f) => String(f._id) === trimmed);
  if (byId) return byId;

  const pipe = trimmed.indexOf("|");
  if (pipe <= 0) return null;
  const role = trimmed.slice(0, pipe).trim();
  const label = trimmed.slice(pipe + 1).trim();
  if (!role || !label) return null;

  for (const f of fields) {
    if (!f.recipientId) continue;
    const rec = recipientsById.get(f.recipientId);
    const sr = rec?.signingRole?.trim().toLowerCase();
    const fl = f.fieldLabel?.trim().toLowerCase();
    if (
      sr === role.toLowerCase() &&
      fl === label.toLowerCase()
    ) {
      return f;
    }
  }
  return null;
}

function resolveTargetField(
  key: string,
  fields: Doc<"signatureFields">[],
  recipientsById: Map<Id<"recipients">, Doc<"recipients">>,
): Doc<"signatureFields"> | null {
  return resolveTriggerField(key, fields, recipientsById);
}

function matchesOperator(
  field: Doc<"signatureFields">,
  op: Doc<"routingRules">["trigger"]["operator"],
  compare?: string,
): boolean {
  const raw = (field.value ?? "").trim();
  const cmp = (compare ?? "").trim();

  switch (op) {
    case "is_checked":
      return raw === "true";
    case "is_unchecked":
      return raw !== "true";
    case "contains":
      return raw.toLowerCase().includes(cmp.toLowerCase());
    case "equals":
      return raw === cmp;
    case "not_equals":
      return raw !== cmp;
    case "greater_than": {
      const a = parseFloat(raw.replace(/,/g, ""));
      const b = parseFloat(cmp.replace(/,/g, ""));
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      return a > b;
    }
    case "less_than": {
      const a = parseFloat(raw.replace(/,/g, ""));
      const b = parseFloat(cmp.replace(/,/g, ""));
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      return a < b;
    }
    default:
      return false;
  }
}

function resolveRecipientByRef(
  ref: string | undefined,
  recipients: Doc<"recipients">[],
): Doc<"recipients"> | null {
  if (ref === undefined) return null;
  const s = ref.trim();
  if (!s) return null;

  if (/^\d+$/.test(s)) {
    const ord = parseInt(s, 10);
    return recipients.find((r) => r.order === ord) ?? null;
  }

  const lower = s.toLowerCase();
  return (
    recipients.find(
      (r) =>
        (r.signingRole?.trim().toLowerCase() === lower) ||
        r.name.trim().toLowerCase() === lower,
    ) ?? null
  );
}

/** Bump every recipient with order >= `fromOrder` up by one (descending order avoids collisions). */
async function bumpRecipientOrdersFromInclusive(
  ctx: MutationCtx,
  documentId: Id<"documents">,
  fromOrder: number,
): Promise<void> {
  const recs = await ctx.db
    .query("recipients")
    .withIndex("by_document", (q) => q.eq("documentId", documentId))
    .collect();
  const toBump = recs
    .filter((r) => r.order >= fromOrder)
    .sort((a, b) => b.order - a.order);
  for (const r of toBump) {
    await ctx.db.patch(r._id, { order: r.order + 1 });
  }
}

/** Loads rules and evaluates triggers; applies actions. Called after field values are saved during signing submit. */
export async function evaluateRules(ctx: MutationCtx, args: {
  documentId: Id<"documents">;
  submissionRecipientId: Id<"recipients">;
}): Promise<void> {
  const doc = await ctx.db.get(args.documentId);
  if (!doc || doc.status === "draft" || doc.status === "voided") return;

  const rules = await ctx.db
    .query("routingRules")
    .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
    .collect();

  const recipients = await ctx.db
    .query("recipients")
    .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
    .collect();
  recipients.sort((a, b) => a.order - b.order);

  const fields = await ctx.db
    .query("signatureFields")
    .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
    .collect();

  const recipientsById = new Map(
    recipients.map((r) => [r._id, r] as const),
  );

  const auditEvents = await ctx.db
    .query("auditLog")
    .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
    .collect();

  const sortedRules = [...rules].filter((r) => r.enabled).sort((a, b) =>
    String(a._id).localeCompare(String(b._id)),
  );

  for (const rule of sortedRules) {
    const triggerField = resolveTriggerField(
      rule.trigger.fieldRoleOrId,
      fields,
      recipientsById,
    );
    if (!triggerField) continue;

    if (
      !matchesOperator(
        triggerField,
        rule.trigger.operator,
        rule.trigger.value,
      )
    ) {
      continue;
    }

    const alreadyForSubmission = auditEvents.some(
      (e) =>
        e.event === "routing.rule_fired" &&
        e.metadata?.ruleId === rule._id &&
        e.metadata?.submissionRecipientId === args.submissionRecipientId,
    );
    if (alreadyForSubmission) continue;

    if (rule.action.type === "insert_recipient") {
      const insertTotal = auditEvents.filter(
        (e) =>
          e.event === "routing.rule_fired" &&
          e.metadata?.ruleId === rule._id &&
          e.metadata?.actionType === "insert_recipient",
      ).length;
      if (insertTotal >= 5) continue;
    }

    const action = rule.action;

    if (action.type === "insert_recipient") {
      const name = action.recipientName?.trim() ?? "";
      const email = action.recipientEmail?.trim() ?? "";
      if (!name || !email) continue;

      const anchor = resolveRecipientByRef(
        action.insertAfterRole,
        recipients,
      );
      const pageCount = Math.max(1, doc.pageCount ?? 1);

      let insertOrder: number;
      let emailImmediately = false;

      if (!anchor) {
        const maxOrder = recipients.reduce((m, r) => Math.max(m, r.order), -1);
        insertOrder = maxOrder + 1;
        emailImmediately = true;
      } else if (anchor.status === "signed" || anchor.status === "skipped") {
        const maxOrder = recipients.reduce((m, r) => Math.max(m, r.order), -1);
        insertOrder = maxOrder + 1;
        emailImmediately = true;
      } else {
        insertOrder = anchor.order + 1;
      }

      await bumpRecipientOrdersFromInclusive(ctx, args.documentId, insertOrder);

      const newId = await ctx.db.insert("recipients", {
        documentId: args.documentId,
        name,
        email,
        order: insertOrder,
        accessToken: randomRecipientAccessToken(),
        status: "pending",
        ...(action.recipientRole?.trim()
          ? { signingRole: action.recipientRole.trim() }
          : {}),
      });

      await ctx.db.insert("signatureFields", {
        documentId: args.documentId,
        recipientId: newId,
        type: "signature",
        page: pageCount,
        x: 25,
        y: 82,
        width: 35,
        height: 8,
        required: true,
      });

      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        recipientId: newId,
        event: "recipient.added",
        timestamp: Date.now(),
        metadata: { source: "routing.insert_recipient" },
      });

      const reloadRecipients = await ctx.db
        .query("recipients")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      recipients.length = 0;
      recipients.push(...reloadRecipients);
      recipients.sort((a, b) => a.order - b.order);
      recipientsById.clear();
      for (const r of recipients) {
        recipientsById.set(r._id, r);
      }

      const freshFields = await ctx.db
        .query("signatureFields")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      fields.length = 0;
      fields.push(...freshFields);

      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        event: "routing.rule_fired",
        timestamp: Date.now(),
        metadata: {
          ruleId: rule._id,
          ruleName: rule.name,
          action: rule.action,
          actionType: "insert_recipient",
          submissionRecipientId: args.submissionRecipientId,
        },
      });

      const freshAudit = await ctx.db
        .query("auditLog")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      auditEvents.length = 0;
      auditEvents.push(...freshAudit);

      if (
        emailImmediately &&
        (doc.status === "sent" || doc.status === "partially_signed")
      ) {
        await ctx.scheduler.runAfter(0, internal.documents.sendRecipientEmail, {
          recipientId: newId,
          documentId: args.documentId,
        });
      }
    } else if (action.type === "skip_recipient") {
      const target = resolveRecipientByRef(action.targetRole, recipients);
      if (
        !target ||
        target.status === "signed" ||
        target.status === "skipped"
      ) {
        continue;
      }

      await ctx.db.patch(target._id, { status: "skipped" });

      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        recipientId: target._id,
        event: "recipient.skipped_by_routing",
        timestamp: Date.now(),
      });

      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        event: "routing.rule_fired",
        timestamp: Date.now(),
        metadata: {
          ruleId: rule._id,
          ruleName: rule.name,
          action: rule.action,
          actionType: "skip_recipient",
          submissionRecipientId: args.submissionRecipientId,
        },
      });

      const again = await ctx.db
        .query("recipients")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      recipients.length = 0;
      recipients.push(...again);
      recipients.sort((a, b) => a.order - b.order);
      for (const r of recipients) {
        recipientsById.set(r._id, r);
      }

      const skipAudit = await ctx.db
        .query("auditLog")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      auditEvents.length = 0;
      auditEvents.push(...skipAudit);
    } else if (action.type === "require_field") {
      const fk = action.targetFieldKey?.trim() ?? "";
      if (!fk) continue;

      const tf = resolveTargetField(fk, fields, recipientsById);
      if (!tf || tf.required) {
        continue;
      }

      await ctx.db.patch(tf._id, { required: true });

      const fieldRecipient = tf.recipientId
        ? recipientsById.get(tf.recipientId)
        : undefined;

      await ctx.db.insert("auditLog", {
        documentId: args.documentId,
        event: "routing.rule_fired",
        timestamp: Date.now(),
        metadata: {
          ruleId: rule._id,
          ruleName: rule.name,
          action: rule.action,
          actionType: "require_field",
          submissionRecipientId: args.submissionRecipientId,
        },
      });

      if (
        fieldRecipient &&
        (fieldRecipient.status === "notified" ||
          fieldRecipient.status === "viewed")
      ) {
        await ctx.scheduler.runAfter(0, internal.documents.sendReminderEmail, {
          recipientId: fieldRecipient._id,
        });
      }

      const rfAudit = await ctx.db
        .query("auditLog")
        .withIndex("by_document", (q) =>
          q.eq("documentId", args.documentId),
        )
        .collect();
      auditEvents.length = 0;
      auditEvents.push(...rfAudit);
    }
  }
}

export const evaluateRoutingRules = internalMutation({
  args: {
    documentId: v.id("documents"),
    submissionRecipientId: v.id("recipients"),
  },
  handler: async (ctx, args) => {
    await evaluateRules(ctx, args);
  },
});

function assertExclusiveScope(args: {
  documentId?: Id<"documents">;
  templateId?: Id<"templates">;
}): void {
  const hasDoc = args.documentId !== undefined;
  const hasTpl = args.templateId !== undefined;
  if (hasDoc === hasTpl) {
    throw new Error("routing_rule_scope_invalid");
  }
}

async function assertDocCreator(
  ctx: MutationCtx,
  documentId: Id<"documents">,
  email: string,
): Promise<void> {
  const doc = await ctx.db.get(documentId);
  if (!doc || doc.createdBy.trim().toLowerCase() !== email.toLowerCase()) {
    throw new Error("Unauthorized");
  }
}

async function assertTemplateCreator(
  ctx: MutationCtx,
  templateId: Id<"templates">,
  email: string,
): Promise<void> {
  const t = await ctx.db.get(templateId);
  if (!t || t.createdByEmail.trim().toLowerCase() !== email.toLowerCase()) {
    throw new Error("Unauthorized");
  }
}

export const listForDocument = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim().toLowerCase() !== email.toLowerCase()) {
      return [];
    }
    const rows = await ctx.db
      .query("routingRules")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    return rows.sort((a, b) => String(a._id).localeCompare(String(b._id)));
  },
});

export const listForTemplate = query({
  args: { templateId: v.id("templates") },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const t = await ctx.db.get(args.templateId);
    if (!t || t.createdByEmail.trim().toLowerCase() !== email.toLowerCase()) {
      return [];
    }
    const rows = await ctx.db
      .query("routingRules")
      .withIndex("by_template", (q) => q.eq("templateId", args.templateId))
      .collect();
    return rows.sort((a, b) => String(a._id).localeCompare(String(b._id)));
  },
});

export const createRule = mutation({
  args: {
    documentId: v.optional(v.id("documents")),
    templateId: v.optional(v.id("templates")),
    name: v.string(),
    trigger: routingTriggerValidator,
    action: routingActionValidator,
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    assertExclusiveScope(args);

    if (args.documentId !== undefined) {
      await assertDocCreator(ctx, args.documentId, email);
      const doc = await ctx.db.get(args.documentId);
      if (doc && doc.status !== "draft") {
        throw new Error("routing_rules_only_in_draft");
      }
    }
    if (args.templateId !== undefined) {
      await assertTemplateCreator(ctx, args.templateId, email);
    }

    return await ctx.db.insert("routingRules", {
      ...(args.documentId !== undefined
        ? { documentId: args.documentId }
        : { templateId: args.templateId }),
      name: args.name.trim(),
      trigger: args.trigger,
      action: args.action,
      enabled: args.enabled,
    });
  },
});

export const updateRule = mutation({
  args: {
    ruleId: v.id("routingRules"),
    name: v.optional(v.string()),
    trigger: v.optional(routingTriggerValidator),
    action: v.optional(routingActionValidator),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const rule = await ctx.db.get(args.ruleId);
    if (!rule) throw new Error("rule_not_found");

    if (rule.documentId !== undefined) {
      await assertDocCreator(ctx, rule.documentId, email);
      const doc = await ctx.db.get(rule.documentId);
      if (doc && doc.status !== "draft") {
        throw new Error("routing_rules_only_in_draft");
      }
    }
    if (rule.templateId !== undefined) {
      await assertTemplateCreator(ctx, rule.templateId, email);
    }

    const patch: Partial<Doc<"routingRules">> = {};
    if (args.name !== undefined) patch.name = args.name.trim();
    if (args.trigger !== undefined) patch.trigger = args.trigger;
    if (args.action !== undefined) patch.action = args.action;
    if (args.enabled !== undefined) patch.enabled = args.enabled;

    await ctx.db.patch(args.ruleId, patch);
  },
});

export const deleteRule = mutation({
  args: { ruleId: v.id("routingRules") },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const rule = await ctx.db.get(args.ruleId);
    if (!rule) throw new Error("rule_not_found");

    if (rule.documentId !== undefined) {
      await assertDocCreator(ctx, rule.documentId, email);
      const doc = await ctx.db.get(rule.documentId);
      if (doc && doc.status !== "draft") {
        throw new Error("routing_rules_only_in_draft");
      }
    }
    if (rule.templateId !== undefined) {
      await assertTemplateCreator(ctx, rule.templateId, email);
    }

    await ctx.db.delete(args.ruleId);
  },
});

export async function copyTemplateRoutingRulesToDocument(
  ctx: MutationCtx,
  templateId: Id<"templates">,
  documentId: Id<"documents">,
  fieldKeyToConvexId: Map<string, Id<"signatureFields">>,
): Promise<void> {
  const rules = await ctx.db
    .query("routingRules")
    .withIndex("by_template", (q) => q.eq("templateId", templateId))
    .collect();

  for (const rule of rules) {
    const trigKey = rule.trigger.fieldRoleOrId.trim();
    const mappedTrig = fieldKeyToConvexId.get(trigKey);

    let nextTrigger = { ...rule.trigger };
    if (mappedTrig !== undefined) {
      nextTrigger = {
        ...rule.trigger,
        fieldRoleOrId: String(mappedTrig),
      };
    }

    let nextAction = rule.action;
    if (
      rule.action.type === "require_field" &&
      rule.action.targetFieldKey?.trim()
    ) {
      const tk = rule.action.targetFieldKey.trim();
      const mappedFk = fieldKeyToConvexId.get(tk);
      if (mappedFk !== undefined) {
        nextAction = {
          ...rule.action,
          targetFieldKey: String(mappedFk),
        };
      }
    }

    await ctx.db.insert("routingRules", {
      documentId,
      name: rule.name,
      trigger: nextTrigger,
      action: nextAction,
      enabled: rule.enabled,
    });
  }
}
