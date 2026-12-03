import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  internalAction,
  mutation,
  query,
} from "./_generated/server";
import {
  hashKbaAnswer,
  hashOtpCode,
} from "./lib/kbaHash";
import { requireUserEmail } from "./lib/requireAuth";

const OTP_EXP_MS = 10 * 60 * 1000;
const MAX_OTP_SENDS_PER_HOUR = 3;
const MAX_VERIFY_ATTEMPTS = 5;

const verificationMethodV = v.union(
  v.literal("none"),
  v.literal("sms"),
  v.literal("kba"),
);

async function recipientFromToken(
  ctx: { db: MutationCtx["db"] },
  token: string,
): Promise<Doc<"recipients"> | null> {
  return await ctx.db
    .query("recipients")
    .withIndex("by_token", (q) => q.eq("accessToken", token.trim()))
    .unique();
}

async function assertCreatorForRecipient(
  ctx: MutationCtx,
  recipientId: Id<"recipients">,
): Promise<Doc<"recipients">> {
  const creatorEmail = (await requireUserEmail(ctx)).trim();
  const recipient = await ctx.db.get(recipientId);
  if (!recipient) {
    throw new Error("recipient_not_found");
  }
  const doc = await ctx.db.get(recipient.documentId);
  if (!doc || doc.createdBy.trim() !== creatorEmail.trim()) {
    throw new Error("forbidden");
  }
  if (doc.status !== "draft") {
    throw new Error("document_not_draft");
  }
  return recipient;
}

async function recordVerificationFailure(
  ctx: MutationCtx,
  recipient: Doc<"recipients">,
  documentId: Id<"documents">,
  auditEvent: string,
): Promise<{ locked: boolean; attempts: number; remaining: number }> {
  const attempts = (recipient.verificationAttempts ?? 0) + 1;
  const locked = attempts >= MAX_VERIFY_ATTEMPTS;
  await ctx.db.patch(recipient._id, {
    verificationAttempts: attempts,
    ...(locked ? { verificationLocked: true } : {}),
  });
  await ctx.db.insert("auditLog", {
    documentId,
    recipientId: recipient._id,
    event: auditEvent,
    timestamp: Date.now(),
    metadata: { attempts },
  });
  if (locked) {
    await ctx.db.insert("auditLog", {
      documentId,
      recipientId: recipient._id,
      event: "verification.locked",
      timestamp: Date.now(),
      metadata: { attempts },
    });
  }
  const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - attempts);
  return { locked, attempts, remaining };
}

/** Telnyx env present — used by editor to show SMS option. */
export const smsConfigurationStatus = query({
  args: {},
  handler: async () => {
    const configured =
      !!process.env.TELNYX_API_KEY?.trim() &&
      !!process.env.TELNYX_FROM_NUMBER?.trim();
    return { configured };
  },
});

export const sendSmsCode = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) throw new Error("invalid_token");
    const method = recipient.verificationMethod ?? "none";
    if (method !== "sms") throw new Error("verification_method_mismatch");
    if (recipient.verificationLocked === true) {
      throw new Error("locked");
    }
    if (!recipient.phone?.trim()) throw new Error("missing_phone");

    const apiKey = process.env.TELNYX_API_KEY;
    const fromNum = process.env.TELNYX_FROM_NUMBER;
    if (!apiKey?.trim() || !fromNum?.trim()) {
      throw new Error("sms_not_configured");
    }

    const now = Date.now();
    const hourAgo = now - 60 * 60 * 1000;
    const rows = await ctx.db
      .query("verificationCodes")
      .withIndex("by_recipient", (q) =>
        q.eq("recipientId", recipient._id),
      )
      .collect();
    const recentSends = rows.filter((r) => r.createdAt >= hourAgo);
    if (recentSends.length >= MAX_OTP_SENDS_PER_HOUR) {
      throw new Error("rate_limited");
    }

    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(
      6,
      "0",
    );
    const codeHash = await hashOtpCode(code);

    await ctx.db.insert("verificationCodes", {
      recipientId: recipient._id,
      codeHash,
      expiresAt: now + OTP_EXP_MS,
      consumed: false,
      createdAt: now,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "verification.code_sent",
      timestamp: now,
    });

    await ctx.scheduler.runAfter(0, internal.identityVerification.deliverOtpSms, {
      to: recipient.phone.trim(),
      body: `Your signing verification code is: ${code}. It expires in 10 minutes.`,
    });

    return { ok: true as const };
  },
});

export const deliverOtpSms = internalAction({
  args: {
    to: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.runAction(internal.sms.sendSMS, {
      to: args.to,
      body: args.body,
    });
  },
});

