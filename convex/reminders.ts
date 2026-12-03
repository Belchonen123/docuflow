import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  action,
  mutation,
  query,
} from "./_generated/server";
import { reminderScheduleValidator } from "./validators";
import { requireUserEmail } from "./lib/requireAuth";

const HOUR_MS = 60 * 60 * 1000;

export const DEFAULT_REMINDER_SCHEDULE: {
  enabled: boolean;
  intervals: number[];
  channel: "email" | "sms" | "both";
  stopAfterReminders: number;
} = {
  enabled: true,
  intervals: [24, 72, 168],
  channel: "email",
  stopAfterReminders: 3,
};

export function resolveReminderSchedule(
  doc: Doc<"documents">,
): typeof DEFAULT_REMINDER_SCHEDULE {
  const rs = doc.reminderSchedule;
  if (!rs) return { ...DEFAULT_REMINDER_SCHEDULE };
  return {
    enabled: rs.enabled,
    intervals:
      rs.intervals.length > 0 ? [...rs.intervals] : [...DEFAULT_REMINDER_SCHEDULE.intervals],
    channel: rs.channel,
    stopAfterReminders: Math.max(1, rs.stopAfterReminders),
  };
}

function signingUrls(accessToken: string): {
  signingUrl: string;
  stopRemindersUrl: string;
  shortLink: string;
} {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const signingUrl = `${base}/sign/${accessToken}`;
  const stopRemindersUrl = `${base}/sign/${accessToken}/stop-reminders`;
  const shortLink = signingUrl;
  return { signingUrl, stopRemindersUrl, shortLink };
}

export const isSmsConfigured = query({
  args: {},
  handler: async () => {
    return Boolean(
      process.env.TELNYX_API_KEY?.trim() && process.env.TELNYX_FROM_NUMBER?.trim(),
    );
  },
});

/** Documents actively out for signature (for cron). */
export const listReminderEligibleDocuments = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out: Doc<"documents">[] = [];
    for (const status of ["sent", "partially_signed"] as const) {
      const batch = await ctx.db
        .query("documents")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
      out.push(...batch);
    }
    return out;
  },
});

export const getSentAtFallbackFromAudit = internalQuery({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const events = await ctx.db
      .query("auditLog")
      .withIndex("by_document", (q) => q.eq("documentId", args.documentId))
      .collect();
    const sent = events.find(
      (e) =>
        e.event === "document.sent" || e.event === "document.sent_in_person",
    );
    return sent?.timestamp ?? null;
  },
});

function recipientAwaitingSignature(r: Doc<"recipients">): boolean {
  if (
    r.status === "signed" ||
    r.status === "declined" ||
    r.status === "skipped"
  ) {
    return false;
  }
  return (
    r.status === "pending" ||
    r.status === "notified" ||
    r.status === "viewed"
  );
}

export const checkAndSendReminders = internalAction({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.runQuery(
      internal.reminders.listReminderEligibleDocuments,
      {},
    );
    const now = Date.now();

    for (const doc of docs) {
      const schedule = resolveReminderSchedule(doc);
      if (!schedule.enabled) continue;
      if (doc.expiresAt !== undefined && doc.expiresAt <= now) continue;

      let sentAt = doc.sentAt;
      if (sentAt === undefined) {
        sentAt =
          (await ctx.runQuery(internal.reminders.getSentAtFallbackFromAudit, {
            documentId: doc._id,
          })) ?? undefined;
      }
      if (sentAt === undefined) continue;

      const recipients = await ctx.runQuery(
        internal.documents.getRecipientsInternal,
        { documentId: doc._id },
      );

      for (const r of recipients) {
        if (!recipientAwaitingSignature(r)) continue;
        if (r.remindersStopped === true) continue;
        const failures = r.reminderFailureCount ?? 0;
        if (failures >= 2) continue;

        const rc = r.reminderCount ?? 0;
        if (rc >= schedule.stopAfterReminders) continue;
        if (rc >= schedule.intervals.length) continue;

        const intervalHours = schedule.intervals[rc];
        if (intervalHours === undefined) continue;

        if (now < sentAt + intervalHours * HOUR_MS) continue;

        await ctx.runAction(internal.reminders.deliverReminderPayload, {
          documentId: doc._id,
          recipientId: r._id,
          mode: "scheduled" as const,
          reminderNumber: rc + 1,
        });
      }
    }
  },
});

