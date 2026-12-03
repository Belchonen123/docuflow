type RiskItem = {
  clauseTitle: string;
  severity: "low" | "medium" | "high";
  description: string;
  mitigation?: string;
  location?: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

type SuggestedField = {
  type: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  reasoning: string;
  confidence: number;
};

const RISK_RULES: Array<{
  title: string;
  severity: "low" | "medium" | "high";
  pattern: RegExp;
  description: string;
  mitigation: string;
}> = [
  {
    title: "Indemnification",
    severity: "high",
    pattern: /\bindemnif(?:y|ication|ies|ied)\b/i,
    description:
      "The document includes indemnification language. Confirm whether the obligation is mutual, capped, and tied to controllable claims.",
    mitigation:
      "Make indemnity mutual where appropriate, exclude the other party's negligence, and add reasonable notice and defense controls.",
  },
  {
    title: "Limitation of liability",
    severity: "medium",
    pattern: /\blimitation of liability\b|\bliability shall (?:not )?exceed\b|\bconsequential damages\b/i,
    description:
      "Liability terms can shift risk heavily if caps, exclusions, or carve-outs are one-sided.",
    mitigation:
      "Check the cap amount, carve-outs, and whether both parties receive comparable protection.",
  },
  {
    title: "Automatic renewal",
    severity: "medium",
    pattern: /\bauto(?:matic)? renewal\b|\brenew(?:s|ed)? automatically\b|\bunless (?:either|a) party gives notice\b/i,
    description:
      "Automatic renewal language may lock a party into another term without a clear reminder or easy termination window.",
    mitigation:
      "Add advance renewal notice, a reasonable opt-out period, and clear renewal term length.",
  },
  {
    title: "Termination",
    severity: "medium",
    pattern: /\bterminat(?:e|ion)\b|\bfor cause\b|\bwithout cause\b/i,
    description:
      "Termination rights should be clear, balanced, and include cure periods where appropriate.",
    mitigation:
      "Confirm notice periods, cure rights, post-termination obligations, and whether either party can terminate fairly.",
  },
  {
    title: "Confidentiality",
    severity: "low",
    pattern: /\bconfidential(?:ity| information)?\b|\bnon[- ]disclosure\b/i,
    description:
      "Confidentiality terms should define protected information and practical exceptions.",
    mitigation:
      "Add standard exclusions for public information, prior knowledge, independent development, and compelled disclosure.",
  },
  {
    title: "Governing law and venue",
    severity: "low",
    pattern: /\bgoverning law\b|\bvenue\b|\bjurisdiction\b/i,
    description:
      "Forum terms may create cost or travel burden if they favor only one party's location.",
    mitigation:
      "Confirm the chosen forum is acceptable or negotiate a neutral venue.",
  },
  {
    title: "Payment terms",
    severity: "medium",
    pattern: /\bpayment\b|\binvoice\b|\blate fee\b|\bpenalt(?:y|ies)\b/i,
    description:
      "Payment timing, late fees, and penalties should be specific and proportionate.",
    mitigation:
      "Clarify due dates, dispute windows, late fees, and whether undisputed amounts remain payable.",
  },
];

function firstSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const m = /^(.{40,260}?[.!?])\s/.exec(cleaned);
  return (m?.[1] ?? cleaned.slice(0, 220)).trim();
}

function collectKeyTerms(text: string): string[] {
  const terms = [
    "Confidentiality",
    "Termination",
    "Payment",
    "Indemnification",
    "Limitation of liability",
    "Governing law",
    "Intellectual property",
    "Renewal",
    "Notice",
    "Non-compete",
  ];
  const lower = text.toLowerCase();
  return terms.filter((t) => lower.includes(t.toLowerCase())).slice(0, 8);
}

function documentTypeFromText(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("non-disclosure") || lower.includes("confidentiality agreement")) return "NDA";
  if (lower.includes("lease")) return "Lease";
  if (lower.includes("employment")) return "Employment agreement";
  if (lower.includes("statement of work") || lower.includes("sow")) return "Statement of work";
  if (lower.includes("service agreement")) return "Service agreement";
  if (lower.includes("purchase")) return "Purchase agreement";
  return "Agreement";
}

