/**
 * Keeps placed fields with their pages when the PDF under a draft is replaced by an edited one.
 *
 * `pageMap[i]` describes page i of the new PDF: `from` is that page's 0-based index in the old PDF
 * (null for a page that is new), `rot` is how far it was turned, clockwise, in degrees.
 * Field boxes are percentages of the page as it is shown, measured from the top-left corner.
 */
export type PageMapEntry = { from: number | null; rot: number };

export type FieldBox = {
  /** 1-based page number. */
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

/** One quarter turn clockwise of a box on a page, in percent coordinates. */
function turnOnce(b: Omit<FieldBox, "page">): Omit<FieldBox, "page"> {
  return {
    x: 100 - b.y - b.height,
    y: b.x,
    width: b.height,
    height: b.width,
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Where a field ends up after the edit, or null when its page is gone. */
export function remapFieldBox(
  field: FieldBox,
  pageMap: PageMapEntry[],
): FieldBox | null {
  const index = pageMap.findIndex((p) => p.from === field.page - 1);
  if (index < 0) return null;
  const turns = ((((pageMap[index].rot / 90) % 4) + 4) % 4) | 0;
  let box = { x: field.x, y: field.y, width: field.width, height: field.height };
  for (let i = 0; i < turns; i++) box = turnOnce(box);
  return {
    page: index + 1,
    x: round(box.x),
    y: round(box.y),
    width: round(box.width),
    height: round(box.height),
  };
}

/** True when the map says every old page is still in its place and upright. */
export function isIdentityPageMap(
  pageMap: PageMapEntry[],
  oldPageCount: number,
): boolean {
  return (
    pageMap.length === oldPageCount &&
    pageMap.every((p, i) => p.from === i && p.rot % 360 === 0)
  );
}

/** Rejects maps a client could not have produced honestly. */
export function validatePageMap(
  pageMap: PageMapEntry[],
  oldPageCount: number,
): void {
  if (pageMap.length === 0) throw new Error("The edited PDF has no pages.");
  if (pageMap.length > 2000) throw new Error("The edited PDF has too many pages.");
  const seen = new Set<number>();
  for (const p of pageMap) {
    if (![0, 90, 180, 270].includes(p.rot)) {
      throw new Error("Pages can only be turned in quarter turns.");
    }
    if (p.from === null) continue;
    if (!Number.isInteger(p.from) || p.from < 0 || p.from >= oldPageCount) {
      throw new Error("The edited PDF refers to a page the document does not have.");
    }
    if (seen.has(p.from)) {
      throw new Error("The edited PDF uses the same original page twice.");
    }
    seen.add(p.from);
  }
}
