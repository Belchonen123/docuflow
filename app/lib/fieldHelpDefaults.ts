import type { Doc } from "@/convex/_generated/dataModel";

type FieldDoc = Doc<"signatureFields">;

const DEFAULT_BY_TYPE: Record<FieldDoc["type"], string> = {
  signature:
    "By signing here, you confirm that this is your electronic signature and that you agree to the terms of this document.",
  initial:
    "Your initials confirm you have read and accept the marked section (often next to key paragraphs or exhibits).",
  date:
    "This field captures the date relevant to your acknowledgment or an agreement deadline.",
  text:
    "Enter the information requested (such as your printed name, title, or address) exactly as asked.",
  checkbox:
    "Check this box only if you agree with the statement beside it; leaving it unchecked usually means you do not agree.",
  radio:
    "Choose the single option that applies. Your choice records your decision for this question.",
  dropdown:
    "Select one listed option; your selection is saved as part of your signed responses.",
  attachment:
    "Upload the file requested (for example proof of ID or a supporting document). Only upload files you are comfortable sharing with the sender.",
  formula:
    "This value is calculated automatically from other fields on the document for consistency.",
  payment:
    "This records payment instructions or amount according to what the sender configured; confirm details match what you expect before signing.",
};

export function fieldHelpCopy(field: FieldDoc): string {
  const custom = field.helpText?.trim();
  if (custom) return custom;
  return DEFAULT_BY_TYPE[field.type] ?? DEFAULT_BY_TYPE.text;
}
