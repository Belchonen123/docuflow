/**
 * Telnyx SMS (internal actions).
 *
 * Set `TELNYX_FROM_NUMBER` to your Telnyx messaging-enabled number in **E.164**
 * format (e.g. `+15551234567`). Recipient numbers (`to`) should also be E.164
 * for reliable delivery.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

export const sendSMS = internalAction({
  args: {
    to: v.string(),
    body: v.string(),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.TELNYX_API_KEY;
    const from = process.env.TELNYX_FROM_NUMBER;
    if (!apiKey || !from) {
      console.warn("Telnyx not configured, skipping SMS");
      return;
    }

    const response = await fetch("https://api.telnyx.com/v2/messages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: args.to,
        text: args.body,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Telnyx send failed:", response.status, errText);
      throw new Error(`Telnyx error: ${response.status}`);
    }

    return await response.json();
  },
});

export const sendSigningSMS = internalAction({
  args: {
    recipientId: v.id("recipients"),
    documentTitle: v.string(),
    signingUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const recipient = await ctx.runQuery(internal.documents.getRecipientInternal, {
      id: args.recipientId,
    });
    if (!recipient?.phone) return;
    if (recipient.smsOptOut === true) return;

    const body = `${recipient.name}, you have a document to sign: "${args.documentTitle}". Sign here: ${args.signingUrl}`;

    await ctx.runAction(internal.sms.sendSMS, {
      to: recipient.phone,
      body,
    });
  },
});
