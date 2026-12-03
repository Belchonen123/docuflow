"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";

const MAX_CONTEXT = 24_000;

function stripJsonFence(text: string): string {
  return text.replace(/```json\s*|```/gi, "").trim();
}

type PrefillRecipient = {
  name: string;
  email: string;
  phone: string | null;
  role: string;
};

type PrefillFromContextResult = {
  title: string | null;
  recipients: PrefillRecipient[];
};

function normalizePrefill(raw: unknown): PrefillFromContextResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const titleRaw = o.title;
  const title =
    titleRaw === null || titleRaw === undefined
      ? null
      : typeof titleRaw === "string"
        ? titleRaw.trim() || null
        : null;

  const recipientsRaw = Array.isArray(o.recipients) ? o.recipients : [];
  const recipients: PrefillRecipient[] = [];
  for (const item of recipientsRaw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const email = typeof r.email === "string" ? r.email.trim() : "";
    const phone =
      r.phone === null || r.phone === undefined
        ? null
        : typeof r.phone === "string"
          ? r.phone.trim() || null
          : null;
    const role = typeof r.role === "string" ? r.role.trim() : "";
    if (!name || !email) continue;
    recipients.push({ name, email, phone, role });
  }

  return { title, recipients };
}

export const prefillFromContext = action({
  args: { context: v.string() },
  handler: async (_ctx, args) => {
    const trimmed = args.context.trim().slice(0, MAX_CONTEXT);
    if (trimmed.length < 10) return null;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return null;

    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    const client = new Anthropic({ apiKey });

    const model =
      process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514";

    try {
      const response = await client.messages.create({
        model,
        max_tokens: 1500,
        system: `Extract document send info from the user's context. Return ONLY JSON:
{
  "title": string | null,
  "recipients": [{ "name": string, "email": string, "phone": string | null, "role": string }]
}
Use null for title when unknown. Use null for phone when absent. Role is a short signer label (e.g. "Tenant"). Don't invent emails — only include recipients you can justify from the text.`,
        messages: [{ role: "user", content: trimmed }],
      });

      const textBlock = response.content.find((b) => b.type === "text");
      if (!textBlock || textBlock.type !== "text") return null;

      let parsed: unknown;
      try {
        parsed = JSON.parse(stripJsonFence(textBlock.text));
      } catch {
        return null;
      }

      return normalizePrefill(parsed);
    } catch (e) {
      console.error("prefillFromContext:", e);
      return null;
    }
  },
});