export const verifySmsCode = mutation({
  args: {
    token: v.string(),
    code: v.string(),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) throw new Error("invalid_token");
    const method = recipient.verificationMethod ?? "none";
    if (method !== "sms") throw new Error("verification_method_mismatch");
    if (recipient.verificationLocked === true) {
      return { status: "locked" as const };
    }
    const trimmed = args.code.replace(/\D/g, "").slice(0, 6);
    if (trimmed.length !== 6) {
      const fail = await recordVerificationFailure(
        ctx,
        recipient,
        recipient.documentId,
        "verification.code_failed",
      );
      return fail.locked
        ? ({ status: "locked" as const })
        : ({
            status: "failed" as const,
            remaining: fail.remaining,
          });
    }

    const inputHash = await hashOtpCode(trimmed);
    const now = Date.now();
    const rows = await ctx.db
      .query("verificationCodes")
      .withIndex("by_recipient", (q) =>
        q.eq("recipientId", recipient._id),
      )
      .collect();

    const candidates = rows
      .filter(
        (r) =>
          !r.consumed &&
          r.expiresAt > now &&
          r.codeHash === inputHash,
      )
      .sort((a, b) => b.createdAt - a.createdAt);

    const match = candidates[0];
    if (!match) {
      const fail = await recordVerificationFailure(
        ctx,
        recipient,
        recipient.documentId,
        "verification.code_failed",
      );
      return fail.locked
        ? ({ status: "locked" as const })
        : ({
            status: "failed" as const,
            remaining: fail.remaining,
          });
    }

    await ctx.db.patch(match._id, { consumed: true });
    await ctx.db.patch(recipient._id, {
      verifiedAt: now,
      verificationAttempts: 0,
      verificationLocked: false,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "verification.code_verified",
      timestamp: now,
    });

    return { status: "verified" as const };
  },
});

export const verifyKbaAnswer = mutation({
  args: {
    token: v.string(),
    answer: v.string(),
  },
  handler: async (ctx, args) => {
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) throw new Error("invalid_token");
    const method = recipient.verificationMethod ?? "none";
    if (method !== "kba") throw new Error("verification_method_mismatch");
    if (recipient.verificationLocked === true) {
      return { status: "locked" as const };
    }
    const expectedHash = recipient.verificationKbaAnswerHash;
    if (!expectedHash?.trim()) {
      throw new Error("kba_not_configured");
    }

    const actualHash = await hashKbaAnswer(args.answer);
    const now = Date.now();

    if (actualHash !== expectedHash) {
      const fail = await recordVerificationFailure(
        ctx,
        recipient,
        recipient.documentId,
        "verification.code_failed",
      );
      return fail.locked
        ? ({ status: "locked" as const })
        : ({
            status: "failed" as const,
            remaining: fail.remaining,
          });
    }

    await ctx.db.patch(recipient._id, {
      verifiedAt: now,
      verificationAttempts: 0,
      verificationLocked: false,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "verification.code_verified",
      timestamp: now,
      metadata: { via: "kba" },
    });

    return { status: "verified" as const };
  },
});

export const devBypassVerification = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (process.env.DEV_BYPASS_IDENTITY_VERIFICATION !== "true") {
      throw new Error("forbidden");
    }
    const recipient = await recipientFromToken(ctx, args.token);
    if (!recipient) throw new Error("invalid_token");
    const method = recipient.verificationMethod ?? "none";
    if (method !== "sms" && method !== "kba") {
      throw new Error("verification_not_required");
    }
    const now = Date.now();
    await ctx.db.patch(recipient._id, {
      verifiedAt: now,
      verificationAttempts: 0,
      verificationLocked: false,
    });
    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: recipient._id,
      event: "verification.code_verified",
      timestamp: now,
      metadata: { devBypass: true },
    });
    return { ok: true as const };
  },
});

export const unlockRecipientVerification = mutation({
  args: {
    recipientId: v.id("recipients"),
  },
  handler: async (ctx, args) => {
    const recipient = await assertCreatorForRecipient(
      ctx,
      args.recipientId,
    );

    await ctx.db.patch(args.recipientId, {
      verificationAttempts: 0,
      verificationLocked: false,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: args.recipientId,
      event: "verification.unlock_by_creator",
      timestamp: Date.now(),
    });

    return { ok: true as const };
  },
});

export const updateRecipientVerificationByCreator = mutation({
  args: {
    recipientId: v.id("recipients"),
    verificationMethod: verificationMethodV,
    phone: v.optional(v.string()),
    verificationKbaQuestion: v.optional(v.string()),
    verificationKbaAnswerHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const recipientRow = await assertCreatorForRecipient(
      ctx,
      args.recipientId,
    );

    const method = args.verificationMethod;
    if (method === "sms") {
      const phone = args.phone?.trim();
      if (!phone) throw new Error("sms_requires_phone");
    }
    if (method === "kba") {
      const q = args.verificationKbaQuestion?.trim();
      const h = args.verificationKbaAnswerHash?.trim();
      if (!q || !h) throw new Error("kba_requires_question_and_answer_hash");
    }

    const patch: Partial<Doc<"recipients">> = {
      verificationMethod: method === "none" ? undefined : method,
      verifiedAt: undefined,
      verificationAttempts: 0,
      verificationLocked: false,
    };

    if (method === "sms") {
      patch.phone = args.phone?.trim();
      patch.verificationKbaQuestion = undefined;
      patch.verificationKbaAnswerHash = undefined;
    } else if (method === "kba") {
      patch.verificationKbaQuestion = args.verificationKbaQuestion?.trim();
      patch.verificationKbaAnswerHash = args.verificationKbaAnswerHash?.trim();
    } else {
      patch.verificationKbaQuestion = undefined;
      patch.verificationKbaAnswerHash = undefined;
    }

    await ctx.db.patch(args.recipientId, patch);

    await ctx.db.insert("auditLog", {
      documentId: recipientRow.documentId,
      recipientId: args.recipientId,
      event: "verification.settings_updated",
      timestamp: Date.now(),
      metadata: { method: args.verificationMethod },
    });

    return { ok: true as const };
  },
});
