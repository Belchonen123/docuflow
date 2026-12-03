import type { Doc, Id } from "@/convex/_generated/dataModel";

type FieldDoc = Doc<"signatureFields">;

export type BulkGeomPatch = {
  fieldId: Id<"signatureFields">;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
};

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, v));
}

function fieldsByPage(fields: FieldDoc[]): Map<number, FieldDoc[]> {
  const m = new Map<number, FieldDoc[]>();
  for (const f of fields) {
    const p = f.page;
    const arr = m.get(p) ?? [];
    arr.push(f);
    m.set(p, arr);
  }
  return m;
}

/** Selected fields grouped by page (page-local percent coords). */
export function selectedFieldsByPage(
  mergedFields: FieldDoc[],
  selected: ReadonlySet<string>,
): Map<number, FieldDoc[]> {
  const sel = mergedFields.filter((f) => selected.has(f._id as string));
  return fieldsByPage(sel);
}

export function alignLeft(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const minX = Math.min(...pageFields.map((f) => f.x));
  return pageFields.map((f) => ({
    fieldId: f._id,
    x: clampPct(minX),
  }));
}

export function alignRight(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const maxR = Math.max(...pageFields.map((f) => f.x + f.width));
  return pageFields.map((f) => ({
    fieldId: f._id,
    x: clampPct(maxR - f.width),
  }));
}

export function alignTop(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const minY = Math.min(...pageFields.map((f) => f.y));
  return pageFields.map((f) => ({
    fieldId: f._id,
    y: clampPct(minY),
  }));
}

export function alignBottom(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const maxB = Math.max(...pageFields.map((f) => f.y + f.height));
  return pageFields.map((f) => ({
    fieldId: f._id,
    y: clampPct(maxB - f.height),
  }));
}

/** Align horizontal centers to bbox vertical midline (percent-x = bbox center x). */
export function centerHorizontally(pageFields: FieldDoc[]): BulkGeomPatch[] {
  if (pageFields.length === 0) return [];
  let minX = Infinity;
  let maxR = -Infinity;
  for (const f of pageFields) {
    minX = Math.min(minX, f.x);
    maxR = Math.max(maxR, f.x + f.width);
  }
  const bboxCx = (minX + maxR) / 2;
  return pageFields.map((f) => ({
    fieldId: f._id,
    x: clampPct(bboxCx - f.width / 2),
  }));
}

/** Align vertical centers to bbox horizontal midline. */
export function centerVertically(pageFields: FieldDoc[]): BulkGeomPatch[] {
  if (pageFields.length === 0) return [];
  let minY = Infinity;
  let maxB = -Infinity;
  for (const f of pageFields) {
    minY = Math.min(minY, f.y);
    maxB = Math.max(maxB, f.y + f.height);
  }
  const bboxCy = (minY + maxB) / 2;
  return pageFields.map((f) => ({
    fieldId: f._id,
    y: clampPct(bboxCy - f.height / 2),
  }));
}

/** Evenly distribute horizontal centers between leftmost and rightmost field (endpoints fixed). */
export function distributeHorizontally(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const n = pageFields.length;
  if (n < 3) return [];
  const sorted = [...pageFields].sort(
    (a, b) => a.x + a.width / 2 - (b.x + b.width / 2),
  );
  const leftCx = sorted[0].x + sorted[0].width / 2;
  const rightCx = sorted[n - 1].x + sorted[n - 1].width / 2;
  if (Math.abs(rightCx - leftCx) < 1e-6) return [];
  const out: BulkGeomPatch[] = [];
  for (let i = 1; i <= n - 2; i++) {
    const f = sorted[i];
    const t = i / (n - 1);
    const targetCx = leftCx + t * (rightCx - leftCx);
    out.push({
      fieldId: f._id,
      x: clampPct(targetCx - f.width / 2),
    });
  }
  return out;
}

/** Evenly distribute vertical centers between topmost and bottommost field (endpoints fixed). */
export function distributeVertically(pageFields: FieldDoc[]): BulkGeomPatch[] {
  const n = pageFields.length;
  if (n < 3) return [];
  const sorted = [...pageFields].sort(
    (a, b) => a.y + a.height / 2 - (b.y + b.height / 2),
  );
  const topCy = sorted[0].y + sorted[0].height / 2;
  const botCy = sorted[n - 1].y + sorted[n - 1].height / 2;
  if (Math.abs(botCy - topCy) < 1e-6) return [];
  const out: BulkGeomPatch[] = [];
  for (let i = 1; i <= n - 2; i++) {
    const f = sorted[i];
    const t = i / (n - 1);
    const targetCy = topCy + t * (botCy - topCy);
    out.push({
      fieldId: f._id,
      y: clampPct(targetCy - f.height / 2),
    });
  }
  return out;
}
