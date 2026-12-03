export {
  buildSubstitutionMap,
  formatCurrencyUsd,
  labelToVariableKey,
  substitute,
  type TemplateVariableSpec,
} from "../../convex/lib/variableSubstitution";

import {
  formatCurrencyUsd,
  type TemplateVariableSpec,
} from "../../convex/lib/variableSubstitution";

export function previewDisplayValues(
  specs: TemplateVariableSpec[],
  raw: Record<string, string>,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const spec of specs) {
    const t = raw[spec.key]?.trim() ?? "";
    if (!t) {
      map[spec.key] = "";
      continue;
    }
    if (spec.type === "currency") {
      const n = Number(t.replace(/[$,\s]/g, ""));
      map[spec.key] =
        Number.isFinite(n) && !Number.isNaN(n) && n >= 0
          ? formatCurrencyUsd(n)
          : t;
    } else {
      map[spec.key] = t;
    }
  }
  return map;
}
