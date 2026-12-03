/**
 * Conditional field visibility (editor + signing + PDF export).
 *
 * Cross-recipient: field B may depend on field A assigned to another recipient.
 * If recipient 2 signs before recipient 1 fills A, the controlling value is empty /
 * unknown — we treat that as indeterminate and keep B visible (pessimistic show)
 * so nothing is hidden prematurely.
 */

import type { Doc, Id } from "../_generated/dataModel";

export type ConditionOperator =
  | "equals"
  | "not_equals"
  | "checked"
  | "unchecked"
  | "filled"
  | "empty";

export type FieldCondition = {
  dependsOnFieldId: Id<"signatureFields">;
  operator: ConditionOperator;
  value?: string;
};

type FieldDoc = Doc<"signatureFields">;

/** True if controlling field state is unknown enough that we should not hide the dependent field yet. */
function isIndeterminateControlState(
  field: FieldDoc,
  raw: string | undefined,
): boolean {
  const v = raw ?? "";
  if (field.type === "checkbox") return false;
  if (field.type === "attachment") {
    if (field.attachmentStorageId) return false;
    return v.trim().length === 0;
  }
  if (field.type === "signature" || field.type === "initial") {
    return !v.startsWith("data:image");
  }
  if (field.type === "date" && field.autoFillToday === true) return false;
  return v.trim().length === 0;
}

function controlFilled(field: FieldDoc, raw: string | undefined): boolean {
  const v = raw ?? "";
  if (field.type === "checkbox") return v === "true";
  if (field.type === "attachment") {
    if (field.attachmentStorageId) return true;
    try {
      const j = JSON.parse(v) as { storageId?: string };
      return Boolean(j?.storageId);
    } catch {
      return v.trim().length > 0;
    }
  }
  if (field.type === "signature" || field.type === "initial") {
    return v.startsWith("data:image");
  }
  if (field.type === "date" && field.autoFillToday === true) return true;
  return v.trim().length > 0;
}

/**
 * Returns whether the conditional field should be shown (true = visible).
 * Undefined condition → visible.
 */
export function evaluateCondition(
  condition: FieldCondition | undefined | null,
  allFields: FieldDoc[],
  values: Record<string, string | undefined>,
): boolean {
  if (!condition) return true;

  const controller = allFields.find(
    (f) => f._id === condition.dependsOnFieldId,
  );
  if (!controller) return true;

  const raw =
    values[condition.dependsOnFieldId as string] ?? controller.value;

  if (isIndeterminateControlState(controller, raw)) {
    return true;
  }

  const trimmed = (raw ?? "").trim();

  switch (condition.operator) {
    case "checked":
      return (raw ?? "") === "true";
    case "unchecked":
      return (raw ?? "") !== "true";
    case "filled":
      return controlFilled(controller, raw);
    case "empty":
      return !controlFilled(controller, raw);
    case "equals": {
      const want = condition.value?.trim() ?? "";
      return trimmed === want;
    }
    case "not_equals": {
      const want = condition.value?.trim() ?? "";
      return trimmed !== want;
    }
    default:
      return true;
  }
}

/** True if setting currentField to depend on candidateController would create a cycle. */
export function wouldCreateConditionalCycle(
  currentFieldId: Id<"signatureFields">,
  candidateControllerId: Id<"signatureFields">,
  allFields: FieldDoc[],
): boolean {
  if (candidateControllerId === currentFieldId) return true;

  const target = currentFieldId as string;
  let step: string | undefined = candidateControllerId as string;
  const seen = new Set<string>();

  while (step) {
    if (step === target) return true;
    if (seen.has(step)) break;
    seen.add(step);
    const f = allFields.find((x) => x._id === step);
    step = f?.condition?.dependsOnFieldId as string | undefined;
  }
  return false;
}

/** Field IDs that cannot be chosen as the controlling field for `currentFieldId`. */
export function excludedConditionTargets(
  currentFieldId: Id<"signatureFields">,
  allFields: FieldDoc[],
): Set<string> {
  const out = new Set<string>();
  out.add(currentFieldId as string);
  for (const cand of allFields) {
    if (wouldCreateConditionalCycle(currentFieldId, cand._id, allFields)) {
      out.add(cand._id as string);
    }
  }
  return out;
}

export function operatorsForControllerType(
  controllerType: FieldDoc["type"],
): ConditionOperator[] {
  if (controllerType === "checkbox") {
    return ["checked", "unchecked"];
  }
  return ["filled", "empty", "equals", "not_equals"];
}

const FIELD_TYPE_LABEL: Record<FieldDoc["type"], string> = {
  signature: "Signature",
  initial: "Initial",
  date: "Date",
  text: "Text",
  checkbox: "Checkbox",
  radio: "Radio",
  dropdown: "Dropdown",
  attachment: "Attachment",
  formula: "Formula",
  payment: "Payment",
};

export function describeConditionPlainEnglish(
  condition: FieldCondition,
  controller: FieldDoc | undefined,
): string {
  const label =
    controller !== undefined
      ? `${FIELD_TYPE_LABEL[controller.type]} · p.${controller.page}`
      : "field";

  switch (condition.operator) {
    case "checked":
      return `Show only when “${label}” is checked`;
    case "unchecked":
      return `Show only when “${label}” is unchecked`;
    case "filled":
      return `Show only when “${label}” is filled`;
    case "empty":
      return `Show only when “${label}” is empty`;
    case "equals":
      return `Show only when “${label}” equals ${condition.value ?? ""}`;
    case "not_equals":
      return `Show only when “${label}” is not ${condition.value ?? ""}`;
    default:
      return `Condition on ${label}`;
  }
}
