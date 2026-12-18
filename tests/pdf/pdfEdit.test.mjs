// Acceptance A to D and N from docs/PDF-EDIT-ACCEPTANCE.md, without a browser.
// PDFs are written by app/lib/pdfEdit (pdf-lib) and read back by MuPDF (tests/pdf/readPdf.mjs).
import { beforeAll, describe, expect, it } from 'vitest';
import { createCanvas } from 'canvas';
import { PDFDocument, PDFName, PDFString, StandardFonts, degrees, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPdf, near } from './readPdf.mjs';

// geom.js measures text on a canvas. In the browser that is a real canvas; here node-canvas stands in.
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(`no <${tag}> in tests`); return createCanvas(1, 1); } };

const { buildPdf } = await import('../../app/lib/pdfEdit/pdf-out.js');
const { normalizePages } = await import('../../app/lib/pdfEdit/normalize.js');
const { fitText } = await import('../../app/lib/pdfEdit/geom.js');

/* ---------- fixtures ---------- */
async function plainPdf(labels = ['First page', 'Second page']) {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (const t of labels) d.addPage([612, 792]).drawText(t, { x: 72, y: 720, size: 14, font: f });
  return d.save();
}
/** A page turned a quarter and cropped away from the corner: the hard case for placing anything. */
async function sidewaysPdf() {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([600, 800]);
  p.drawText('Sideways page', { x: 100, y: 680, size: 14, font: f });
  p.setCropBox(20, 30, 560, 750); p.setRotation(degrees(90));
  p.node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [100, 670, 220, 700], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/old') } })));
  return d.save();
}
const png = (w, h) => { const c = createCanvas(w, h), g = c.getContext('2d'); g.fillStyle = '#00a000'; g.fillRect(0, 0, w, h); return { url: c.toDataURL('image/png'), w, h }; };

/* ---------- the same state the editor keeps ---------- */
async function source(id, bytes) {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise, pages = [];
  for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i), v = p.getViewport({ scale: 1, rotation: 0 }); pages.push({ w: v.width, h: v.height, rotate: p.rotate }); }
  return { id, bytes, pdf, pages };
}
function state(sources, pages, objs = [], assets = {}) {
  return { name: 'test', hash: '', sources, pages: pages.map((p, i) => ({ id: `p${i}`, rot: 0, ...p })), objs, signers: [], form: {}, log: [], assets };
}
async function views(S) {
  return Promise.all(S.pages.map(async (p) => {
    if (!p.src) return { W: p.w, H: p.h, rot: 0, transform: [1, 0, 0, -1, 0, p.h] };
    const s = S.sources.find((x) => x.id === p.src), rot = (s.pages[p.index].rotate + p.rot) % 360;
    const v = (await s.pdf.getPage(p.index + 1)).getViewport({ scale: 1, rotation: rot });
    return { W: v.width, H: v.height, rot, transform: v.transform };
  }));
}
async function save(S) {
  const built = await buildPdf(S, { mode: 'final', flatten: false }, await views(S), async () => []);
  const norm = await normalizePages(built.bytes);
  return { bytes: norm.bytes, flattened: norm.flattened, read: readPdf(norm.bytes) };
}
const ends = (a, b) => { const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.max(0.5, Math.abs(a[0] - b[0])), h = Math.max(0.5, Math.abs(a[1] - b[1])); return { x, y, w, h, pts: [a, b].map((p) => [(p[0] - x) / w, (p[1] - y) / h]) }; };
const shape = (page, box, tol = 3) => page.shapes.find((s) => near(s.box, box, tol));

