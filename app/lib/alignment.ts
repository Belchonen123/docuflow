/** Percent-space rectangles for overlay alignment (0–100). */

export type FieldRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type AlignmentGuide = {
  axis: "x" | "y";
  /** Percent along the axis where the line is drawn (vertical line at x=position, horizontal at y=position). */
  position: number;
  type: "edge" | "center";
};

export const DEFAULT_ALIGNMENT_THRESHOLD_PCT = 0.75;

export const GRID_STEP_PERCENT = 5;

function anchors(r: FieldRect) {
  return {
    left: r.x,
    right: r.x + r.width,
    cx: r.x + r.width / 2,
    top: r.y,
    bottom: r.y + r.height,
    cy: r.y + r.height / 2,
  };
}

function anchorMeta(
  kind: keyof ReturnType<typeof anchors>,
): { axis: "x" | "y"; type: "edge" | "center" } {
  if (kind === "left" || kind === "right") return { axis: "x", type: "edge" };
  if (kind === "cx") return { axis: "x", type: "center" };
  if (kind === "top" || kind === "bottom") return { axis: "y", type: "edge" };
  return { axis: "y", type: "center" };
}

function guidePositionForAnchor(
  kind: keyof ReturnType<typeof anchors>,
  r: FieldRect,
): number {
  const a = anchors(r);
  return a[kind];
}

/**
 * Returns alignment guides where the active rect's anchor matches another field's **same** anchor
 * within `threshold` percent.
 */
export function computeAlignmentGuides(
  activeRect: FieldRect,
  otherRects: FieldRect[],
  threshold: number = DEFAULT_ALIGNMENT_THRESHOLD_PCT,
): AlignmentGuide[] {
  const out: AlignmentGuide[] = [];
  const seen = new Set<string>();
  const A = anchors(activeRect);

  const kinds = [
    "left",
    "right",
    "cx",
    "top",
    "bottom",
    "cy",
  ] as const;

  for (const other of otherRects) {
    const B = anchors(other);
    for (const k of kinds) {
      const d = Math.abs(A[k] - B[k]);
      if (d > threshold) continue;
      const { axis, type } = anchorMeta(k);
      const position = guidePositionForAnchor(k, activeRect);
      const key = `${axis}:${position.toFixed(4)}:${type}:${k}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ axis, position, type });
    }
  }

  return out;
}

function nearestSnap1D(
  raw: number,
  candidates: number[],
  threshold: number,
): number {
  let best = raw;
  let bestDist = Infinity;
  for (const c of candidates) {
    const dist = Math.abs(c - raw);
    if (dist <= threshold && dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

/** Snap top-left for move; fixed width/height. */
export function snapTranslateRect(
  raw: FieldRect,
  otherRects: FieldRect[],
  threshold: number = DEFAULT_ALIGNMENT_THRESHOLD_PCT,
): FieldRect {
  const { width: w, height: h } = raw;
  let nx = raw.x;
  let ny = raw.y;

  const cxCandidates: number[] = [];
  const cyCandidates: number[] = [];
  for (const o of otherRects) {
    cxCandidates.push(o.x, o.x + o.width - w, o.x + o.width / 2 - w / 2);
    cyCandidates.push(o.y, o.y + o.height - h, o.y + o.height / 2 - h / 2);
  }

  nx = nearestSnap1D(nx, cxCandidates, threshold);
  ny = nearestSnap1D(ny, cyCandidates, threshold);

  nx = Math.max(0, Math.min(100 - w, nx));
  ny = Math.max(0, Math.min(100 - h, ny));

  return { x: nx, y: ny, width: w, height: h };
}

/** Snap width/height for bottom-right resize; fixed top-left. */
export function snapResizeSERect(
  raw: FieldRect,
  otherRects: FieldRect[],
  threshold: number = DEFAULT_ALIGNMENT_THRESHOLD_PCT,
): FieldRect {
  const nx = raw.x;
  const ny = raw.y;
  let nw = raw.width;
  let nh = raw.height;

  const wCandidates: number[] = [];
  const hCandidates: number[] = [];
  for (const o of otherRects) {
    const or = o.x + o.width;
    const oc = o.x + o.width / 2;
    // Same-anchor only: right-right; vertical centers (cx-cx) while fixing left edge.
    wCandidates.push(or - nx, 2 * (oc - nx));

    const ob = o.y + o.height;
    const ocy = o.y + o.height / 2;
    hCandidates.push(ob - ny, 2 * (ocy - ny));
  }

  nw = nearestSnap1D(nw, wCandidates, threshold);
  nh = nearestSnap1D(nh, hCandidates, threshold);

  nw = Math.max(2, Math.min(100 - nx, nw));
  nh = Math.max(2, Math.min(100 - ny, nh));

  return { x: nx, y: ny, width: nw, height: nh };
}

/** Snap top-left to nearest 5% grid intersection (corners). */
export function snapMoveRectToGrid(
  rect: FieldRect,
  stepPercent: number = GRID_STEP_PERCENT,
): FieldRect {
  const { width: w, height: h } = rect;
  const gx =
    Math.round(rect.x / stepPercent) * stepPercent;
  const gy =
    Math.round(rect.y / stepPercent) * stepPercent;
  const x = Math.max(0, Math.min(100 - w, gx));
  const y = Math.max(0, Math.min(100 - h, gy));
  return { ...rect, x, y };
}

/** Snap bottom-right corner to nearest grid intersections (fixed top-left). */
export function snapResizeRectToGrid(
  rect: FieldRect,
  stepPercent: number = GRID_STEP_PERCENT,
): FieldRect {
  const nx = rect.x;
  const ny = rect.y;
  let right = nx + rect.width;
  let bottom = ny + rect.height;
  right = Math.round(right / stepPercent) * stepPercent;
  bottom = Math.round(bottom / stepPercent) * stepPercent;
  let nw = Math.max(2, right - nx);
  let nh = Math.max(2, bottom - ny);
  nw = Math.min(nw, 100 - nx);
  nh = Math.min(nh, 100 - ny);
  return { x: nx, y: ny, width: nw, height: nh };
}

/** Bounding box of multiple rects (percent space). */
export function boundingRectOf(rects: FieldRect[]): FieldRect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}
