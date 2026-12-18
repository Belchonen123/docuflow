// The check for stamping signed values on turned or cropped pages.
//
// A field is stored as percentages of the page as the field editor (pdf.js) shows it: rotation and
// crop box applied, measured from the top-left corner. Whatever the sheet's /Rotate and CropBox,
// the stamped value must land in that same box, upright for the reader.
//
// PDFs are built with pdf-lib, stamped by convex/lib/pdfFieldStamp.ts (the code generateSignedPDF
// runs) and read back with MuPDF (tests/pdf/readPdf.mjs), which is neither pdf-lib nor pdf.js.
// Three independent checks per page:
//   1. each mark is within 1 pt of the box worked out by hand from the percentages;
//   2. the page reads back the same as an upright, uncropped page of the displayed size stamped
//      with the same fields (so every kind of field is covered, not only the three named ones);
//   3. the rendered pixels of the signature picture have their corners the right way round.
import { describe, expect, it, vi } from 'vitest';
import { createCanvas } from 'canvas';
import * as mupdf from 'mupdf';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { readPdf, near } from './readPdf.mjs';
import { stampFieldsOnPdf } from '../../convex/lib/pdfFieldStamp.ts';
import { fieldRectUserSpace, pagePlacement } from '../../convex/lib/pdfFieldPlacement.ts';

// The first test pays for loading MuPDF and canvas, often while other test files are running.
vi.setConfig({ testTimeout: 60_000 });

/* ---------- fixtures ---------- */
const SHEET = [600, 800];
const CROP = [20, 30, 560, 750]; // x, y, width, height: starts away from the corner
const MEDIA_OFFSET = [-50, 40, 600, 800]; // a MediaBox that does not start at (0, 0)

async function sheetPdf({ rotate = 0, crop = null, media = null, size = SHEET } = {}) {
  const d = await PDFDocument.create(), p = d.addPage(size);
  if (media) p.setMediaBox(...media);
  if (crop) p.setCropBox(...crop);
  if (rotate) p.setRotation(degrees(rotate));
  return d.save();
}

/** A signature picture whose four corners differ, so a turned or mirrored stamp shows up. */
const QUADS = { tl: [255, 0, 0], tr: [0, 160, 0], bl: [0, 0, 255], br: [255, 200, 0] };
function signaturePng() {
  const c = createCanvas(240, 80), g = c.getContext('2d'), css = (v) => `rgb(${v.join(',')})`;
  g.fillStyle = css(QUADS.tl); g.fillRect(0, 0, 120, 40);
  g.fillStyle = css(QUADS.tr); g.fillRect(120, 0, 120, 40);
  g.fillStyle = css(QUADS.bl); g.fillRect(0, 40, 120, 40);
  g.fillStyle = css(QUADS.br); g.fillRect(120, 40, 120, 40);
  return c.toDataURL('image/png');
}

const F = {
  signature: { x: 10, y: 20, width: 30, height: 5 },
  text: { x: 50, y: 40, width: 30, height: 4 },
  date: { x: 50, y: 50, width: 30, height: 4 },
  checkbox: { x: 10, y: 60, width: 5, height: 5 },
  smallCheckbox: { x: 30, y: 60, width: 1.5, height: 1.5 },
  initial: { x: 70, y: 70, width: 8, height: 4 },
  dropdown: { x: 10, y: 80, width: 30, height: 4 },
  radio: { x: 50, y: 80, width: 30, height: 6 },
};
const field = (type, box, extra = {}) => ({ _id: `f_${type}_${box.x}_${box.y}`, documentId: 'd1', page: 1, required: false, type, ...box, ...extra });
const fields = () => [
  field('signature', F.signature, { value: signaturePng() }),
  field('text', F.text, { value: 'Dana Whitfield' }),
  field('date', F.date, { value: '2026-12-17' }),
  field('checkbox', F.checkbox, { value: 'true' }),
  field('checkbox', F.smallCheckbox, { value: 'true' }),
  field('initial', F.initial, { recipientId: 'r1' }),
  field('dropdown', F.dropdown, { value: 'b', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }] }),
  field('radio', F.radio, { value: 'b', options: [{ value: 'a', label: 'First choice' }, { value: 'b', label: 'Second choice' }] }),
];

/** The code path generateSignedPDF uses: load, stamp, save. */
async function stamp(bytes) {
  const d = await PDFDocument.load(bytes);
  await stampFieldsOnPdf(d, fields(), { recipientName: () => 'Dana Whitfield' });
  return d.save();
}

