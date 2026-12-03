"use node";

import Anthropic from "@anthropic-ai/sdk";
import { action } from "./_generated/server";
import { v } from "convex/values";

const DRAFT_SYSTEM_PROMPT = `You are an expert attorney drafting contracts and legal documents for digital signature workflows.

Rules:
1. Produce a COMPLETE, ready-to-sign document in plain text only. Never output placeholders such as "[INSERT CLAUSE HERE]", "[TBD]", or brackets indicating missing text.
2. Use clear section headings that are either numbered ("1. PARTIES", "2. DEFINITIONS") or uppercase titles on their own lines ("CONFIDENTIALITY", "TERM AND TERMINATION").
3. Use each party name exactly as provided when referring to the parties.
4. When a jurisdiction (e.g. a US state) is specified, include governing law, venue, and jurisdictional language appropriate for that jurisdiction where suitable for the document type.
5. Match the requested tone precisely (professional, plain language, or strict legal drafting style).
6. End the document with explicit signature blocks for EVERY named party. After the substantive sections, include a closing line similar to: "IN WITNESS WHEREOF, the parties have executed this Agreement as of the date first written below."

Then provide signature blocks with printed lines for each party, for example:
_____________________________
Signature
Printed Name: _______________
Title: _______________________
Date: _______________________

Repeat the signature block pattern for each distinct signing party so each party has clear signature, printed name, title (if applicable), and date lines.

7. Return ONLY the document body text. No preamble, no markdown fences, no commentary before or after the document.`;

function localDraft(args: {
  documentType: string;
  description: string;
  parties: Array<{ name: string; role: string }>;
  jurisdiction?: string;
  tone?: string;
}): string {
  const type = args.documentType.trim() || "Agreement";
  const parties = args.parties.length > 0 ? args.parties : [{ name: "Party 1", role: "Party" }];
  const partyLine = parties
    .map((p) => `${p.name.trim() || "Party"}${p.role.trim() ? ` (${p.role.trim()})` : ""}`)
    .join(" and ");
  const jurisdiction = args.jurisdiction?.trim();
  const context = args.description.trim() || "The parties wish to document their agreement.";

  const blocks = [
    `${type.toUpperCase()}`,
    "",
    `This ${type} is entered into by ${partyLine}.`,
    "",
    "1. PURPOSE",
    context,
    "",
    "2. RESPONSIBILITIES",
    "Each party will perform its obligations in good faith, cooperate reasonably, and provide information necessary to complete the purpose of this Agreement.",
    "",
    "3. TERM AND TERMINATION",
    "This Agreement begins on the date signed by the parties and continues until completed or terminated by written agreement. Either party may terminate for material breach if the breach is not cured within a reasonable notice period.",
    "",
    "4. CONFIDENTIALITY",
    "Each party will protect non-public information received from the other party and use it only for the purposes of this Agreement.",
    "",
    "5. PAYMENT AND EXPENSES",
    "Any payment obligations, fees, expenses, or reimbursement terms must be stated in writing and approved by the parties.",
    "",
    "6. GENERAL TERMS",
    "This Agreement represents the parties' understanding on the subject matter described above. Amendments must be in writing and signed by the parties.",
    jurisdiction ? `This Agreement is governed by the laws of ${jurisdiction}.` : "",
    "",
    "IN WITNESS WHEREOF, the parties have executed this Agreement as of the date first written below.",
    "",
    ...parties.flatMap((p) => [
      `${p.name.trim() || "Party"}`,
      "_____________________________",
      "Signature",
      "Printed Name: _______________",
      p.role.trim() ? `Title/Role: ${p.role.trim()}` : "Title: _______________________",
      "Date: _______________________",
      "",
    ]),
  ];

  return blocks.filter((x) => x !== "").join("\n");
}

export const generateDraft = action({
  args: {
    documentType: v.string(),
    description: v.string(),
    parties: v.array(
      v.object({
        name: v.string(),
        role: v.string(),
      }),
    ),
    jurisdiction: v.optional(v.string()),
    tone: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return { text: localDraft(args) };
    }

    const model =
      process.env.ANTHROPIC_DRAFTING_MODEL ?? "claude-sonnet-4-20250514";

    const client = new Anthropic({ apiKey });

    const partyLines =
      args.parties.length > 0
        ? args.parties.map((p) => {
            const name = p.name.trim();
            const role = p.role.trim();
            return role ? `- ${name} (${role})` : `- ${name}`;
          })
        : ["- (Parties to be described in the narrative as needed)"];

    const userMessage = [
      `Requested document type label: ${args.documentType.trim()}`,
      "",
      "Parties (use these names verbatim where applicable):",
      ...partyLines,
      "",
      args.jurisdiction?.trim()
        ? `Jurisdiction / governing law emphasis: ${args.jurisdiction.trim()}`
        : null,
      args.tone?.trim()
        ? `Tone and style: ${args.tone.trim()}`
        : null,
      "",
      "Instructions from the user (follow closely):",
      args.description.trim(),
    ]
      .filter(Boolean)
      .join("\n");

    const response = await client.messages.create({
      model,
      max_tokens: 8000,
      system: DRAFT_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });

    const textPart = response.content.find((b) => b.type === "text");
    if (!textPart || textPart.type !== "text") {
      throw new Error("Draft model returned no text content");
    }

    const text = textPart.text.trim();
    if (text.length < 120) {
      throw new Error("Draft response was too short or malformed");
    }

    return { text };
  },
});
