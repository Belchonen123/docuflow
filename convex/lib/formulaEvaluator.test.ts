import { describe, expect, it } from "vitest";
import {
  evaluateFormula,
  formatFormulaNumber,
  validateFormulaSyntax,
} from "./formulaEvaluator";

describe("evaluateFormula", () => {
  it("parses literals and parentheses", () => {
    expect(evaluateFormula("2 + 3 * 4", () => undefined)).toEqual({
      ok: true,
      value: 14,
    });
    expect(evaluateFormula("(2 + 3) * 4", () => undefined)).toEqual({
      ok: true,
      value: 20,
    });
  });

  it("looks up numeric field values", () => {
    const lookup = (id: string) =>
      ({ a: "1,000.50", b: "" })[id];
    expect(
      evaluateFormula("{field:a}+{field:b}", lookup),
    ).toEqual({ ok: true, value: 1000.5 });
  });

  it("supports unary minus", () => {
    expect(evaluateFormula("-3+5", () => undefined)).toEqual({
      ok: true,
      value: 2,
    });
  });

  it("implements round(x,n)", () => {
    expect(
      evaluateFormula("round(3.14159,2)", () => undefined),
    ).toEqual({ ok: true, value: 3.14 });
  });

  it("implements sum", () => {
    expect(
      evaluateFormula("sum(1,2,3)", () => undefined),
    ).toEqual({ ok: true, value: 6 });
  });

  it("implements if(condition,a,b)", () => {
    expect(
      evaluateFormula("if(1,10,20)", () => undefined),
    ).toEqual({ ok: true, value: 10 });
    expect(
      evaluateFormula("if(0,10,20)", () => undefined),
    ).toEqual({ ok: true, value: 20 });
  });

  it("rejects division by zero", () => {
    const r = evaluateFormula("1/0", () => undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/zero/i);
  });

  it("rejects empty formula", () => {
    const r = evaluateFormula("   ", () => undefined);
    expect(r.ok).toBe(false);
  });
});

describe("validateFormulaSyntax", () => {
  it("accepts valid expressions", () => {
    expect(validateFormulaSyntax("1+2")).toEqual({ ok: true });
  });

  it("rejects invalid syntax", () => {
    const r = validateFormulaSyntax("1++");
    expect(r.ok).toBe(false);
  });
});

describe("formatFormulaNumber", () => {
  it("formats integers without decimals", () => {
    expect(formatFormulaNumber(42)).toBe("42");
  });

  it("trims trailing zeros", () => {
    expect(formatFormulaNumber(1.5)).toBe("1.5");
  });
});
