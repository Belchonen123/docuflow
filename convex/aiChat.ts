"use node";

import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { buildLocalChatReply } from "./lib/localAiFallback";

function buildSystemPrompt(roleLabel: "creator" | "signer"): string {
  return `You are an assistant helping users understand a contract. The user is the document ${roleLabel}. Use the provided document content and analysis to answer concisely. Cite specific clause titles when relevant. If asked something outside the document, decline gently.

Respond in Markdown: use ## for headings, bullet lists where helpful, **bold** and *italic* for emphasis. Do not use HTML or fenced code blocks.

Keep answers focused and accurate; if information is missing from the document, say so.`;
}

export const sendChatMessage = action({
  args: {
    documentId: v.id("documents"),
    content: v.string(),
    authorEmail: v.string(),
    authorRecipientId: v.optional(v.id("recipients")),
    signingToken: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<
    | { ok: true; reply: string }
    | {
        ok: false;
        error: "unauthorized" | "quota" | "bad_request";
        message?: string;
      }
  > => {
    const trimmed = args.content.trim();
    if (trimmed.length < 1 || trimmed.length > 16_000) {
      return {
        ok: false,
        error: "bad_request",
        message: "Invalid message length.",
      };
    }

    const budget = await ctx.runQuery(
      internal.documents.getAiBudgetForDocumentInternal,
      {
        documentId: args.documentId,
      },
    );
    if (budget.remaining <= 0) {
      return { ok: false, error: "quota" };
    }

    let recipientScope: typeof args.authorRecipientId = undefined;
    let roleLabel: "creator" | "signer" = "creator";

    if (args.authorRecipientId === undefined) {
      const gate = await ctx.runQuery(
        internal.chat.validateCreatorForAiChatInternal,
        {
          documentId: args.documentId,
          authorEmail: args.authorEmail,
        },
      );
      if (!gate.ok) {
        return { ok: false, error: "unauthorized" };
      }
    } else {
      const token = args.signingToken?.trim() ?? "";
      if (!token) {
        return { ok: false, error: "unauthorized" };
      }
      const gate = await ctx.runQuery(
        internal.chat.validateSignerForAiChatInternal,
        {
          documentId: args.documentId,
          signingToken: token,
          recipientId: args.authorRecipientId,
        },
      );
      if (!gate.ok) {
        return { ok: false, error: "unauthorized" };
      }
      if (
        gate.recipientEmail.trim().toLowerCase() !==
        args.authorEmail.trim().toLowerCase()
      ) {
        return { ok: false, error: "unauthorized" };
      }
      recipientScope = args.authorRecipientId;
      roleLabel = "signer";
    }

    const userMsgId = await ctx.runMutation(
      internal.chat.insertAiChatMessageInternal,
      {
        documentId: args.documentId,
        role: "user",
        content: trimmed,
        authorEmail: args.authorEmail,
        authorRecipientId: recipientScope,
      },
    );

    await ctx.runMutation(internal.chat.auditAiChatInternal, {
      documentId: args.documentId,
      recipientId: recipientScope,
      role: "user",
    });

    const recent = await ctx.runQuery(internal.chat.listRecentAiChatInternal, {
      documentId: args.documentId,
      authorRecipientId: recipientScope,
      limit: 22,
    });

    const context = await ctx.runQuery(internal.chat.loadAiChatContextInternal, {
      documentId: args.documentId,
    });
    if (!context) {
      await ctx.runMutation(internal.chat.deleteAiChatMessageInternal, {
        messageId: userMsgId,
      });
      return {
        ok: false,
        error: "bad_request",
        message: "Document not found.",
      };
    }

    const payload = {
      title: context.title,
      pageCount: context.pageCount,
      summary: context.summary,
      keyTerms: context.keyTerms,
      riskItems: context.riskItems,
      fields: context.fields,
      documentText: context.fullText,
    };

    const historyLines = recent.map((m: { role: string; content: string }) => ({
      role: m.role as "user" | "assistant",
      text: m.content.slice(0, 8000),
    }));

    const userBlob = JSON.stringify(
      {
        task: "Answer using DOCUMENT CONTEXT.",
        history: historyLines.slice(-20),
        analysisAndStructure: {
          summary: payload.summary,
          keyTerms: payload.keyTerms,
          riskItems: payload.riskItems,
          fields: payload.fields,
        },
        documentPlainText: payload.documentText,
      },
      null,
      0,
    );

    let replyText = "";
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey?.trim()) {
      replyText = buildLocalChatReply({
        question: trimmed,
        title: context.title,
        summary: context.summary,
        keyTerms: context.keyTerms,
        riskItems: context.riskItems,
        documentText: context.fullText,
      });
    } else {
      const client = new Anthropic({ apiKey });
      const model =
        process.env.ANTHROPIC_CHAT_MODEL ?? "claude-haiku-4-5-20251001";

      try {
        const response = await client.messages.create({
          model,
          max_tokens: 4096,
          system: buildSystemPrompt(roleLabel),
          messages: [
            {
              role: "user",
              content: userBlob.slice(0, 190_000),
            },
          ],
        });

        const block = response.content.find((b) => b.type === "text");
        replyText =
          block && block.type === "text"
            ? block.text.trim()
            : "I couldn’t generate a reply. Try again.";
      } catch (e) {
        await ctx.runMutation(internal.chat.deleteAiChatMessageInternal, {
          messageId: userMsgId,
        });
        throw e instanceof Error ? e : new Error(String(e));
      }
    }

    await ctx.runMutation(internal.chat.insertAiChatMessageInternal, {
      documentId: args.documentId,
      role: "assistant",
      content: replyText,
      authorRecipientId: recipientScope,
    });

    await ctx.runMutation(internal.chat.auditAiChatInternal, {
      documentId: args.documentId,
      recipientId: recipientScope,
      role: "assistant",
    });

    await ctx.runMutation(internal.documents.incrementChatUsageInternal, {
      documentId: args.documentId,
      dateKey: budget.dateKey,
    });

    return { ok: true, reply: replyText };
  },
});
