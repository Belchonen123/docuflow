import {
  PDFDocument, PDFName, PDFString, PDFArray, StandardFonts, BlendMode, LineCapStyle, LineJoinStyle, rgb, degrees,
  pushGraphicsState, popGraphicsState, concatTransformationMatrix, setLineJoin,
} from 'pdf-lib';
import { FONTS, LINE, cssFont, layout, measure, paths, fieldParts, invert, mul, apply, isRtl, fitText } from './geom.js';

export const PAYLOAD = 'dotted-line.json';
const col = (hex) => { const v = parseInt(hex.slice(1), 16); return rgb((v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255); };
const STD = {
  sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
export const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const dataBytes = (url) => unb64(url.slice(url.indexOf(',') + 1));

async function textPng(lines, o) {
  const k = 4, c = document.createElement('canvas'), lh = o.size * LINE;
  c.width = Math.ceil(o.w * k) + 8; c.height = Math.ceil(lines.length * lh * k) + 8;
  const g = c.getContext('2d'); g.scale(k, k); g.font = cssFont(o, o.size); g.fillStyle = o.color || '#111827';
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  lines.forEach((l, i) => {
    const w = measure(l, o); g.direction = isRtl(l) ? 'rtl' : 'ltr';
    g.fillText(l, xOff(o, w), i * lh + FONTS[o.font || 'sans'].base * o.size);
  });
  return { url: c.toDataURL('image/png'), w: c.width / k, h: c.height / k };
}
const xOff = (o, w) => (o.align === 'center' ? (o.w - w) / 2 : o.align === 'right' ? o.w - w : 0);

class Writer {
  constructor(doc, assets) { this.doc = doc; this.assets = assets; this.fonts = {}; this.imgs = {}; }
  async font(o) {
    const id = STD[o.font || 'sans'][(o.bold ? 1 : 0) + (o.italic ? 2 : 0)];
    return (this.fonts[id] ||= await this.doc.embedFont(StandardFonts[id]));
  }
  async image(key, url) {
    return (this.imgs[key] ||= await (url.startsWith('data:image/jpeg') ? this.doc.embedJpg(dataBytes(url)) : this.doc.embedPng(dataBytes(url))));
  }
  async text(page, o, H) {
    const lines = layout(o), f = await this.font(o), lh = o.size * LINE;
    let ok = true; try { lines.forEach((l) => f.encodeText(l)); } catch { ok = false; }
    if (!ok) {
      const p = await textPng(lines, o), im = await this.doc.embedPng(dataBytes(p.url));
      page.drawImage(im, { x: o.x, y: H - o.y - p.h, width: p.w, height: p.h }); return;
    }
    lines.forEach((l, i) => l && page.drawText(l, {
      x: o.x + xOff(o, f.widthOfTextAtSize(l, o.size)), y: H - o.y - i * lh - FONTS[o.font || 'sans'].base * o.size,
      size: o.size, font: f, color: col(o.color || '#111827'),
    }));
  }
  async draw(page, o, H) {
    if (o.type === 'text') return this.text(page, o, H);
    if (o.type === 'img') {
      const im = await this.image(o.asset, this.assets[o.asset].url);
      return page.drawImage(im, { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h });
    }
    for (const p of paths(o)) page.drawSvgPath(p.d, {
      x: o.x, y: H - o.y,
      ...(p.fill && { color: col(p.fill) }),
      ...(p.stroke && { borderColor: col(p.stroke), borderWidth: p.sw, borderLineCap: LineCapStyle.Round }),
      ...(p.multiply && { blendMode: BlendMode.Multiply }),
    });
  }
}

/** pdf-lib positions a rotated widget from a different corner for each rotation. */
function widgetBox(inv, o, rot) {
  const a = apply(inv, o.x, o.y), b = apply(inv, o.x + o.w, o.y + o.h);
  const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), rw = Math.abs(a[0] - b[0]), rh = Math.abs(a[1] - b[1]);
  const side = rot % 180 !== 0, w = side ? rh : rw, h = side ? rw : rh;
  return { x: rot === 90 || rot === 180 ? x + rw : x, y: rot === 180 || rot === 270 ? y + rh : y, width: w, height: h, ...(rot && { rotate: degrees(rot) }) };
}

function fillForm(doc, src, values, fallback) {
  const form = doc.getForm();
  for (const [k, v] of Object.entries(values)) {
    const cut = k.indexOf('\u0000'); if (k.slice(0, cut) !== src) continue;
    const name = k.slice(cut + 1); let f; try { f = form.getField(name); } catch { continue; }
    try {
      const t = f.constructor.name, has = (m) => typeof f[m] === 'function';
      if (has('setText')) {
        if (/[^\u0000-ÿ–—‘-”•…€]/.test(v)) { f.setText(''); fallback.push([name, v]); }
        else { if (has('getMaxLength') && f.getMaxLength() !== undefined && v.length > f.getMaxLength()) f.setMaxLength(v.length); f.setText(v); }
      } else if (has('check')) v ? f.check() : f.uncheck();
      else if (has('select')) v ? f.select(v) : has('clear') && f.clear();
    } catch (e) { fallback.push([name, typeof v === 'string' ? v : v ? 'X' : '']); }
  }
  return form;
}

/**
 * @param S       app state
 * @param opt     {mode:'final'|'open', flatten, record}
 * @param views   per page: {W, H, transform, rot} for the page as displayed
 * @param widgets async (srcId, fieldName) => [{page, x, y, w, h}] where a form field sits on screen
 */
export async function buildPdf(S, opt, views, widgets) {
  const warnings = [], overlay = [];
  const docs = {};
  const first = S.sources.find((s) => S.pages.some((p) => p.src === s.id));
  const srcPages = (id) => S.pages.filter((p) => p.src === id).map((p) => p.index);
  const intact = first && S.pages.every((p, i) => p.src === first.id && p.index === i) && S.pages.length === first.pages.length;

  for (const s of S.sources) {
    if (!srcPages(s.id).length) continue;
    const d = await PDFDocument.load(s.bytes, { updateMetadata: false });
    const hasForm = !!d.catalog.lookup(PDFName.of('AcroForm'));
    if (hasForm) {
      const miss = []; const form = fillForm(d, s.id, S.form, miss);
      for (const [name, v] of miss) for (const b of await widgets(s.id, name)) {
        const t = { type: 'text', font: 'sans', color: '#111827', text: v, size: Math.min(11, b.h * .7), auto: b.h < 34, w: b.w - 4 };
        fitText(t); overlay.push({ ...t, page: b.page, x: b.x + 2, y: b.h < 34 ? b.y + (b.h - t.h) / 2 : b.y + 2 });
      }
      if (opt.flatten || !intact) {
        try { form.flatten(); } catch { warnings.push('Some form fields in this PDF could not be locked, so they stay editable.'); }
      }
    }
    docs[s.id] = d;
  }

  let out;
  if (intact) out = docs[first.id];
  else {
    out = await PDFDocument.create();
    for (const p of S.pages) {
      if (p.src) { const [c] = await out.copyPages(docs[p.src], [p.index]); out.addPage(c); }
      else out.addPage([p.w, p.h]);
    }
  }
  const W = new Writer(out, S.assets), pages = out.getPages(), taken = new Set();
  const wantForm = opt.mode === 'open' && S.objs.some((o) => o.type === 'field' && !o.done);
  const form = wantForm ? out.getForm() : null;

  for (let i = 0; i < S.pages.length; i++) {
    const p = S.pages[i], page = pages[i], v = views[i];
    if (p.rot) page.setRotation(degrees(v.rot));
    const inv = invert(v.transform), M = mul(inv, [1, 0, 0, -1, 0, v.H]);
    const mine = [...S.objs, ...overlay].filter((o) => o.page === p.id);
    if (!mine.length) continue;
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...M), setLineJoin(LineJoinStyle.Round));
    for (const o of mine) {
      if (o.type === 'link') continue;
      if (o.type === 'field') { if (o.done || (opt.mode === 'final' && o.value)) for (const q of fieldParts(o, S.assets)) await W.draw(page, q, v.H); }
      else await W.draw(page, o, v.H);
    }
    page.pushOperators(popGraphicsState());

    for (const o of mine) {
      if (o.type === 'link' && o.url) {
        const a = apply(inv, o.x, o.y), b = apply(inv, o.x + o.w, o.y + o.h);
        page.node.addAnnot(out.context.register(out.context.obj({
          Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], F: 4,
          Rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(o.url) },
        })));
      }
      if (form && o.type === 'field' && !o.done) {
        const who = S.signers.find((s) => s.id === o.signer), tint = col(who?.color || '#FFD43B');
        const box = { ...widgetBox(inv, o, v.rot % 360), borderWidth: 1, borderColor: tint, backgroundColor: rgb(1, 1, .94) };
        const name = `dl_${o.id}`; if (taken.has(name)) continue; taken.add(name);
        if (o.kind === 'checkbox') { const f = form.createCheckBox(name); f.addToPage(page, box); if (o.value) f.check(); }
        else if (o.kind === 'dropdown') {
          const f = form.createDropdown(name); f.addOptions(o.options?.length ? o.options : ['Yes', 'No']); if (o.value) f.select(o.value); f.addToPage(page, box);
        } else {
          const f = form.createTextField(name), sig = o.kind === 'sign' || o.kind === 'initials';
          if (o.h > 34 && !sig) f.enableMultiline();
          let txt = sig ? (o.kind === 'sign' ? 'Sign here' : 'Initial') : (o.value || '');
          if (/[^\u0000-ÿ]/.test(txt)) txt = '';
          f.setText(txt); f.addToPage(page, box); f.setFontSize(Math.min(11, Math.max(6, o.h * .55)));
          if (sig) f.enableReadOnly(); if (o.required && !sig) f.enableRequired();
        }
      }
    }
  }

  if (opt.record) await addRecord(out, W, S);
  if (opt.payload) await out.attach(new TextEncoder().encode(JSON.stringify(opt.payload)), PAYLOAD, { mimeType: 'application/json', description: 'Signing fields for Dotted Line' });
  out.setProducer('Dotted Line'); out.setModificationDate(new Date());
  return { bytes: await out.save(), warnings };
}

