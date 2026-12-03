import type { Doc } from "@/convex/_generated/dataModel";

type FieldDoc = Doc<"signatureFields">;

/** Weight toward the blended progress bar: required = 1, optional = 0.5 */
export function fieldProgressWeight(field: FieldDoc): number {
  return field.required ? 1 : 0.5;
}

export type SigningProgressInput = {
  fieldsOrdered: FieldDoc[];
  /** From SigningClient: fieldHasValue / isFieldComplete */
  isFilled: (field: FieldDoc) => boolean;
};

export function computeSigningProgressMetrics(input: SigningProgressInput): {
  totalUnits: number;
  completedUnits: number;
  percent: number;
  requiredAllDone: boolean;
  filledByFieldId: Record<string, boolean>;
} {
  const { fieldsOrdered, isFilled } = input;
  let totalUnits = 0;
  let completedUnits = 0;
  const filledByFieldId: Record<string, boolean> = {};
  let requiredAllDone = true;

  for (const f of fieldsOrdered) {
    const w = fieldProgressWeight(f);
    totalUnits += w;
    const ok = isFilled(f);
    filledByFieldId[f._id] = ok;
    if (ok) completedUnits += w;
    if (f.required && !ok) requiredAllDone = false;
  }

  const percent =
    totalUnits > 0
      ? Math.min(100, Math.round((completedUnits / totalUnits) * 100))
      : 100;

  return { totalUnits, completedUnits, percent, requiredAllDone, filledByFieldId };
}

export function scrollToSigningFieldPage(field: FieldDoc): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(`pdf-page-${field.page}`);
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
}