export function buildLocalAnalysis(fullText: string, pageTexts: string[]) {
  const text = fullText.trim() || pageTexts.join("\n\n").trim();
  const summaryBase = firstSentence(text);
  const keyTerms = collectKeyTerms(text);
  const riskItems: RiskItem[] = [];

  for (const rule of RISK_RULES) {
    const found = text.search(rule.pattern);
    if (found < 0) continue;
    riskItems.push({
      clauseTitle: rule.title,
      severity: rule.severity,
      description: rule.description,
      mitigation: rule.mitigation,
    });
  }

  const suggestedFields: SuggestedField[] = [
    {
      type: "signature",
      page: Math.max(0, pageTexts.length - 1),
      x: 58,
      y: 78,
      width: 30,
      height: 8,
      label: "Signature",
      reasoning: "Fallback placement near the lower-right signature area.",
      confidence: 0.45,
    },
    {
      type: "date",
      page: Math.max(0, pageTexts.length - 1),
      x: 58,
      y: 88,
      width: 22,
      height: 5,
      label: "Date",
      reasoning: "Fallback date placement near the signature block.",
      confidence: 0.4,
    },
  ];

  return {
    documentType: documentTypeFromText(text),
    summary:
      summaryBase ||
      "This document was loaded, but there was not enough extracted text for a detailed summary.",
    suggestedFields,
    keyTerms,
    riskItems,
  };
}

export function buildLocalChatReply(args: {
  question: string;
  title: string;
  summary?: string;
  keyTerms?: string[];
  riskItems?: RiskItem[];
  documentText?: string;
}): string {
  const q = args.question.toLowerCase();
  const risks = args.riskItems ?? [];
  const terms = args.keyTerms ?? [];
  const summary =
    args.summary?.trim() ||
    firstSentence(args.documentText ?? "") ||
    "I do not have much extracted text for this document.";

  if (q.includes("risk") || q.includes("unusual") || q.includes("problem")) {
    if (risks.length === 0) {
      return `## Risk read\n\nI did not find strong risk signals in the stored analysis for **${args.title}**. Review the preview for business-specific obligations before sending.`;
    }
    return `## Biggest risks\n\n${risks
      .slice(0, 5)
      .map(
        (r) =>
          `- **${r.clauseTitle}** (${r.severity}): ${r.description}${
            r.mitigation ? ` Recommended fix: ${r.mitigation}` : ""
          }`,
      )
      .join("\n")}`;
  }

  if (q.includes("term") || q.includes("obligation")) {
    return `## Key terms\n\n${
      terms.length > 0
        ? terms.map((t) => `- **${t}**`).join("\n")
        : "No key terms were extracted yet."
    }\n\n${summary}`;
  }

  return `## Summary\n\n${summary}\n\n${
    terms.length > 0
      ? `Key terms I can see: ${terms.join(", ")}.`
      : "No key terms were extracted yet."
  }`;
}

export function localRewriteText(instruction: string, source: string): string {
  const text = source.trim().replace(/\s+/g, " ");
  const key = instruction.trim();
  if (key === "summarize") {
    return firstSentence(text) || text.slice(0, 220);
  }
  if (key === "explain_simply" || key === "rewrite_plain") {
    return `Plain-language version: ${text}`;
  }
  if (key === "rewrite_shorter") {
    return text.length > 240 ? `${text.slice(0, 237).trim()}...` : text;
  }
  if (key === "rewrite_formal") {
    return `The parties agree as follows: ${text}`;
  }
  return `${text}\n\nRequested change: ${key}`;
}

export function buildLocalRedlines(fullText: string): Array<{
  status: "pending";
  type: "insert" | "delete" | "modify";
  page: number;
  anchorText: string;
  originalText?: string;
  proposedText?: string;
  reasoning: string;
  severity: "low" | "medium" | "high";
  location: { page: number; x: number; y: number; width: number; height: number };
  createdAt: number;
}> {
  const rows = buildLocalAnalysis(fullText, [fullText]).riskItems.slice(0, 8);
  const now = Date.now();
  return rows.map((r, i) => ({
    status: "pending" as const,
    type: "modify" as const,
    page: 0,
    anchorText: r.clauseTitle,
    proposedText: r.mitigation ?? "Revise this clause for clearer, more balanced terms.",
    reasoning: r.description,
    severity: r.severity,
    location: {
      page: 0,
      x: 8,
      y: Math.min(86, 10 + i * 9),
      width: 84,
      height: 8,
    },
    createdAt: now,
  }));
}