/** Colour of the rendered page at a point given in points from the displayed top-left corner. */
function pixels(bytes) {
  const page = mupdf.Document.openDocument(bytes, 'application/pdf').loadPage(0);
  const pm = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const px = pm.getPixels(), stride = pm.getStride(), n = pm.getNumberOfComponents();
  return (x, y) => { const i = Math.floor(y) * stride + Math.floor(x) * n; return [px[i], px[i + 1], px[i + 2]]; };
}
const closeColour = (got, want) => got.every((v, i) => Math.abs(v - want[i]) <= 12);

/* ---------- what the reader should see, from the percentages alone ---------- */
const boxOf = (b, W, H) => [b.x * W / 100, b.y * H / 100, (b.x + b.width) * W / 100, (b.y + b.height) * H / 100];
const fontSizeForBoxHeight = (h) => Math.min(12, Math.max(8, Math.floor(h * 0.62)));
const helvetica = (await PDFDocument.create()).embedStandardFont(StandardFonts.Helvetica);

function checkPage(bytes, W, H) {
  const p = readPdf(bytes).pages[0];
  expect(p.size).toEqual([W, H]);

  // Signature: a picture filling the field's box, the right way up.
  const sig = boxOf(F.signature, W, H);
  expect(p.images.length).toBe(1);
  expect(near(p.images[0], sig, 1), `signature at ${p.images[0]}, wanted ${sig}`).toBe(true);
  const at = pixels(bytes), qx = (sig[2] - sig[0]) / 4, qy = (sig[3] - sig[1]) / 4;
  expect(closeColour(at(sig[0] + qx, sig[1] + qy), QUADS.tl), 'signature top-left corner').toBe(true);
  expect(closeColour(at(sig[2] - qx, sig[1] + qy), QUADS.tr), 'signature top-right corner').toBe(true);
  expect(closeColour(at(sig[0] + qx, sig[3] - qy), QUADS.bl), 'signature bottom-left corner').toBe(true);
  expect(closeColour(at(sig[2] - qx, sig[3] - qy), QUADS.br), 'signature bottom-right corner').toBe(true);

  // Text: starts 3 pt inside the box's left edge, centred on its height, reading left to right.
  const t = boxOf(F.text, W, H), th = t[3] - t[1], size = fontSizeForBoxHeight(th);
  const baseline = t[3] - (th - helvetica.heightAtSize(size)) / 2;
  const line = p.lines.find((l) => l.text.includes('Dana Whitfield'));
  expect(line, 'text line').toBeTruthy();
  expect(near(line.origin, [t[0] + 3, baseline], 1), `text origin ${line.origin}, wanted ${[t[0] + 3, baseline]}`).toBe(true);
  expect(line.size).toBe(size);
  const lw = line.box[2] - line.box[0], lh = line.box[3] - line.box[1];
  expect(lw).toBeGreaterThan(lh * 3); // lying along the reader's horizontal, not up the page
  expect(near([lw], [helvetica.widthOfTextAtSize('Dana Whitfield', size)], 1.5)).toBe(true);
  expect(line.box[0]).toBeGreaterThanOrEqual(t[0]); expect(line.box[2]).toBeLessThanOrEqual(t[2]);

  // Date: right-aligned 3 pt inside the box's right edge.
  const dt = boxOf(F.date, W, H), dline = p.lines.find((l) => l.text.includes('2026-12-17'));
  expect(near([dline?.origin[0]], [dt[2] - 3 - helvetica.widthOfTextAtSize('2026-12-17', 11)], 1)).toBe(true);
  expect(dline.origin[1]).toBeGreaterThan(dt[1]); expect(dline.origin[1]).toBeLessThan(dt[3]);

  // Checkbox: a filled square, 76% of the box's short side, centred in the box.
  const c = boxOf(F.checkbox, W, H), inner = Math.min(c[2] - c[0], c[3] - c[1]) * 0.76, cx = (c[0] + c[2]) / 2, cy = (c[1] + c[3]) / 2;
  const square = [cx - inner / 2, cy - inner / 2, cx + inner / 2, cy + inner / 2];
  expect(p.shapes.some((s) => s.kind === 'fill' && near(s.box, square, 1)), `checkbox square wanted ${square}, got ${JSON.stringify(p.shapes.map((s) => s.box))}`).toBe(true);

  // Small checkbox: too small for a square, so an upright "X" inside (or just over) the box.
  const sc = boxOf(F.smallCheckbox, W, H), x = p.lines.find((l) => l.text.trim() === 'X');
  expect(x, 'small checkbox X').toBeTruthy();
  expect(near([x.origin[0]], [sc[0] + Math.min(sc[2] - sc[0], sc[3] - sc[1]) * 0.12], 1)).toBe(true);
  expect(x.origin[1]).toBeGreaterThan(sc[1]); expect(x.origin[1]).toBeLessThanOrEqual(sc[3] + 1);
  return p;
}

