/**
 * Inbound SMS handling (Telnyx webhook → internal actions).
 *
 * HELP / STOP / unsubscribe flow plus optional Claude replies for other messages.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";

function normalizeDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

function signingUrlForRecipient(accessToken: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  return `${base}/sign/${accessToken}`;
}

export const findActiveRecipientByPhone = internalQuery({
  args: { phone: v.string() },
  handler: async (ctx, args) => {
    const needle = normalizeDigits(args.phone);
    if (needle.length < 7) return null;

    const all = await ctx.db.query("recipients").collect();
    const candidates = all.filter((r) => {
      if (!r.phone) return false;
      if (r.smsOptOut === true) return false;
      if (r.status === "signed" || r.status === "declined" || r.status === "skipped") return false;
      return normalizeDigits(r.phone) === needle;
    });

    candidates.sort((a, b) => b._creationTime - a._creationTime);
    return candidates[0] ?? null;
  },
});

export const recordSMSOptOut = internalMutation({
  args: { recipientId: v.id("recipients") },
  handler: async (ctx, args) => {
    const recipient = await ctx.db.get(args.recipientId);
    if (!recipient) return;

    await ctx.db.patch(args.recipientId, {
      smsOptOut: true,
      remindersStopped: true,
    });

    await ctx.db.insert("auditLog", {
      documentId: recipient.documentId,
      recipientId: args.recipientId,
      event: "sms.opt_out",
      timestamp: Date.now(),
      metadata: { channel: "sms" },
    });
  },
});

export const getSigningContextForAiReply = internalQuery({
  args: { recipientId: v.id("recipients") },
  handler: async (ctx, args) => {
    const recipient = await ctx.db.get(args.recipientId);
    if (!recipient) return null;
    const document = await ctx.db.get(recipient.documentId);
    if (!document) return null;

    const summary =
      document.aiAnalysis?.summary?.trim().slice(0, 1200) ??
      document.title;

    return {
      recipientName: recipient.name,
      documentTitle: document.title,
      documentSummary: summary,
      accessToken: recipient.accessToken,
    };
  },
});

export const handleIncomingSMS = internalAction({
  args: { from: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const upper = args.text.trim().toUpperCase();

    const recipient = await ctx.runQuery(
      internal.smsWebhook.findActiveRecipientByPhone,
      { phone: args.from },
    );

    if (!recipient) {
      return;
    }

    if (upper === "STOP" || upper === "UNSUBSCRIBE") {
      await ctx.runMutation(internal.smsWebhook.recordSMSOptOut, {
        recipientId: recipient._id,
      });
      await ctx.runAction(internal.sms.sendSMS, {
        to: args.from,
        body: "You've been unsubscribed. We'll only email you from now on.",
      });
      return;
    }

    if (upper === "HELP" || upper === "INFO") {
      const url = signingUrlForRecipient(recipient.accessToken);
      await ctx.runAction(internal.sms.sendSMS, {
        to: args.from,
        body: `Hi ${recipient.name}. To sign your document, check your email or visit ${url}. Reply STOP to unsubscribe.`,
      });
      return;
    }

    await ctx.runAction(internal.smsWebhook.aiRespondToSMS, {
      recipientId: recipient._id,
      from: args.from,
      question: args.text,
    });
  },
});

function truncateForSms(s: string, maxLen: number): string {
  const t = s.trim();
  if (t.length <= maxLen) return t;
  return `${t.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/** Keeps the signing suffix intact; trims main reply to fit SMS length. */
function combineReplyAndSigningSuffix(
  main: string,
  suffix: string,
  maxTotal = 480,
): string {
  const maxMain = Math.max(48, maxTotal - suffix.length);
  const trimmedMain = truncateForSms(main.trim(), maxMain);
  return `${trimmedMain}${suffix}`;
}

export const aiRespondToSMS = internalAction({
  args: {
    recipientId: v.id("recipients"),
    from: v.string(),
    question: v.string(),
  },
  handler: async (ctx, args) => {
    const ctxDoc = await ctx.runQuery(
      internal.smsWebhook.getSigningContextForAiReply,
      { recipientId: args.recipientId },
    );

    if (!ctxDoc) return;

    const url = signingUrlForRecipient(ctxDoc.accessToken);
    const suffix = `\n\nTo sign: ${url}`;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await ctx.runAction(internal.sms.sendSMS, {
        to: args.from,
        body: combineReplyAndSigningSuffix(
          `Thanks for your message, ${ctxDoc.recipientName}. We couldn't run AI right now.`,
          suffix,
        ),
      });
      return;
    }

    const model =
      process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";

    let replyBody =
      "Thanks for reaching out — open your signing link when you're ready.";

    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 256,
          system: `You reply by SMS for someone signing a document. Be warm and concise (under 240 characters of main text — no preamble). Answer only using the document title/summary context provided; if you lack info, say you'll connect them with the sender and keep signing instructions.`,
          messages: [
            {
              role: "user",
              content: `Signer name: ${ctxDoc.recipientName}

Document title: ${ctxDoc.documentTitle}

Document context:
${ctxDoc.documentSummary}

Their SMS question:
${args.question}`,
            },
          ],
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error("Anthropic SMS reply failed:", response.status, errText);
      } else {
        const raw = (await response.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const block = raw.content?.find((b) => b.type === "text");
        const text = block?.text?.trim();
        if (text) {
          replyBody = truncateForSms(text, 240);
        }
      }
    } catch (e) {
      console.error("aiRespondToSMS:", e);
    }

    await ctx.runAction(internal.sms.sendSMS, {
      to: args.from,
      body: combineReplyAndSigningSuffix(replyBody, suffix),
    });
  },
});