describe('A. every kind of mark is in the saved PDF where it was placed', () => {
  let page, other;
  beforeAll(async () => {
    const s = await source('a', await plainPdf()), pic = png(120, 60);
    const S = state([s], [{ src: 'a', index: 0 }, { src: 'a', index: 1 }], [
      fitText({ type: 'text', page: 'p0', x: 152, y: 630, text: 'Dana Whitfield', font: 'sans', size: 12, color: '#111827', auto: true, w: 6 }),
      { type: 'check', page: 'p0', x: 73, y: 314, w: 14, h: 14, color: '#111827' },
      { type: 'cross', page: 'p0', x: 73, y: 338, w: 14, h: 14, color: '#111827' },
      { type: 'dot', page: 'p0', x: 73, y: 362, w: 14, h: 14, color: '#111827' },
      { type: 'img', page: 'p0', asset: 'pic', x: 300, y: 500, w: 120, h: 60 },
      { type: 'highlight', page: 'p0', x: 72, y: 233, w: 258, h: 14, color: '#FFE34D' },
      { type: 'line', page: 'p0', color: '#C62828', sw: 1.5, ...ends([72, 455], [300, 455]) },
      { type: 'whiteout', page: 'p0', x: 300, y: 640, w: 130, h: 30, color: '#FFFFFF' },
      { type: 'pen', page: 'p1', color: '#1B3FB5', sw: 2, x: 100, y: 560, w: 60, h: 40, pts: [[0, 0], [0.3, 0.9], [0.6, 0.2], [1, 1]] },
      { type: 'line', page: 'p1', color: '#C62828', sw: 2, ...ends([200, 560], [260, 600]) },
      { type: 'arrow', page: 'p1', color: '#C62828', sw: 2, ...ends([300, 560], [360, 600]) },
      { type: 'rect', page: 'p1', x: 100, y: 620, w: 60, h: 40, color: '#C62828', sw: 2, fill: null },
      { type: 'ellipse', page: 'p1', x: 200, y: 620, w: 60, h: 40, color: '#C62828', sw: 2, fill: null },
      { type: 'link', page: 'p1', x: 72, y: 690, w: 58, h: 15, url: 'https://example.com/rules' },
    ], { pic });
    const out = await save(S); [page, other] = out.read.pages;
    expect(out.flattened).toEqual([]);
  });
  it('keeps the page and its printed text', () => { expect(page.size).toEqual([612, 792]); expect(page.text).toContain('First page'); expect(other.text).toContain('Second page'); });
  it('text', () => { const l = page.lines.find((x) => x.text.includes('Dana Whitfield')); expect(near(l?.origin, [152, 630 + 0.9465 * 12], 1)).toBe(true); expect(l.size).toBe(12); });
  it('check', () => expect(shape(page, [73, 314, 87, 328])).toMatchObject({ kind: 'stroke' }));
  it('X', () => expect(shape(page, [73, 338, 87, 352])).toMatchObject({ kind: 'stroke' }));
  it('dot', () => expect(shape(page, [73, 362, 87, 376])).toMatchObject({ kind: 'fill' }));
  it('picture', () => expect(page.images.some((b) => near(b, [300, 500, 420, 560], 1))).toBe(true));
  it('highlight, in yellow', () => { const s = shape(page, [72, 233, 330, 247], 1); expect(s?.kind).toBe('fill'); expect(s.color[0]).toBeGreaterThan(0.95); expect(s.color[2]).toBeLessThan(0.4); });
  it('strikethrough', () => expect(shape(page, [72, 455, 300, 455.5], 1)).toMatchObject({ kind: 'stroke' }));
  it('whiteout, in white', () => expect(shape(page, [300, 640, 430, 670], 1)).toMatchObject({ kind: 'fill', color: [1, 1, 1] }));
  it('pen', () => expect(shape(other, [100, 560, 160, 600], 4)).toMatchObject({ kind: 'stroke' }));
  it('line', () => expect(shape(other, [200, 560, 260, 600], 1)).toMatchObject({ kind: 'stroke' }));
  it('arrow', () => expect(other.shapes.some((s) => s.kind === 'stroke' && s.box[0] >= 297 && s.box[1] >= 557 && near(s.box.slice(2), [360, 600], 3))).toBe(true));
  it('box', () => expect(shape(other, [100, 620, 160, 660], 1)).toMatchObject({ kind: 'stroke' }));
  it('ellipse', () => expect(shape(other, [200, 620, 260, 660], 1)).toMatchObject({ kind: 'stroke' }));
  it('link', () => expect(other.links.some((l) => l.uri === 'https://example.com/rules' && near(l.box, [72, 690, 130, 705], 1))).toBe(true));
});

describe('B. text the standard PDF fonts cannot write', () => {
  it('Hebrew is drawn as a picture at the same place', async () => {
    const s = await source('a', await plainPdf(['Only page']));
    const S = state([s], [{ src: 'a', index: 0 }], [fitText({ type: 'text', page: 'p0', x: 72, y: 400, text: 'שלום עולם', font: 'sans', size: 12, color: '#111827', auto: true, w: 6 })]);
    const { read } = await save(S);
    expect(read.pages[0].images.length).toBe(1);
    expect(near(read.pages[0].images[0], [72, 400], 2)).toBe(true);
  });
});

