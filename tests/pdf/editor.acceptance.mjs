// Acceptance G to M from docs/PDF-EDIT-ACCEPTANCE.md.
// Drives the Edit PDF workspace in real Chrome with the mouse, applies, then opens the result with MuPDF.
// Run with `npm run test:editor`. Needs Google Chrome installed; downloads nothing.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { createCanvas } from 'canvas';
import { PDFDocument, PDFString, StandardFonts, degrees, rgb } from 'pdf-lib';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPdf, near } from './readPdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..'), OUT = path.join(here, 'out');
mkdirSync(OUT, { recursive: true });

/* ---------- build the test page ---------- */
await build({ entryPoints: [path.join(here, 'harness/harness.js')], outfile: path.join(OUT, 'harness.js'), bundle: true, format: 'esm', target: ['chrome120'], logLevel: 'error', external: ['canvas', 'fs', 'http', 'https', 'url', 'module', 'zlib', 'path'] });
copyFileSync(path.join(here, 'harness/index.html'), path.join(OUT, 'index.html'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const srv = createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), rel = u === '/' ? 'index.html' : u.slice(1);
  const file = rel.startsWith('pdfjs/') ? path.join(root, 'public', rel) : path.join(OUT, path.basename(rel));
  if (rel === 'favicon.ico') { r.writeHead(204); return r.end(); }
  if (!file.startsWith(root) || !existsSync(file)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); r.end(readFileSync(file));
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${srv.address().port}/`;

/* ---------- fixtures ---------- */
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
async function samplePdf() {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), b = await d.embedFont(StandardFonts.HelveticaBold);
  const a = d.addPage([612, 792]), line = (p, t, x, top, size = 11, font = f) => p.drawText(t, { x, y: 792 - top, size, font });
  line(a, 'Equipment loan agreement', 72, 90, 20, b);
  line(a, 'Items must be returned clean and in working order.', 72, 244);
  line(a, 'The borrower leaves a refundable deposit of $40.', 72, 334);
  line(a, 'Late returns are charged a daily fee.', 72, 458);
  for (const mid of [307.5, 331.5, 355.5]) a.drawRectangle({ x: 73, y: 792 - mid - 6.5, width: 13, height: 13, borderWidth: 1, borderColor: rgb(0, 0, 0), color: rgb(1, 1, 1) });
  line(d.addPage([612, 792]), 'Signatures', 72, 90, 20, b);
  return d.save();
}
async function sidewaysPdf() {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([600, 800]);
  p.drawText('Sideways page', { x: 100, y: 680, size: 14, font: f }); p.setCropBox(20, 30, 560, 750); p.setRotation(degrees(90));
  p.node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [100, 670, 220, 700], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/old') } })));
  return d.save();
}
async function onePage(text) { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([612, 792]).drawText(text, { x: 72, y: 700, size: 14, font: f }); return d.save(); }
{ const c = createCanvas(120, 60), g = c.getContext('2d'); g.fillStyle = '#00a000'; g.fillRect(0, 0, 120, 60); writeFileSync(path.join(OUT, 'green.png'), c.toBuffer('image/png')); }
writeFileSync(path.join(OUT, 'beta.pdf'), await onePage('Beta one'));

/* ---------- helpers ---------- */
let pass = 0, fail = 0;
const ok = (name, v, extra = '') => { v ? pass++ : fail++; console.log(`${v ? 'ok  ' : 'FAIL'} ${name}${v ? '' : '  ' + extra}`); };
const browser = await chromium.launch({ channel: 'chrome' });
const outside = [], errors = [];
async function fresh(bytes, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, ...opts }), page = await ctx.newPage();
  page.on('request', (r) => /^https?:/.test(r.url()) && !r.url().startsWith(url) && outside.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('response', (x) => x.status() >= 400 && errors.push(x.status() + ' ' + x.url()));
  await page.goto(url); await page.waitForSelector('body[data-ready]');
  await page.evaluate(([d]) => window.__load(d, 'test.pdf'), [b64(bytes)]); await page.waitForSelector('.page[data-painted]');
  return page;
}
/** Page point (in PDF points from the top-left of page n) to screen, scrolling it into view first. */
async function pt(pg, n, x, y) {
  return pg.evaluate(([n, x, y]) => {
    const e = document.querySelectorAll('.pe .page')[n], h = document.querySelector('.pe-pages'), k = e.offsetWidth / +e.dataset.w;
    let r = e.getBoundingClientRect(); const hr = h.getBoundingClientRect(), sy = r.top + y * k;
    if (sy < hr.top + 60 || sy > hr.bottom - 60) { h.scrollTop += sy - (hr.top + hr.height / 2); r = e.getBoundingClientRect(); }
    return [r.left + x * k, r.top + y * k];
  }, [n, x, y]);
}
const tool = (pg, t) => pg.click(`.pe [data-tool="${t}"]`);
const click = async (pg, n, x, y) => { const [a, b] = await pt(pg, n, x, y); await pg.mouse.click(a, b); };
const drag = async (pg, n, p, q) => { const [a, b] = await pt(pg, n, ...p), [c, d] = await pt(pg, n, ...q); await pg.mouse.move(a, b); await pg.mouse.down(); await pg.mouse.move((a + c) / 2, (b + d) / 2, { steps: 4 }); await pg.mouse.move(c, d, { steps: 4 }); await pg.mouse.up(); await pg.waitForTimeout(60); };
async function apply(pg, name, opts = {}) {
  const r = await pg.evaluate((o) => window.__apply(o), opts), bytes = Buffer.from(r.data, 'base64');
  writeFileSync(path.join(OUT, name), bytes);
  return { ...readPdf(new Uint8Array(bytes)), pageMap: r.pageMap, warnings: r.warnings };
}
const shape = (p, box, tol = 3) => p.shapes.find((s) => near(s.box, box, tol));
const line = (r, n, s) => r.pages[n].lines.find((l) => l.text.includes(s));
const texts = (r) => r.pages.map((p) => p.text).join('\n');

/* ---------- G, H, I, K: every tool on a two-page document ---------- */
{
  const pg = await fresh(await samplePdf());
  ok('G opens with 2 pages', (await pg.$$('.pe .page')).length === 2);
  await tool(pg, 'text'); await click(pg, 0, 152, 636); await pg.keyboard.type('Dana Whitfield'); await pg.keyboard.press('Escape');
  await tool(pg, 'check'); await click(pg, 0, 79.5, 307.5); await tool(pg, 'cross'); await click(pg, 0, 79.5, 331.5); await tool(pg, 'dot'); await click(pg, 0, 79.5, 355.5); await pg.keyboard.press('Escape');
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), tool(pg, 'image')]); await fc.setFiles(path.join(OUT, 'green.png')); await pg.waitForSelector('.pe[data-tool=image]'); await click(pg, 1, 450, 600);
  await tool(pg, 'highlight'); await drag(pg, 0, [70, 236], [330, 250]); await tool(pg, 'strike'); await drag(pg, 0, [70, 450], [300, 460]);
  await tool(pg, 'whiteout'); await drag(pg, 0, [300, 640], [430, 670]); await tool(pg, 'pen'); await drag(pg, 1, [100, 560], [160, 600]);
  await tool(pg, 'line'); await drag(pg, 1, [200, 560], [260, 600]); await tool(pg, 'arrow'); await drag(pg, 1, [300, 560], [360, 600]);
  await tool(pg, 'rect'); await drag(pg, 1, [100, 620], [160, 660]); await tool(pg, 'ellipse'); await drag(pg, 1, [200, 620], [260, 660]);
  await tool(pg, 'link'); await drag(pg, 1, [72, 690], [130, 705]); await pg.fill('.pe [data-k=linkUrl]', 'example.com/rules'); await pg.keyboard.press('Enter');
  await tool(pg, 'edit'); await pg.click('.pe .runs button[aria-label*="refundable deposit of $40"]'); await pg.keyboard.press('Control+A'); await pg.keyboard.type('The borrower leaves a refundable deposit of $75.'); await pg.keyboard.press('Escape');

  const count = () => pg.$$eval('.pe .obj', (e) => e.length), n0 = await count();
  await pg.click('.pe [data-act=undo]'); const n1 = await count(); await pg.click('.pe [data-act=redo]'); ok('I undo and redo', n1 < n0 && (await count()) === n0, `${n0} ${n1} ${await count()}`);
  await click(pg, 1, 450, 600); await pg.click('.pe [data-act=dup]'); ok('I duplicate', (await count()) === n0 + 1); await pg.keyboard.press('Delete'); ok('I delete', (await count()) === n0);
  await drag(pg, 1, [450, 600], [470, 560]); await click(pg, 1, 470, 560);
  const before = await pg.$eval('.pe .obj.sel', (e) => e.offsetWidth), hb = await (await pg.$('.pe .obj.sel .h.se')).boundingBox();
  await pg.mouse.move(hb.x + 6, hb.y + 6); await pg.mouse.down(); await pg.mouse.move(hb.x - 60, hb.y - 30, { steps: 5 }); await pg.mouse.up();
  const after = await pg.$eval('.pe .obj.sel', (e) => e.offsetWidth); ok('I resize', after < before - 30, `${before} ${after}`);
  await pg.keyboard.press('Escape'); await pg.evaluate(() => { document.querySelector('.pe-pages').scrollTop = 0; }); await pg.waitForTimeout(300); await pg.screenshot({ path: path.join(OUT, 'editor.png') });
  ok('I the editor reports unsaved changes', (await pg.evaluate(() => window.__state())).dirty === true);

  const r = await apply(pg, 'all-tools.pdf'), A = r.pages[0], B = r.pages[1];
  ok('G text', near(line(r, 0, 'Dana Whitfield')?.origin, [152, null]), JSON.stringify(line(r, 0, 'Dana Whitfield')));
  ok('G check', shape(A, [73, 301, 86, 314], 5)); ok('G X', shape(A, [74, 326, 85, 337], 5)); ok('G dot', shape(A, [74, 350, 85, 361], 3)?.kind === 'fill');
  // The picture is placed 244.8 pt wide, centred on (450, 600), dragged by (20, -40), then shrunk from its bottom-right corner.
  ok('G picture, moved', B.images.some((i) => near([i[0], i[1]], [470 - 122.4, 560 - 61.2], 4)), JSON.stringify(B.images));
  // A highlight snaps to the printed line it was dragged across. MuPDF says where that line is.
  const hl = line(r, 0, 'Items must be returned').box;
  ok('G highlight', A.shapes.some((s) => s.kind === 'fill' && s.color[0] > 0.95 && s.color[2] < 0.4 && near(s.box, [hl[0], hl[1], hl[2], hl[3]], 4)), JSON.stringify([hl, A.shapes.filter((s) => s.kind === 'fill')]));
  ok('G strikethrough', A.shapes.some((s) => s.kind === 'stroke' && s.color[0] > 0.7 && s.box[3] - s.box[1] < 4 && near(s.box, [72, 455, 248, 455], 6)), JSON.stringify(A.shapes.filter((s) => s.kind === 'stroke')));
  ok('G whiteout', shape(A, [300, 640, 430, 670])); ok('G pen', shape(B, [100, 560, 160, 600], 4)); ok('G line', shape(B, [200, 560, 260, 600], 4));
  ok('G arrow', B.shapes.some((s) => s.kind === 'stroke' && near(s.box.slice(2), [360, 600], 4) && s.box[0] > 290)); ok('G box', shape(B, [100, 620, 160, 660])); ok('G ellipse', shape(B, [200, 620, 260, 660]));
  ok('G link', B.links.some((l) => l.uri === 'https://example.com/rules' && near(l.box, [72, 690, 130, 705])), JSON.stringify(B.links));
  const e = line(r, 0, '$75'); ok('H reworded text sits on the old baseline', e && Math.abs(e.origin[1] - 334) < 1 && Math.abs(e.origin[0] - 72) < 1, JSON.stringify(e));
  ok('H the old wording is covered, not deleted', A.text.includes('$40') && A.shapes.some((s) => s.kind === 'fill' && near(s.box, [71, null, null, null], 2) && s.box[1] < 334 && s.box[3] > 334));
  ok('G pages unchanged in the map', JSON.stringify(r.pageMap) === JSON.stringify([{ from: 0, rot: 0 }, { from: 1, rot: 0 }]));
  const q = await apply(pg, 'removed.pdf', { raster: true });
  ok('K nothing extractable once covered text is removed for good', texts(q).trim() === '' && q.pages.length === 2 && q.pages[0].images.length === 1, texts(q));
  await pg.context().close();
}
/* ---------- J: pages ---------- */
{
  const pg = await fresh(await sidewaysPdf());
  await tool(pg, 'rect'); await drag(pg, 0, [100, 50], [200, 90]); await tool(pg, 'text'); await click(pg, 0, 300, 200); await pg.keyboard.type('Upright'); await pg.keyboard.press('Escape');
  let r = await apply(pg, 'sideways.pdf');
  ok('J marks land right on a turned, cropped page', r.pages[0].size.join() === '750,560' && r.pages[0].rot === 0 && near(shape(r.pages[0], [100, 50, 200, 90])?.box, [100, 50, 200, 90]) && near(line(r, 0, 'Upright')?.origin, [300, null], 3), JSON.stringify([r.pages[0].size, r.pages[0].shapes, line(r, 0, 'Upright')]));
  ok('J a link that was already on that page is kept', r.pages[0].links.some((l) => l.uri === 'https://example.com/old'), JSON.stringify(r.pages[0].links));
  await pg.click('.pe-thumbs .th [title=Rotate]'); await pg.waitForFunction(() => document.querySelector('.pe .page').dataset.w === '560');
  r = await apply(pg, 'sideways-turned.pdf');
  ok('J rotating carries the marks with the paper', r.pages[0].size.join() === '560,750' && !!shape(r.pages[0], [470, 100, 510, 200], 4) && r.pageMap[0].rot === 90, JSON.stringify([r.pages[0].size, r.pages[0].shapes, r.pageMap]));
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('.pe [data-act=addFile]')]); await fc.setFiles(path.join(OUT, 'beta.pdf'));
  await pg.waitForFunction(() => document.querySelectorAll('.pe .page').length === 2);
  await pg.click('.pe [data-act=addBlank]'); await pg.waitForFunction(() => document.querySelectorAll('.pe .page').length === 3);
  await pg.click('.pe-thumbs .th:nth-child(1) [title="Move down"]');
  r = await apply(pg, 'merged.pdf');
  ok('J merge, blank page, reorder', r.pages.length === 3 && r.pages[0].text.trim() === '' && r.pages[1].text.includes('Sideways') && r.pages[2].text.includes('Beta one') && JSON.stringify(r.pageMap.map((p) => p.from)) === '[null,0,null]', JSON.stringify([r.pages.map((p) => p.text), r.pageMap]));
  await pg.click('.pe-thumbs .th:nth-child(1) [title=Delete]'); r = await apply(pg, 'deleted.pdf');
  ok('J delete page', r.pages.length === 2 && r.pages[0].text.includes('Sideways'));
  await pg.context().close();
}
/* ---------- M: phone ---------- */
{
  const pg = await fresh(await samplePdf(), { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  await pg.tap('.pe [data-tool=check]'); const [a, b] = await pt(pg, 0, 79.5, 307.5); await pg.touchscreen.tap(a, b);
  ok('M tap to place', (await pg.$$('.pe .obj.t-check')).length === 1); await pg.screenshot({ path: path.join(OUT, 'phone.png') });
  ok('M options bar stays one line', await pg.$eval('.pe-strip', (e) => e.offsetHeight < 70));
  ok('M no sideways scroll', await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.pe-pages').scrollWidth <= document.querySelector('.pe-pages').clientWidth + 1));
  const r = await apply(pg, 'phone.pdf'); ok('M the tapped mark is in the PDF', !!shape(r.pages[0], [73, 301, 86, 314], 5), JSON.stringify(r.pages[0].shapes));
  await pg.context().close();
}
ok('L no request left the test page', !outside.length, outside.join()); ok('no script errors', !errors.length, errors.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