async function addRecord(out, W, S) {
  const w = 612, h = 792, L = 64; let page = out.addPage([w, h]), y = 70;
  const put = async (text, o = {}) => {
    const t = { type: 'text', font: 'sans', size: 10, color: '#16202B', text, x: L, w: w - L * 2, ...o }; fitText(t);
    if (y + t.h > h - 60) { page = out.addPage([w, h]); y = 70; }
    await W.text(page, { ...t, y }, h); y += t.h + (o.gap ?? 4);
  };
  await put('Signing record', { size: 22, bold: true, gap: 16 });
  await put(S.name, { size: 12, bold: true, gap: 4 });
  await put(`${S.pages.length} ${S.pages.length === 1 ? 'page' : 'pages'}. Record created ${stamp(new Date())}.`, { gap: 14 });
  await put('Original file fingerprint (SHA-256)', { bold: true });
  await put(S.hash || 'Not available', { font: 'mono', size: 9, gap: 22 });
  for (const e of S.log) {
    page.drawLine({ start: { x: L, y: h - y + 8 }, end: { x: w - L, y: h - y + 8 }, thickness: .75, color: rgb(.75, .79, .83) });
    await put(e.name, { size: 12, bold: true });
    await put(`Signed ${stamp(new Date(e.at))}`);
    await put(`${e.count} ${e.count === 1 ? 'field' : 'fields'} completed. Agreed to sign electronically.`, { gap: e.asset ? 8 : 18 });
    const a = S.assets[e.asset];
    if (a) {
      const k = Math.min(160 / a.w, 44 / a.h); if (y + 60 > h - 60) { page = out.addPage([w, h]); y = 70; }
      await W.draw(page, { type: 'img', asset: e.asset, x: L, y, w: a.w * k, h: a.h * k }, h); y += a.h * k + 22;
    }
  }
  await put('Names and times come from the signers and the devices they used. Dotted Line did not check anyone’s identity.', { size: 9, color: '#52606D' });
}
const stamp = (d) => `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;

/** Rebuild a PDF from page pictures, so nothing hidden underneath survives. */
export async function picturesPdf(shots) {
  const d = await PDFDocument.create();
  for (const s of shots) { const im = await d.embedJpg(s.jpg); d.addPage([s.w, s.h]).drawImage(im, { x: 0, y: 0, width: s.w, height: s.h }); }
  d.setProducer('Dotted Line'); return d.save();
}
export async function canEdit(bytes) {
  try { const d = await PDFDocument.load(bytes, { updateMetadata: false }); d.getPages(); return true; } catch { return false; }
}
