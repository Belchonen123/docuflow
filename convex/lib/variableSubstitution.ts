/** Shared placeholder syntax: {{variable_key}} */

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function substitute(
  text: string,
  variableMap: Record<string, string>,
  logUnknown?: (key: string) => void,
): string {
  return text.replace(PLACEHOLDER_RE, (full, key: string) => {
    if (Object.prototype.hasOwnProperty.call(variableMap, key)) {
      return variableMap[key] ?? "";
    }
    logUnknown?.(key);
    return full;
  });
}

/** USD with comma separators, two decimals (non-negative for validation upstream). */
export function formatCurrencyUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  const abs = Math.abs(amount);
  const neg = amount < 0;
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return neg ? `-${formatted}` : formatted;
}

export type TemplateVariableSpec = {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "currency" | "select";
  required: boolean;
  defaultValue?: string;
  options?: string[];
  description?: string;
  aiSuggested?: boolean;
};

export function labelToVariableKey(label: string): string {
  const s = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || "variable";
}

/** Normalize raw form strings into display values for substitution. */
export function buildSubstitutionMap(
  specs: TemplateVariableSpec[],
  raw: Record<string, string>,
): { map: Record<string, string>; errors: string[] } {
  const errors: string[] = [];
  const map: Record<string, string> = {};

  for (const spec of specs) {
    const rawVal = raw[spec.key];
    const trimmed = rawVal?.trim() ?? "";

    if (spec.required && trimmed === "") {
      errors.push(`${spec.label} is required.`);
      continue;
    }

    if (trimmed === "") {
      map[spec.key] = "";
      continue;
    }

    switch (spec.type) {
      case "text":
        map[spec.key] = trimmed;
        break;
      case "number": {
        const n = Number(trimmed.replace(/,/g, ""));
        if (Number.isNaN(n)) {
          errors.push(`${spec.label} must be a valid number.`);
        } else {
          map[spec.key] = String(n);
        }
        break;
      }
      case "currency": {
        const n = Number(trimmed.replace(/[$,\s]/g, ""));
        if (Number.isNaN(n)) {
          errors.push(`${spec.label} must be a valid amount.`);
        } else if (n < 0) {
          errors.push(`${spec.label} cannot be negative.`);
        } else {
          map[spec.key] = formatCurrencyUsd(n);
        }
        break;
      }
      case "date": {
        const ok = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
        const d = ok ? new Date(trimmed + "T12:00:00") : null;
        if (!ok || !d || Number.isNaN(d.getTime())) {
          errors.push(`${spec.label} must be a valid date (YYYY-MM-DD).`);
        } else {
          map[spec.key] = trimmed;
        }
        break;
      }
      case "select": {
        const opts = spec.options ?? [];
        if (!opts.includes(trimmed)) {
          errors.push(`${spec.label}: choose a valid option.`);
        } else {
          map[spec.key] = trimmed;
        }
        break;
      }
      default:
        map[spec.key] = trimmed;
    }
  }

  return { map, errors };
}