export const deliverReminderPayload = internalAction({
  args: {
    documentId: v.id("documents"),
    recipientId: v.id("recipients"),
    mode: v.union(v.literal("scheduled"), v.literal("manual")),
    reminderNumber: v.number(),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(
      internal.documents.getRecipientAndDocForSend,
      {
        recipientId: args.recipientId,
        documentId: args.documentId,
      },
    );
    if (!bundle) return;

    const doc = bundle.document;
    const recipient = bundle.recipient;

    if (
      doc.status !== "sent" &&
      doc.status !== "partially_signed"
    ) {
      return;
    }
    if (doc.expiresAt !== undefined && doc.expiresAt <= Date.now()) {
      return;
    }
    if (!recipientAwaitingSignature(recipient)) return;
    if (recipient.remindersStopped === true) return;

    const schedule = resolveReminderSchedule(doc);
    if (args.mode === "scheduled") {
      if (!schedule.enabled) return;
      const failures = recipient.reminderFailureCount ?? 0;
      if (failures >= 2) return;
      const rc = recipient.reminderCount ?? 0;
      if (rc >= schedule.stopAfterReminders) return;
      if (rc >= schedule.intervals.length) return;
    }

    const channel = schedule.channel;
    const phone = recipient.phone?.trim();
    const mustSendEmail = channel === "email" || channel === "both";
    const mustSendSms = channel === "sms" || channel === "both";
    const smsPossible =
      Boolean(phone) && recipient.smsOptOut !== true;

    const { signingUrl, stopRemindersUrl, shortLink } = signingUrls(
      recipient.accessToken,
    );
    const sentAt =
      doc.sentAt ??
      (await ctx.runQuery(internal.reminders.getSentAtFallbackFromAudit, {
        documentId: doc._id,
      })) ??
      Date.now();
    const daysAgo = Math.max(
      0,
      Math.floor((Date.now() - sentAt) / (24 * 60 * 60 * 1000)),
    );

    let emailOk = !mustSendEmail;
    let smsOk = !mustSendSms;

    try {
      if (mustSendEmail) {
        await ctx.runAction(internal.email.sendReminderScheduleEmail, {
          to: recipient.email,
          recipientName: recipient.name,
          documentTitle: doc.title,
          signingUrl,
          stopRemindersUrl,
          senderName: doc.createdBy,
          daysAgo,
        });
        emailOk = true;
      }
    } catch (e) {
      console.error("reminder email failed", e);
      emailOk = false;
    }

    if (mustSendSms && !smsPossible) {
      smsOk = false;
    }

    try {
      if (mustSendSms && smsPossible && phone) {
        const body = `Reminder: '${doc.title.replace(/'/g, "'")}' is awaiting your signature. ${shortLink}. Reply STOP to opt out.`;
        await ctx.runAction(internal.sms.sendSMS, {
          to: phone,
          body,
        });
        smsOk = true;
      }
    } catch (e) {
      console.error("reminder sms failed", e);
      smsOk = false;
    }

    const success = emailOk && smsOk;

    const metaChannel:
      | "email"
      | "sms"
      | "both" =
      channel === "both"
        ? emailOk && smsOk
          ? "both"
          : emailOk
            ? "email"
            : "sms"
        : channel;

    if (success) {
      await ctx.runMutation(internal.reminders.recordReminderSent, {
        recipientId: args.recipientId,
        documentId: args.documentId,
        reminderNumber: args.reminderNumber,
        channel: metaChannel,
      });
    } else {
      await ctx.runMutation(internal.reminders.recordReminderFailure, {
        recipientId: args.recipientId,
        documentId: args.documentId,
        reminderNumber: args.reminderNumber,
      });
    }
  },
});

export const recordReminderSent = internalMutation({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
    reminderNumber: v.number(),
    channel: v.union(
      v.literal("email"),
      v.literal("sms"),
      v.literal("both"),
    ),
  },
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.recipientId);
    if (!r) return;
    const now = Date.now();
    await ctx.db.patch(args.recipientId, {
      reminderCount: (r.reminderCount ?? 0) + 1,
      lastReminderAt: now,
      reminderFailureCount: 0,
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: "reminder.sent",
      timestamp: now,
      metadata: {
        reminderNumber: args.reminderNumber,
        channel: args.channel,
      },
    });
  },
});

