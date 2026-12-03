import { v } from "convex/values";

/** Reminder schedule stored on documents and templates. Intervals are hours after send (UTC). */
export const reminderScheduleValidator = v.object({
  enabled: v.boolean(),
  intervals: v.array(v.number()),
  channel: v.union(
    v.literal("email"),
    v.literal("sms"),
    v.literal("both"),
  ),
  stopAfterReminders: v.number(),
});
export const fieldValidationValidator = v.object({
  rule: v.union(
    v.literal("none"),
    v.literal("email"),
    v.literal("phone_us"),
    v.literal("ssn"),
    v.literal("zip_us"),
    v.literal("number"),
    v.literal("date_range"),
    v.literal("regex"),
  ),
  pattern: v.optional(v.string()),
  min: v.optional(v.number()),
  max: v.optional(v.number()),
  minDate: v.optional(v.number()),
  maxDate: v.optional(v.number()),
  errorMessage: v.optional(v.string()),
});

/** Convex validator for signatureFields.condition (matches convex/schema.ts). */
export const fieldConditionValidator = v.object({
  dependsOnFieldId: v.id("signatureFields"),
  operator: v.union(
    v.literal("equals"),
    v.literal("not_equals"),
    v.literal("checked"),
    v.literal("unchecked"),
    v.literal("filled"),
    v.literal("empty"),
  ),
  value: v.optional(v.string()),
});

/** Option row for radio / dropdown fields. */
export const fieldOptionRowValidator = v.object({
  label: v.string(),
  value: v.string(),
});

export const fieldPaymentSpecValidator = v.object({
  amountCents: v.number(),
  currency: v.string(),
  description: v.optional(v.string()),
});

/** Pass `null` to clear condition on update mutations. */
export const fieldConditionOrNullValidator = v.union(
  fieldConditionValidator,
  v.null(),
);