describe('C. a turned, cropped page', () => {
  const marks = (id) => [
    { type: 'rect', page: id, x: 100, y: 50, w: 100, h: 40, color: '#C62828', sw: 2, fill: null },
    fitText({ type: 'text', page: id, x: 300, y: 193, text: 'Upright', font: 'sans', size: 12, color: '#111827', auto: true, w: 6 }),
  ];
  it('comes out upright, uncropped, with marks where they were placed', async () => {
    const s = await source('a', await sidewaysPdf());
    const { read, flattened } = await save(state([s], [{ src: 'a', index: 0 }], marks('p0')));
    const p = read.pages[0];
    expect(flattened).toEqual([0]);
    expect(p.size).toEqual([750, 560]); expect(p.rot).toBe(0); expect(p.media).toEqual([0, 0, 750, 560]);
    expect(shape(p, [100, 50, 200, 90], 1)).toBeTruthy();
    expect(near(p.lines.find((l) => l.text.includes('Upright'))?.origin, [300, 193 + 0.9465 * 12], 1)).toBe(true);
    // The printed line starts 80 pt right and 650 pt up from the corner of the cropped sheet. Turned a quarter clockwise, that is 650 pt from the left and 80 pt down.
    expect(near(p.lines.find((l) => l.text.includes('Sideways'))?.origin, [650, 80], 1)).toBe(true);
    expect(p.links.some((l) => l.uri === 'https://example.com/old' && near(l.box, [640, 80, 670, 200], 1))).toBe(true);
  });
  it('turned once more in the editor', async () => {
    const s = await source('a', await sidewaysPdf());
    const { read } = await save(state([s], [{ src: 'a', index: 0, rot: 90 }], marks('p0')));
    const p = read.pages[0];
    expect(p.size).toEqual([560, 750]); expect(p.rot).toBe(0);
    expect(shape(p, [100, 50, 200, 90], 1)).toBeTruthy();
    expect(p.text).toContain('Sideways');
  });
});

describe('D. pages', () => {
  it('reorder, blank page, merge and delete', async () => {
    const a = await source('a', await plainPdf(['Alpha one', 'Alpha two', 'Alpha three'])), b = await source('b', await plainPdf(['Beta one']));
    const S = state([a, b], [{ src: 'a', index: 2 }, { w: 612, h: 792 }, { src: 'b', index: 0 }, { src: 'a', index: 0 }]);
    const { read } = await save(S);
    expect(read.pages.map((p) => p.text.trim())).toEqual(['Alpha three', '', 'Beta one', 'Alpha one']);
  });
  it('a mark follows its page when pages are reordered', async () => {
    const a = await source('a', await plainPdf());
    const S = state([a], [{ src: 'a', index: 1 }, { src: 'a', index: 0 }], [{ type: 'dot', page: 'p1', x: 200, y: 300, w: 14, h: 14, color: '#111827' }]);
    const { read } = await save(S);
    expect(read.pages[0].shapes).toEqual([]);
    expect(read.pages[1].text).toContain('First page'); expect(shape(read.pages[1], [200, 300, 214, 314])).toBeTruthy();
  });
  it('an untouched document is returned byte for byte', async () => {
    const bytes = await plainPdf();
    expect((await normalizePages(bytes)).bytes).toBe(bytes);
  });
});

describe('N. a PDF from the editor still takes signatures in the right place', () => {
  // The arithmetic signing used before it learned about turned and cropped pages (now convex/lib/pdfFieldPlacement.ts, checked in fieldPlacement.test.mjs). An editor PDF must suit even that.
  const fieldRectPdf = (field, pw, ph) => { const width = (field.width / 100) * pw, height = (field.height / 100) * ph; return { x: (field.x / 100) * pw, y: ph - (field.y / 100) * ph - height, width, height }; };
  const field = { x: 10, y: 20, width: 30, height: 5 };
  async function stamp(bytes) {
    const d = await PDFDocument.load(bytes), page = d.getPages()[0], { width, height } = page.getSize();
    page.drawRectangle({ ...fieldRectPdf(field, width, height), color: rgb(0, 0, 1) });
    return readPdf(await d.save()).pages[0];
  }
  const wanted = (p) => [0.1 * p.size[0], 0.2 * p.size[1], 0.4 * p.size[0], 0.25 * p.size[1]];
  it('on a page that was turned and cropped before editing', async () => {
    const s = await source('a', await sidewaysPdf());
    const { bytes } = await save(state([s], [{ src: 'a', index: 0 }]));
    const p = await stamp(bytes);
    expect(p.shapes.some((x) => x.kind === 'fill' && x.color[2] === 1 && near(x.box, wanted(p), 1))).toBe(true);
  });
  it('on a page turned in the editor', async () => {
    const s = await source('a', await plainPdf(['Only page']));
    const { bytes } = await save(state([s], [{ src: 'a', index: 0, rot: 90 }]));
    const p = await stamp(bytes);
    expect(p.size).toEqual([792, 612]);
    expect(p.shapes.some((x) => x.kind === 'fill' && x.color[2] === 1 && near(x.box, wanted(p), 1))).toBe(true);
  });
  it('and every page leaves the editor upright and uncropped', async () => {
    const s = await source('a', await sidewaysPdf());
    const { read, bytes } = await save(state([s], [{ src: 'a', index: 0, rot: 180 }]));
    expect(read.pages.every((p) => p.rot === 0 && p.media[0] === 0 && p.media[1] === 0 && (!p.crop || p.crop.join() === p.media.join()))).toBe(true);
    const raw = await PDFDocument.load(bytes); expect(raw.getPages()[0].node.get(PDFName.of('Rotate'))).toBeUndefined();
  });
});
