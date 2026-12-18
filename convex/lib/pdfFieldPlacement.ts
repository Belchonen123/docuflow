/**
 * Where a field goes on a PDF page. Pure arithmetic: no pdf-lib, no Convex.
 *
 * The field editor stores a field as percentages of the page **as pdf.js shows it**: the visible
 * box (CropBox, else MediaBox) after the page's `/Rotate` is applied, origin top-left.
 * PDF drawing happens in the page's own user space: origin wherever the MediaBox puts it, y up,
 * and not rotated. The two only coincide on an upright page whose visible box starts at (0, 0).
 *
 * To keep every drawing call simple, fields are drawn in "upright space": origin at the
 * bottom-left corner of the page as displayed, y up, sized like the displayed page. `matrix`
 * maps upright space onto the page's user space, so text and images come out upright for the
 * reader whichever way the page is turned.
 */

export type PdfBox = { x: number; y: number; width: number; height: number };

export type PageGeometry = {
  /** The page's `/Rotate` value in degrees. Anything that is not a multiple of 90 counts as 0, as in pdf.js. */
  rotation: number;
  mediaBox: PdfBox;
  /** Omit when the page has no CropBox. */
  cropBox?: PdfBox;
};

/** PDF matrix [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

export type PagePlacement = {
  /** Size of the page as displayed, in points. */
  width: number;
  height: number;
  /** 0, 90, 180 or 270. */
  rotation: 0 | 90 | 180 | 270;
  /** Upright space → page user space. */
  matrix: Matrix;
  /** True when `matrix` changes nothing, i.e. upright space is the page's user space. */
  isIdentity: boolean;
};

type Edges = { x0: number; y0: number; x1: number; y1: number };

function edges(box: PdfBox): Edges {
  const xa = box.x;
  const xb = box.x + box.width;
  const ya = box.y;
  const yb = box.y + box.height;
  return {
    x0: Math.min(xa, xb),
    y0: Math.min(ya, yb),
    x1: Math.max(xa, xb),
    y1: Math.max(ya, yb),
  };
}

/** The part of the page a reader sees: CropBox clipped to the MediaBox, or the MediaBox when that is empty. */
export function visibleBox(mediaBox: PdfBox, cropBox?: PdfBox): Edges {
  const media = edges(mediaBox);
  if (!cropBox) return media;
  const crop = edges(cropBox);
  const hit: Edges = {
    x0: Math.max(media.x0, crop.x0),
    y0: Math.max(media.y0, crop.y0),
    x1: Math.min(media.x1, crop.x1),
    y1: Math.min(media.y1, crop.y1),
  };
  if (!(hit.x1 > hit.x0) || !(hit.y1 > hit.y0)) return media;
  return hit;
}

export function normalizeRotation(degrees: number): 0 | 90 | 180 | 270 {
  if (!Number.isFinite(degrees) || degrees % 90 !== 0) return 0;
  return ((((degrees % 360) + 360) % 360) as 0 | 90 | 180 | 270);
}

export function pagePlacement(page: PageGeometry): PagePlacement {
  const rotation = normalizeRotation(page.rotation);
  const { x0, y0, x1, y1 } = visibleBox(page.mediaBox, page.cropBox);
  const boxWidth = x1 - x0;
  const boxHeight = y1 - y0;

  let matrix: Matrix;
  let width = boxWidth;
  let height = boxHeight;
  if (rotation === 90) {
    // Shown turned a quarter clockwise: the sheet's bottom-left corner is the reader's top-left.
    matrix = [0, 1, -1, 0, x1, y0];
    width = boxHeight;
    height = boxWidth;
  } else if (rotation === 180) {
    matrix = [-1, 0, 0, -1, x1, y1];
  } else if (rotation === 270) {
    // Shown turned a quarter anticlockwise: the sheet's top-left corner is the reader's bottom-left.
    matrix = [0, -1, 1, 0, x0, y1];
    width = boxHeight;
    height = boxWidth;
  } else {
    matrix = [1, 0, 0, 1, x0, y0];
  }

  const isIdentity = rotation === 0 && x0 === 0 && y0 === 0;
  return { width, height, rotation, matrix, isIdentity };
}

/**
 * A field's box in upright space, in points. `x`, `y` is its bottom-left corner.
 * Field percentages are measured from the top-left corner of the displayed page.
 */
export function fieldRectUpright(
  field: { x: number; y: number; width: number; height: number },
  pageWidth: number,
  pageHeight: number,
): PdfBox {
  const width = (field.width / 100) * pageWidth;
  const height = (field.height / 100) * pageHeight;
  const x = (field.x / 100) * pageWidth;
  /** Top-left percent → bottom-left y for the same box (y runs up). */
  const y = pageHeight - (field.y / 100) * pageHeight - height;
  return { x, y, width, height };
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** The field's box in the page's own user space: the axis-aligned box around its four corners. */
export function fieldRectUserSpace(
  field: { x: number; y: number; width: number; height: number },
  page: PageGeometry,
): PdfBox {
  const placement = pagePlacement(page);
  const r = fieldRectUpright(field, placement.width, placement.height);
  const a = applyMatrix(placement.matrix, r.x, r.y);
  const b = applyMatrix(placement.matrix, r.x + r.width, r.y + r.height);
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return { x, y, width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) };
}
