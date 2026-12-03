import type { Doc } from "@/convex/_generated/dataModel";

export type SignatureFieldType = Doc<"signatureFields">["type"];

/**
 * Percent of PDF page width / height. Convex stores these as 0–100.
 *
 * **`signatureFields.page` is 1-based** (same convention as pdf.js `pageNumber` / the editor overlay).
 * AI suggestions use 0-based page indices and convert at apply time (`aiPageToPdfPage`).
 */
export const DEFAULT_FIELD_SIZE_PCT: Record<
  SignatureFieldType,
  { width: number; height: number }
> = {
  signature: { width: 25, height: 8 },
  initial: { width: 8, height: 6 },
  date: { width: 15, height: 5 },
  text: { width: 20, height: 5 },
  /** Minimum ~3×3% so the box stays visible on the canvas before CSS mins. */
  checkbox: { width: 3, height: 3 },
  radio: { width: 4, height: 4 },
  dropdown: { width: 18, height: 5 },
  attachment: { width: 25, height: 6 },
  formula: { width: 18, height: 5 },
  payment: { width: 25, height: 7 },
};

/** Compact tokens for editor overlays (also used in signing chrome where space is tight). */
export const FIELD_SHORT_LABEL: Record<SignatureFieldType, string> = {
  signature: "SIG",
  initial: "INI",
  date: "DATE",
  text: "TEXT",
  checkbox: "CHECK",
  radio: "RADIO",
  dropdown: "DD",
  attachment: "ATT",
  formula: "FX",
  payment: "PAY",
};

