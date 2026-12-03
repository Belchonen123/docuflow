"use node";

import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { Resend } from "resend";
import {
  buildCompletionEmailHTML,
  buildDocumentVoidedEmailHTML,
  buildReminderScheduleEmailHTML,
  buildSigningEmailHTML,
  buildSigningReminderEmailHTML,
} from "./emailTemplates";

export const sendSigningEmail = internalAction({
  args: {
    to: v.string(),
    recipientName: v.string(),
    documentTitle: v.string(),
    signingUrl: v.string(),
    senderName: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      throw new Error("Resend not configured (RESEND_API_KEY / RESEND_FROM_EMAIL)");
    }

    const resend = new Resend(apiKey);
    const html = buildSigningEmailHTML({
      recipientName: args.recipientName,
      documentTitle: args.documentTitle,
      signingUrl: args.signingUrl,
      senderName: args.senderName,
    });

    const result = await resend.emails.send({
      from,
      to: args.to,
      subject: `${args.senderName ?? "Someone"} requested your signature on ${args.documentTitle}`,
      html,
    });

    return result;
  },
});

export const sendSigningReminderEmail = internalAction({
  args: {
    to: v.string(),
    recipientName: v.string(),
    documentTitle: v.string(),
    signingUrl: v.string(),
    senderName: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      throw new Error(
        "Resend not configured (RESEND_API_KEY / RESEND_FROM_EMAIL)",
      );
    }

    const resend = new Resend(apiKey);
    const html = buildSigningReminderEmailHTML({
      recipientName: args.recipientName,
      documentTitle: args.documentTitle,
      signingUrl: args.signingUrl,
      senderName: args.senderName,
    });

    const result = await resend.emails.send({
      from,
      to: args.to,
      subject: `Reminder: ${args.documentTitle}`,
      html,
    });

    return result;
  },
});

export const sendReminderScheduleEmail = internalAction({
  args: {
    to: v.string(),
    recipientName: v.string(),
    documentTitle: v.string(),
    signingUrl: v.string(),
    stopRemindersUrl: v.string(),
    senderName: v.optional(v.string()),
    daysAgo: v.number(),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      throw new Error(
        "Resend not configured (RESEND_API_KEY / RESEND_FROM_EMAIL)",
      );
    }

    const resend = new Resend(apiKey);
    const html = buildReminderScheduleEmailHTML({
      recipientName: args.recipientName,
      documentTitle: args.documentTitle,
      signingUrl: args.signingUrl,
      stopRemindersUrl: args.stopRemindersUrl,
      senderName: args.senderName,
      daysAgo: args.daysAgo,
    });

    const result = await resend.emails.send({
      from,
      to: args.to,
      subject: `Reminder: ${args.documentTitle}`,
      html,
    });

    return result;
  },
});

export const sendCompletionEmail = internalAction({
  args: {
    to: v.string(),
    documentTitle: v.string(),
    downloadUrl: v.string(),
    verifyUrl: v.string(),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      throw new Error(
        "Resend not configured (RESEND_API_KEY / RESEND_FROM_EMAIL)",
      );
    }

    const resend = new Resend(apiKey);
    const html = buildCompletionEmailHTML({
      documentTitle: args.documentTitle,
      downloadUrl: args.downloadUrl,
      verifyUrl: args.verifyUrl,
    });

    const result = await resend.emails.send({
      from,
      to: args.to,
      subject: `Completed: ${args.documentTitle}`,
      html,
    });

    return result;
  },
});

export const sendDocumentVoidedEmail = internalAction({
  args: {
    to: v.string(),
    recipientName: v.string(),
    documentTitle: v.string(),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      console.warn("Resend not configured; skipping void notification email");
      return;
    }

    const resend = new Resend(apiKey);
    const html = buildDocumentVoidedEmailHTML({
      recipientName: args.recipientName,
      documentTitle: args.documentTitle,
    });

    await resend.emails.send({
      from,
      to: args.to,
      subject: `Canceled: ${args.documentTitle}`,
      html,
    });
  },
});