/** Marks only: what was stamped, without the page's own description. */
const marks = (p) => ({
  images: p.images,
  shapes: p.shapes.map((s) => ({ kind: s.kind, box: s.box })),
  lines: p.lines.map((l) => ({ text: l.text, origin: l.origin, box: l.box, size: l.size })),
});
function expectSameMarks(got, want, tol = 1) {
  const g = marks(got), w = marks(want);
  expect(g.images.length).toBe(w.images.length);
  g.images.forEach((b, i) => expect(near(b, w.images[i], tol), `image ${i}: ${b} vs ${w.images[i]}`).toBe(true));
  expect(g.shapes.map((s) => s.kind)).toEqual(w.shapes.map((s) => s.kind));
  g.shapes.forEach((s, i) => expect(near(s.box, w.shapes[i].box, tol), `shape ${i}: ${s.box} vs ${w.shapes[i].box}`).toBe(true));
  expect(g.lines.map((l) => l.text).sort()).toEqual(w.lines.map((l) => l.text).sort());
  for (const l of g.lines) {
    const twin = w.lines.find((k) => k.text === l.text);
    expect(near(l.origin, twin.origin, tol), `"${l.text}" origin ${l.origin} vs ${twin.origin}`).toBe(true);
    expect(near(l.box, twin.box, tol), `"${l.text}" box ${l.box} vs ${twin.box}`).toBe(true);
    expect(l.size).toBe(twin.size);
  }
}

/* ---------- the checks ---------- */
describe('P. signed values land where the field editor showed the field', () => {
  const cases = [];
  for (const rotate of [0, 90, 180, 270]) {
    cases.push({ name: `turned ${rotate}, no crop box`, rotate, crop: null, box: [SHEET[0], SHEET[1]] });
    cases.push({ name: `turned ${rotate}, crop box away from the corner`, rotate, crop: CROP, box: [CROP[2], CROP[3]] });
    cases.push({ name: `turned ${rotate}, media box away from the corner`, rotate, media: MEDIA_OFFSET, box: [MEDIA_OFFSET[2], MEDIA_OFFSET[3]] });
  }
  for (const c of cases) {
    it(c.name, async () => {
      const quarter = c.rotate === 90 || c.rotate === 270;
      const [W, H] = quarter ? [c.box[1], c.box[0]] : c.box;
      const out = await stamp(await sheetPdf(c));
      const page = checkPage(out, W, H);
      expect(page.rot).toBe(c.rotate); // the sheet itself is left as it was
      const upright = readPdf(await stamp(await sheetPdf({ size: [W, H] }))).pages[0];
      expectSameMarks(page, upright);
    });
  }

  it('a turn written as -90 or 450 is read like 270 or 90', async () => {
    for (const [given, same] of [[-90, 270], [450, 90]]) {
      const a = readPdf(await stamp(await sheetPdf({ rotate: given, crop: CROP }))).pages[0];
      const b = readPdf(await stamp(await sheetPdf({ rotate: same, crop: CROP }))).pages[0];
      expectSameMarks(a, b, 0.11);
    }
  });

  it('a field on the second page of a mixed document goes to that page only', async () => {
    const d = await PDFDocument.create();
    d.addPage(SHEET); const p2 = d.addPage(SHEET); p2.setCropBox(...CROP); p2.setRotation(degrees(270));
    const doc = await PDFDocument.load(await d.save());
    await stampFieldsOnPdf(doc, [field('checkbox', F.checkbox, { value: 'true', page: 2 }), field('text', F.text, { value: 'Page one', page: 1 })]);
    const [one, two] = readPdf(await doc.save()).pages;
    expect(one.shapes).toEqual([]); expect(one.text).toContain('Page one');
    const c = boxOf(F.checkbox, 750, 560), inner = 28 * 0.76, cx = (c[0] + c[2]) / 2, cy = (c[1] + c[3]) / 2;
    expect(two.shapes.some((s) => s.kind === 'fill' && near(s.box, [cx - inner / 2, cy - inner / 2, cx + inner / 2, cy + inner / 2], 1))).toBe(true);
    expect(two.text.trim()).toBe('');
  });
});

