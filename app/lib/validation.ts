/** Shared field validation (canonical impl lives in convex/lib for Convex + Next). */
export type {
  FieldValidation,
  SignatureFieldTypeForValidation,
  ValidationRule,
} from "../../convex/lib/fieldValidation";
export {
  formatSigningStampServer,
  normalizeValidation,
  parseValueToUnixMs,
  validateFieldValue,
} from "../../convex/lib/fieldValidation";
