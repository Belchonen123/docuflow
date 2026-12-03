import { describe, expect, it } from "vitest";
import {
  formatSigningStampServer,
  normalizeValidation,
  parseValueToUnixMs,
  validateFieldValue,
} from "./fieldValidation";

describe("normalizeValidation", () => {
  it("defaults empty to none", () => {
    expect(normalizeValidation(undefined)).toEqual({ rule: "none" });
  });
});

describe("validateFieldValue", () => {
  it("skips validation for non-text types", () => {
    expect(
      validateFieldValue("x", { rule: "email" }, "checkbox"),
    ).toEqual({ ok: true });
  });

  it("allows empty optional values", () => {
    expect(
      validateFieldValue("  ", { rule: "email" }, "text"),
    ).toEqual({ ok: true });
  });

  it("validates email", () => {
    expect(
      validateFieldValue("a@b.co", { rule: "email" }, "text"),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue("bad", { rule: "email" }, "text").ok,
    ).toBe(false);
  });

  it("validates US phone (10 digits)", () => {
    expect(
      validateFieldValue("(555) 123-4567", { rule: "phone_us" }, "text"),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue("123", { rule: "phone_us" }, "text").ok,
    ).toBe(false);
  });

  it("validates SSN format", () => {
    expect(
      validateFieldValue("123-45-6789", { rule: "ssn" }, "text"),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue("123456789", { rule: "ssn" }, "text").ok,
    ).toBe(false);
  });

  it("validates ZIP", () => {
    expect(
      validateFieldValue("94107", { rule: "zip_us" }, "text"),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue("9410", { rule: "zip_us" }, "text").ok,
    ).toBe(false);
  });

  it("validates number min/max", () => {
    expect(
      validateFieldValue(
        "5",
        { rule: "number", min: 1, max: 10 },
        "text",
      ),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue(
        "0",
        { rule: "number", min: 1, max: 10 },
        "text",
      ).ok,
    ).toBe(false);
  });

  it("validates regex when pattern is set", () => {
    expect(
      validateFieldValue(
        "ab",
        { rule: "regex", pattern: "^a+b$" },
        "text",
      ),
    ).toEqual({ ok: true });
    expect(
      validateFieldValue(
        "xx",
        { rule: "regex", pattern: "^a+b$" },
        "text",
      ).ok,
    ).toBe(false);
  });
});

describe("parseValueToUnixMs", () => {
  it("parses ISO date", () => {
    const ms = parseValueToUnixMs("2024-06-01");
    expect(ms).not.toBeNull();
  });

  it("returns null for empty", () => {
    expect(parseValueToUnixMs("")).toBeNull();
  });
});

describe("formatSigningStampServer", () => {
  it("returns a non-empty string", () => {
    expect(formatSigningStampServer(Date.now()).length).toBeGreaterThan(0);
  });
});