describe('Q. the placement arithmetic on its own', () => {
  const media = { x: 0, y: 0, width: 600, height: 800 }, crop = { x: 20, y: 30, width: 560, height: 750 };
  it('an upright page starting at the corner needs no transform', () => {
    expect(pagePlacement({ rotation: 0, mediaBox: media })).toMatchObject({ width: 600, height: 800, isIdentity: true, matrix: [1, 0, 0, 1, 0, 0] });
    expect(pagePlacement({ rotation: 0, mediaBox: media, cropBox: media }).isIdentity).toBe(true);
    expect(pagePlacement({ rotation: 360, mediaBox: media }).isIdentity).toBe(true);
  });
  it('a quarter turn swaps the displayed width and height', () => {
    expect(pagePlacement({ rotation: 90, mediaBox: media, cropBox: crop })).toMatchObject({ width: 750, height: 560, isIdentity: false });
    expect(pagePlacement({ rotation: 180, mediaBox: media, cropBox: crop })).toMatchObject({ width: 560, height: 750 });
  });
  it('a field maps to the right part of the sheet (worked by hand)', () => {
    // Turned a quarter clockwise, the sheet's bottom-left corner is the reader's top-left. The field is
    // 75..300 pt from the left and 112..140 pt down as displayed, so on the sheet it is 112..140 pt right
    // of the crop box's left edge (20) and 75..300 pt above its bottom edge (30).
    expect(fieldRectUserSpace(F.signature, { rotation: 90, mediaBox: media, cropBox: crop })).toEqual({ x: 132, y: 105, width: 28, height: 225 });
    // Upright but cropped: only shifted by the crop box's corner.
    const r = fieldRectUserSpace(F.signature, { rotation: 0, mediaBox: media, cropBox: crop });
    expect(near([r.x, r.y, r.width, r.height], [20 + 56, 30 + 750 - 150 - 37.5, 168, 37.5], 1e-9)).toBe(true);
  });
  it('a crop box that misses the page is ignored, as pdf.js does', () => {
    expect(pagePlacement({ rotation: 0, mediaBox: media, cropBox: { x: 900, y: 900, width: 50, height: 50 } })).toMatchObject({ width: 600, height: 800, isIdentity: true });
  });
});

describe('R. ordinary upright pages are stamped exactly as before', () => {
  // The arithmetic and drawing calls of convex/pdfGeneration.ts before this change, copied here.
  const fieldRectPdf = (f, pw, ph) => { const width = (f.width / 100) * pw, height = (f.height / 100) * ph; return { x: (f.x / 100) * pw, y: ph - (f.y / 100) * ph - height, width, height }; };
  const baselineFor = (y, h, font, size) => y + (h - font.heightAtSize(size)) / 2;
  // Saved without compressed object streams, so the two files' timestamps can be found and set aside.
  const PLAIN = { useObjectStreams: false };
  async function stampAsBefore(bytes) {
    const d = await PDFDocument.load(bytes), page = d.getPages()[0], font = await d.embedFont(StandardFonts.Helvetica);
    const { width: pw, height: ph } = page.getSize();
    for (const f of fields()) {
      const { x, y, width: w, height: h } = fieldRectPdf(f, pw, ph);
      if (f.type === 'signature') {
        page.drawImage(await d.embedPng(Buffer.from(f.value.split(',')[1], 'base64')), { x, y, width: w, height: h });
      } else if (f.type === 'text') {
        const size = fontSizeForBoxHeight(h);
        page.drawText(f.value, { x: x + 3, y: baselineFor(y, h, font, size), size, font, color: rgb(0, 0, 0), maxWidth: Math.max(w - 6, 4) });
      } else if (f.type === 'checkbox' && Math.min(w, h) * 0.76 >= 10) {
        const pad = Math.min(w, h) * 0.12, inner = Math.min(w - pad * 2, h - pad * 2);
        page.drawRectangle({ x: x + (w - inner) / 2, y: y + (h - inner) / 2, width: inner, height: inner, color: rgb(0.15, 0.15, 0.15), borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
      }
    }
    return d.save(PLAIN);
  }
  const only = (kinds) => { const all = fields(); return all.filter((f) => kinds.includes(f.type) && f !== all[4]); };
  /** What is drawn on the page, as written in the file. */
  const drawn = (bytes) => {
    const text = Buffer.from(bytes).toString('latin1');
    return text.replace(/D:\d{14}[^)]*/g, 'D:').replace(/\/ID \[[^\]]*\]/g, '');
  };

  for (const size of [[612, 792], [792, 612], SHEET]) {
    it(`${size.join(' x ')}: same bytes as the code it replaces`, async () => {
      const blank = await sheetPdf({ size });
      const before = await stampAsBefore(blank);
      const d = await PDFDocument.load(blank);
      await stampFieldsOnPdf(d, only(['signature', 'text', 'checkbox']));
      const after = await d.save(PLAIN);
      expect(drawn(after)).toContain('/Helvetica'); // readable, so the comparison below is of real content
      expect(drawn(after)).toBe(drawn(before));
      expect(marks(readPdf(after).pages[0])).toEqual(marks(readPdf(before).pages[0]));
    });
  }
});
