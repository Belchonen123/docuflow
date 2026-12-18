import { describe, expect, it } from "vitest";
import {
  isIdentityPageMap,
  remapFieldBox,
  validatePageMap,
} from "./pageRemap";

const field = { page: 2, x: 10, y: 20, width: 30, height: 5 };
const same = (n: number) => ({ from: n, rot: 0 });

describe("remapFieldBox (acceptance E)", () => {
  it("leaves a field alone when nothing moved", () => {
    expect(remapFieldBox(field, [same(0), same(1), same(2)])).toEqual(field);
  });

  it("follows a page that was moved", () => {
    expect(remapFieldBox(field, [same(1), same(0), same(2)])).toEqual({
      ...field,
      page: 1,
    });
  });

  it("follows a page pushed down by a blank or merged page", () => {
    const map = [same(0), { from: null, rot: 0 }, same(1)];
    expect(remapFieldBox(field, map)?.page).toBe(3);
  });

  it("removes a field whose page was deleted", () => {
    expect(remapFieldBox(field, [same(0), same(2)])).toBeNull();
  });

  it("turns a field with its page, a quarter turn clockwise", () => {
    // Top-left corner (10, 20) of a 30 x 5 box. After the turn the old left edge is the top edge.
    expect(remapFieldBox(field, [same(0), { from: 1, rot: 90 }])).toEqual({
      page: 2,
      x: 75,
      y: 10,
      width: 5,
      height: 30,
    });
  });

  it("comes back to the start after four quarter turns", () => {
    let box = field;
    for (let i = 0; i < 4; i++) {
      box = remapFieldBox(box, [same(0), { from: 1, rot: 90 }])!;
    }
    expect(box).toEqual(field);
  });

  it("a half turn mirrors both ways", () => {
    expect(remapFieldBox(field, [same(0), { from: 1, rot: 180 }])).toEqual({
      page: 2,
      x: 60,
      y: 75,
      width: 30,
      height: 5,
    });
  });
});

describe("page map checks", () => {
  it("knows an untouched document", () => {
    expect(isIdentityPageMap([same(0), same(1)], 2)).toBe(true);
    expect(isIdentityPageMap([same(1), same(0)], 2)).toBe(false);
    expect(isIdentityPageMap([same(0)], 2)).toBe(false);
    expect(isIdentityPageMap([same(0), { from: 1, rot: 90 }], 2)).toBe(false);
  });

  it("refuses maps that cannot be real", () => {
    expect(() => validatePageMap([], 2)).toThrow();
    expect(() => validatePageMap([same(5)], 2)).toThrow();
    expect(() => validatePageMap([same(0), same(0)], 2)).toThrow();
    expect(() => validatePageMap([{ from: 0, rot: 45 }], 2)).toThrow();
    expect(() => validatePageMap([same(1), { from: null, rot: 0 }, same(0)], 2)).not.toThrow();
  });
});
