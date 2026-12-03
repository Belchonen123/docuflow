/** Canvas helpers for SignatureInput — PNG output for PDF embedding. */

export type Point = { x: number; y: number };

/** Moving-average smoothing on stroke polyline (simple alternative to Catmull-Rom). */
export function smoothStrokeAverage(pts: Point[], passes = 2): Point[] {
  if (pts.length < 3) return pts;
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: Point[] = [cur[0]!];
    for (let i = 1; i < cur.length - 1; i++) {
      const a = cur[i - 1]!;
      const b = cur[i]!;
      const c = cur[i + 1]!;
      next.push({
        x: (a.x + b.x + c.x) / 3,
        y: (a.y + b.y + c.y) / 3,
      });
    }
    next.push(cur[cur.length - 1]!);
    cur = next;
  }
  return cur;
}

export function initialsFromFullName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  return parts.map((w) => (w[0] ?? "").toUpperCase()).join("");
}

/** Rasterize typed name at 2× resolution (logical ~560×180 → 1120×360). */
export async function rasterizeTypedSignature(opts: {
  text: string;
  fontFamilyCss: string;
  logicalWidth?: number;
  logicalHeight?: number;
  scale?: number;
}): Promise<string> {
  const lw = opts.logicalWidth ?? 560;
  const lh = opts.logicalHeight ?? 180;
  const scale = opts.scale ?? 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(lw * scale);
  canvas.height = Math.floor(lh * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  await document.fonts.ready;

  const trimmed = opts.text.trim() || " ";
  let fontSize = Math.floor(52 * scale);
  ctx.font = `${fontSize}px ${opts.fontFamilyCss}`;
  let metrics = ctx.measureText(trimmed);
  while (metrics.width > canvas.width - 48 * scale && fontSize > 18 * scale) {
    fontSize -= Math.floor(2 * scale);
    ctx.font = `${fontSize}px ${opts.fontFamilyCss}`;
    metrics = ctx.measureText(trimmed);
  }

  ctx.fillStyle = "#171717";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(trimmed, canvas.width / 2, canvas.height / 2);
  return canvas.toDataURL("image/png");
}

function isBackgroundPixel(
  r: number,
  g: number,
  b: number,
  a: number,
): boolean {
  if (a < 12) return true;
  return r > 248 && g > 248 && b > 248;
}

/** Bounding box of non-background pixels. */
export function findContentBBox(
  imageData: ImageData,
): { x: number; y: number; w: number; h: number } | null {
  const { data, width, height } = imageData;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const a = data[i + 3] ?? 0;
      if (!isBackgroundPixel(r, g, b, a)) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX > maxX || minY > maxY) return null;
  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

const OUTPUT_LOGICAL_W = 560;
const OUTPUT_LOGICAL_H = 180;

/** Load image file → cropped PNG data URL (fits OUTPUT aspect). */
export async function rasterizeUploadedSignature(
  file: File,
  opts?: { maxBytes?: number; maxDimension?: number },
): Promise<string> {
  const maxBytes = opts?.maxBytes ?? 5 * 1024 * 1024;
  const maxDim = opts?.maxDimension ?? 4000;
  if (file.size > maxBytes) {
    throw new Error("file_too_large");
  }

  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("invalid_image");

  if (bitmap.width > maxDim || bitmap.height > maxDim) {
    bitmap.close();
    throw new Error("dimensions_too_large");
  }

  const src = document.createElement("canvas");
  src.width = bitmap.width;
  src.height = bitmap.height;
  const sctx = src.getContext("2d");
  if (!sctx) {
    bitmap.close();
    throw new Error("canvas_error");
  }
  sctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imageData = sctx.getImageData(0, 0, src.width, src.height);
  const bbox = findContentBBox(imageData);
  if (!bbox) {
    throw new Error("empty_image");
  }

  const crop = document.createElement("canvas");
  crop.width = bbox.w;
  crop.height = bbox.h;
  const cctx = crop.getContext("2d");
  if (!cctx) throw new Error("canvas_error");
  cctx.drawImage(
    src,
    bbox.x,
    bbox.y,
    bbox.w,
    bbox.h,
    0,
    0,
    bbox.w,
    bbox.h,
  );

  const aspectTarget = OUTPUT_LOGICAL_W / OUTPUT_LOGICAL_H;
  const cropAspect = bbox.w / bbox.h;
  const out = document.createElement("canvas");
  out.width = OUTPUT_LOGICAL_W * 2;
  out.height = OUTPUT_LOGICAL_H * 2;
  const octx = out.getContext("2d");
  if (!octx) throw new Error("canvas_error");
  octx.fillStyle = "#ffffff";
  octx.fillRect(0, 0, out.width, out.height);

  let dw = out.width;
  let dh = out.height;
  let dx = 0;
  let dy = 0;
  if (cropAspect > aspectTarget) {
    dh = Math.round(out.width / cropAspect);
    dy = Math.round((out.height - dh) / 2);
  } else {
    dw = Math.round(out.height * cropAspect);
    dx = Math.round((out.width - dw) / 2);
  }
  octx.drawImage(crop, dx, dy, dw, dh);

  return out.toDataURL("image/png");
}
