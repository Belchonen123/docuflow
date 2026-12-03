/**
 * Shared field value validation for signing (client + Convex).
 * Keep in sync with convex/schema.ts signatureFields.validation.
 */

export type ValidationRule =
  | "none"
  | "email"
  | "phone_us"
  | "ssn"
  | "zip_us"
  | "number"
  | "date_range"
  | "regex";

export type FieldValidation = {
  rule: ValidationRule;
  pattern?: string;
  min?: number;
  max?: number;
  minDate?: number;
  maxDate?: number;
  errorMessage?: string;
};

export type SignatureFieldTypeForValidation =
  | "signature"
  | "initial"
  | "date"
  | "text"
  | "checkbox";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SSN_RE = /^\d{3}-\d{2}-\d{4}$/;
const ZIP_RE = /^\d{5}(?:-\d{4})?$/;

function defaultError(rule: ValidationRule): string {
  switch (rule) {
    case "none":
      return "Invalid value.";
    case "email":
      return "Enter a valid email address.";
    case "phone_us":
      return "Enter a valid US phone number.";
    case "ssn":
      return "Enter an SSN in the format XXX-XX-XXXX.";
    case "zip_us":
      return "Enter a valid US ZIP code.";
    case "number":
      return "Enter a valid number.";
    case "date_range":
      return "Enter a valid date within the allowed range.";
    case "regex":
      return "This value does not match the required format.";
    default:
      return "Invalid value.";
  }
}

function fail(
  validation: FieldValidation | undefined,
  rule: ValidationRule,
): { ok: false; error: string } {
  const msg =
    validation?.errorMessage?.trim() ||
    defaultError(rule);
  return { ok: false, error: msg };
}

/** Parses timestamps (ms), ISO date strings, US locale strings from Date.parse */
export function parseValueToUnixMs(value: string): number | null {
  const t = value.trim();
  if (!t) return null;
  const directNum = Number(t);
  if (Number.isFinite(directNum) && directNum > 1e11 && String(directNum) === t) {
    return directNum;
  }
  const parsed = Date.parse(t);
  if (!Number.isFinite(parsed)) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (m) {
      const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return Number.isFinite(ms) ? ms : null;
    }
    return null;
  }
  return parsed;
}

export function normalizeValidation(
  v: FieldValidation | undefined | null,
): FieldValidation {
  if (!v || v.rule === undefined) return { rule: "none" };
  return v;
}

export function validateFieldValue(
  value: string,
  validation: FieldValidation | undefined,
  fieldType: SignatureFieldTypeForValidation,
): { ok: boolean; error?: string } {
  if (
    fieldType !== "text" &&
    fieldType !== "date"
  ) {
    return { ok: true };
  }

  const nv = normalizeValidation(validation);
  if (nv.rule === "none") {
    return { ok: true };
  }

  const trimmed = value.trim();

  // Empty optional fields skip rule checks (caller handles blocking invalid non-empty elsewhere if needed)
  if (trimmed.length === 0) {
    return { ok: true };
  }

  switch (nv.rule) {
    case "email": {
      if (!EMAIL_RE.test(trimmed)) return fail(nv, "email");
      return { ok: true };
    }
    case "phone_us": {
      const digits = trimmed.replace(/\D/g, "");
      let core = digits;
      if (digits.length === 11 && digits.startsWith("1")) core = digits.slice(1);
      if (core.length !== 10 || !/^\d{10}$/.test(core)) {
        return fail(nv, "phone_us");
      }
      return { ok: true };
    }
    case "ssn": {
      if (!SSN_RE.test(trimmed)) return fail(nv, "ssn");
      return { ok: true };
    }
    case "zip_us": {
      if (!ZIP_RE.test(trimmed)) return fail(nv, "zip_us");
      return { ok: true };
    }
    case "number": {
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return fail(nv, "number");
      if (nv.min !== undefined && n < nv.min) {
        return fail(nv, "number");
      }
      if (nv.max !== undefined && n > nv.max) {
        return fail(nv, "number");
      }
      return { ok: true };
    }
    case "date_range": {
      const ms = parseValueToUnixMs(trimmed);
      if (ms === null) return fail(nv, "date_range");
      if (nv.minDate !== undefined && ms < nv.minDate) {
        return fail(nv, "date_range");
      }
      if (nv.maxDate !== undefined && ms > nv.maxDate) {
        return fail(nv, "date_range");
      }
      return { ok: true };
    }
    case "regex": {
      const pattern = nv.pattern?.trim() ?? "";
      if (!pattern) return fail(nv, "regex");
      try {
        const re = new RegExp(pattern);
        if (!re.test(trimmed)) return fail(nv, "regex");
        return { ok: true };
      } catch {
        return fail(nv, "regex");
      }
    }
    default:
      return { ok: true };
  }
}

/** Same formatting as client formatSigningStamp for auto-fill date fields */
export function formatSigningStampServer(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
