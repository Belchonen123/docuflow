import type { Doc } from "@/convex/_generated/dataModel";

export function templateFieldKey(role: string, label: string): string {
  return `${role.trim()}|${label.trim()}`;
}

function operatorPhrase(
  op: Doc<"routingRules">["trigger"]["operator"],
  value?: string,
): string {
  const v = value ?? "";
  switch (op) {
    case "equals":
      return `equals ${JSON.stringify(v)}`;
    case "not_equals":
      return `does not equal ${JSON.stringify(v)}`;
    case "greater_than":
      return `is greater than ${v}`;
    case "less_than":
      return `is less than ${v}`;
    case "contains":
      return `contains ${JSON.stringify(v)}`;
    case "is_checked":
      return "is checked";
    case "is_unchecked":
      return "is unchecked";
    default:
      return op;
  }
}

/** Plain-English one-liner for UI summaries (template or document context). */
export function describeRoutingRule(
  rule: Doc<"routingRules">,
  opts?: {
    /** Resolve trigger field key to display label */
    labelForFieldKey?: (fieldRoleOrId: string) => string | undefined;
    /** Resolve recipient anchor / skip target for display */
    labelForRecipientRef?: (ref: string | undefined) => string | undefined;
  },
): string {
  const fieldLabel =
    opts?.labelForFieldKey?.(rule.trigger.fieldRoleOrId.trim()) ??
    rule.trigger.fieldRoleOrId.trim();

  const when = `When '${fieldLabel}' ${operatorPhrase(rule.trigger.operator, rule.trigger.value)}`;

  const act = rule.action;
  if (act.type === "insert_recipient") {
    const name = act.recipientName?.trim() ?? "Recipient";
    const email = act.recipientEmail?.trim() ?? "";
    const who =
      email.length > 0 ? `${name} (${email})` : name;
    const after =
      opts?.labelForRecipientRef?.(act.insertAfterRole) ??
      act.insertAfterRole ??
      "(anchor)";
    return `${when}, insert '${who}' after '${after}'.`;
  }
  if (act.type === "skip_recipient") {
    const tgt =
      opts?.labelForRecipientRef?.(act.targetRole) ??
      act.targetRole ??
      "recipient";
    return `${when}, skip '${tgt}'.`;
  }
  const fk =
    opts?.labelForFieldKey?.(act.targetFieldKey?.trim() ?? "") ??
    act.targetFieldKey ??
    "field";
  return `${when}, mark '${fk}' as required and notify the signer.`;
}
