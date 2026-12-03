import { describe, expect, it } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import {
  evaluateCondition,
  excludedConditionTargets,
  operatorsForControllerType,
  wouldCreateConditionalCycle,
} from "./conditions";

const fid = (s: string) => s as Id<"signatureFields">;
const did = (s: string) => s as Id<"documents">;

function textField(
  id: string,
  opts: { condition?: Doc<"signatureFields">["condition"] } = {},
): Doc<"signatureFields"> {
  return {
    _id: fid(id),
    _creationTime: 0,
    documentId: did("d1"),
    page: 1,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    required: false,
    type: "text",
    value: "",
    ...opts,
  };
}

describe("evaluateCondition", () => {
  it("returns true when condition is missing", () => {
    expect(
      evaluateCondition(undefined, [], {}),
    ).toBe(true);
  });

  it("returns true when controller field is missing", () => {
    expect(
      evaluateCondition(
        { dependsOnFieldId: fid("x"), operator: "filled" },
        [],
        {},
      ),
    ).toBe(true);
  });

  it("stays visible when control state is indeterminate (empty text)", () => {
    const a = textField("a");
    const b = textField("b", {
      condition: { dependsOnFieldId: fid("a"), operator: "filled" },
    });
    expect(
      evaluateCondition(
        b.condition,
        [a, b],
        { [fid("a")]: "" },
      ),
    ).toBe(true);
  });

  it("evaluates equals on text", () => {
    const a = textField("a");
    const b = textField("b", {
      condition: {
        dependsOnFieldId: fid("a"),
        operator: "equals",
        value: "yes",
      },
    });
    expect(
      evaluateCondition(b.condition, [a, b], { [fid("a")]: "yes" }),
    ).toBe(true);
    expect(
      evaluateCondition(b.condition, [a, b], { [fid("a")]: "no" }),
    ).toBe(false);
  });

  it("evaluates checked on checkbox", () => {
    const cb: Doc<"signatureFields"> = {
      ...textField("c"),
      type: "checkbox",
    };
    const dep = textField("d", {
      condition: { dependsOnFieldId: fid("c"), operator: "checked" },
    });
    expect(
      evaluateCondition(dep.condition, [cb, dep], { [fid("c")]: "true" }),
    ).toBe(true);
    expect(
      evaluateCondition(dep.condition, [cb, dep], { [fid("c")]: "false" }),
    ).toBe(false);
  });
});

describe("wouldCreateConditionalCycle", () => {
  it("detects self-reference", () => {
    expect(
      wouldCreateConditionalCycle(fid("a"), fid("a"), []),
    ).toBe(true);
  });

  it("detects a two-node cycle", () => {
    const a = textField("a", {
      condition: { dependsOnFieldId: fid("b"), operator: "filled" },
    });
    const b = textField("b", {
      condition: { dependsOnFieldId: fid("a"), operator: "filled" },
    });
    expect(
      wouldCreateConditionalCycle(fid("a"), fid("b"), [a, b]),
    ).toBe(true);
  });

  it("allows a simple chain", () => {
    const a = textField("a");
    const b = textField("b", {
      condition: { dependsOnFieldId: fid("a"), operator: "filled" },
    });
    expect(
      wouldCreateConditionalCycle(fid("b"), fid("a"), [a, b]),
    ).toBe(false);
  });
});

describe("excludedConditionTargets", () => {
  it("includes self and controllers that close a cycle", () => {
    const a = textField("a", {
      condition: { dependsOnFieldId: fid("b"), operator: "filled" },
    });
    const b = textField("b", {
      condition: { dependsOnFieldId: fid("a"), operator: "filled" },
    });
    const ex = excludedConditionTargets(fid("b"), [a, b]);
    expect(ex.has("b")).toBe(true);
    expect(ex.has("a")).toBe(true);
  });
});

describe("operatorsForControllerType", () => {
  it("returns checkbox ops for checkbox", () => {
    expect(operatorsForControllerType("checkbox")).toEqual([
      "checked",
      "unchecked",
    ]);
  });

  it("returns text-like ops for text", () => {
    const ops = operatorsForControllerType("text");
    expect(ops).toContain("filled");
    expect(ops).toContain("equals");
  });
});
