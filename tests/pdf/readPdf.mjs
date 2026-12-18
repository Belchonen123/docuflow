// Independent reading of a saved PDF with MuPDF: words, pictures, vector shapes and links.
// The app writes PDFs with pdf-lib and shows them with pdf.js; neither is used here.
// All boxes are [x0, y0, x1, y1] in points from the top-left corner of the page as it is displayed.
import * as mupdf from 'mupdf';

const r1 = (v) => Math.round(v * 10) / 10;
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const boxOf = (pts) => {
  const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
  return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)].map(r1);
};
function pathBox(path, ctm) {
  const pts = [];
  path.walk({
    moveTo: (x, y) => pts.push(at(ctm, x, y)),
    lineTo: (x, y) => pts.push(at(ctm, x, y)),
    curveTo: (a, b, c, d, e, f) => pts.push(at(ctm, a, b), at(ctm, c, d), at(ctm, e, f)),
    closePath: () => {},
  });
  return pts.length ? boxOf(pts) : null;
}
const rgbOf = (cs, color) => {
  if (!color) return null;
  if (color.length === 1) return [color[0], color[0], color[0]].map((v) => +v.toFixed(3));
  if (color.length === 3) return color.map((v) => +v.toFixed(3));
  return [...color].map((v) => +v.toFixed(3));
};

/** @param {Uint8Array} bytes */
export function readPdf(bytes) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const pages = [];
  for (let n = 0; n < doc.countPages(); n++) {
    const page = doc.loadPage(n), b = page.getBounds();
    const shapes = [], images = [];
    const dev = new mupdf.Device({
      fillPath(path, _evenOdd, ctm, cs, color) { const box = pathBox(path, ctm); if (box) shapes.push({ box, kind: 'fill', color: rgbOf(cs, color) }); },
      strokePath(path, _stroke, ctm, cs, color) { const box = pathBox(path, ctm); if (box) shapes.push({ box, kind: 'stroke', color: rgbOf(cs, color) }); },
      fillImage(_image, ctm) { images.push(boxOf([at(ctm, 0, 0), at(ctm, 1, 0), at(ctm, 0, 1), at(ctm, 1, 1)])); },
    });
    page.run(dev, mupdf.Matrix.identity); dev.close();
    const st = JSON.parse(page.toStructuredText('preserve-whitespace').asJSON());
    const lines = st.blocks.filter((k) => k.type === 'text').flatMap((k) => k.lines).map((l) => ({
      text: l.text, box: [l.bbox.x, l.bbox.y, l.bbox.x + l.bbox.w, l.bbox.y + l.bbox.h].map(r1), origin: [r1(l.x), r1(l.y)], size: r1(l.font.size), font: l.font.name,
    }));
    const obj = page.getObject?.();
    let rot = 0, crop = null, media = null;
    try { const v = obj.getInheritable('Rotate'); rot = v && !v.isNull() ? v.asNumber() : 0; } catch {}
    const nums = (name) => { try { const a = obj.getInheritable(name); if (!a || a.isNull()) return null; return [0, 1, 2, 3].map((i) => a.get(i).asNumber()); } catch { return null; } };
    media = nums('MediaBox'); crop = nums('CropBox');
    pages.push({
      size: [Math.round(b[2] - b[0]), Math.round(b[3] - b[1])], rot, media, crop,
      text: lines.map((l) => l.text).join('\n'), lines, images, shapes,
      links: page.getLinks().map((l) => ({ uri: l.getURI(), box: l.getBounds().map(r1) })),
      widgets: (page.getWidgets?.() || []).length,
    });
  }
  return { pages };
}

/** True when every number in `got` is within `tol` of the one in `want` (null in `want` matches anything). */
export const near = (got, want, tol = 3) => !!got && want.every((v, i) => v == null || Math.abs(got[i] - v) <= tol);