export const recordReminderFailure = internalMutation({
  args: {
    recipientId: v.id("recipients"),
    documentId: v.id("documents"),
    reminderNumber: v.number(),
  },
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.recipientId);
    if (!r) return;
    const now = Date.now();
    const fc = (r.reminderFailureCount ?? 0) + 1;
    await ctx.db.patch(args.recipientId, {
      reminderFailureCount: fc,
      ...(fc >= 2 ? { remindersStopped: true } : {}),
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: "reminder.send_failed",
      timestamp: now,
      metadata: {
        reminderNumber: args.reminderNumber,
        failures: fc,
      },
    });
  },
});

export const patchDocumentReminderSchedule = mutation({
  args: {
    documentId: v.id("documents"),
    reminderSchedule: reminderScheduleValidator,
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim().toLowerCase() !== email.toLowerCase()) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "draft") {
      throw new Error("Reminder schedule can only be edited while draft");
    }
    await ctx.db.patch(args.documentId, {
      reminderSchedule: args.reminderSchedule,
    });
  },
});

export const setDocumentReminderScheduleEnabled = mutation({
  args: {
    documentId: v.id("documents"),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim().toLowerCase() !== email.toLowerCase()) {
      throw new Error("Unauthorized");
    }
    const schedule = resolveReminderSchedule(doc);
    await ctx.db.patch(args.documentId, {
      reminderSchedule: { ...schedule, enabled: args.enabled },
    });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      event: args.enabled ? "reminder.resumed_by_creator" : "reminder.stopped_by_creator",
      timestamp: Date.now(),
      metadata: { scope: "document" },
    });
  },
});

export const setRecipientRemindersStopped = mutation({
  args: {
    documentId: v.id("documents"),
    recipientId: v.id("recipients"),
    stopped: v.boolean(),
  },
  handler: async (ctx, args) => {
    const email = (await requireUserEmail(ctx)).trim();
    const doc = await ctx.db.get(args.documentId);
    if (!doc || doc.createdBy.trim().toLowerCase() !== email.toLowerCase()) {
      throw new Error("Unauthorized");
    }
    const r = await ctx.db.get(args.recipientId);
    if (!r || r.documentId !== args.documentId) {
      throw new Error("Recipient not found");
    }
    await ctx.db.patch(args.recipientId, { remindersStopped: args.stopped });
    await ctx.db.insert("auditLog", {
      documentId: args.documentId,
      recipientId: args.recipientId,
      event: args.stopped
        ? "reminder.stopped_by_creator"
        : "reminder.resumed_by_creator",
      timestamp: Date.now(),
      metadata: { scope: "recipient" },
    });
  },
});

export const optOutRemindersByToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const recipient = await ctx.db
      .query("recipients")
      .withIndex("by_token", (q) => q.eq("accessToken", args.token.trim()))
      .unique();
    if (!recipient) {
      throw new Error("invalid_token");
    }
    await ctx.db.patch(recipient._id, { remindersStopped: true });
    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "reminder.recipient_opted_out",
      timestamp: Date.now(),
    });
    return { ok: true as const };
  },
});

export const sendManualReminder = action({
  args: {
    documentId: v.id("documents"),
    recipientId: v.id("recipients"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc) throw new Error("Document not found");
    if (
      doc.createdBy.trim().toLowerCase() !==
      (await requireUserEmail(ctx)).trim().toLowerCase()
    ) {
      throw new Error("Unauthorized");
    }
    if (doc.status !== "sent" && doc.status !== "partially_signed") {
      throw new Error("Document is not out for signature");
    }
    if (doc.expiresAt !== undefined && doc.expiresAt <= Date.now()) {
      throw new Error("Document has expired");
    }

    const recipient = await ctx.runQuery(
      internal.documents.getRecipientInternal,
      { id: args.recipientId },
    );
    if (!recipient || recipient.documentId !== args.documentId) {
      throw new Error("Recipient not found");
    }
    if (
      recipient.status !== "pending" &&
      recipient.status !== "notified" &&
      recipient.status !== "viewed"
    ) {
      throw new Error("Recipient cannot receive reminders in their current status");
    }

    const rc = recipient.reminderCount ?? 0;
    const reminderNumber = rc + 1;

    await ctx.runAction(internal.reminders.deliverReminderPayload, {
      documentId: args.documentId,
      recipientId: args.recipientId,
      mode: "manual",
      reminderNumber,
    });
  },
});
