// The Edit PDF workspace. Plain DOM, no framework, so the same file runs inside the Next.js page
// and inside the browser acceptance test. Adapted from Dotted Line's src/main.js (build-v1, c8381a4):
// the editing tools and page list are kept, signing and saving are left to DocuFlow.
import { buildPdf, picturesPdf, canEdit } from './pdf-out.js';
import { FONTS, cssFont, layout, fitText, paths, mul } from './geom.js';
import { normalizePages } from './normalize.js';

const uid = () => Math.random().toString(36).slice(2, 10);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'style') for (const [a, b] of Object.entries(v)) a.startsWith('--') ? e.style.setProperty(a, b) : (e.style[a] = b);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter((x) => x != null && x !== false));
  return e;
};
const NS = 'http://www.w3.org/2000/svg';
const svg = (w, h, list) => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${Math.max(w, 0.01)} ${Math.max(h, 0.01)}`);
  s.setAttribute('preserveAspectRatio', 'none');
  for (const p of list) {
    const e = document.createElementNS(NS, 'path');
    e.setAttribute('d', p.d);
    e.setAttribute('fill', p.fill || 'none');
    if (p.stroke) for (const [k, v] of [['stroke', p.stroke], ['stroke-width', p.sw], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) e.setAttribute(k, v);
    if (p.multiply) s.style.mixBlendMode = 'multiply';
    s.append(e);
  }
  return s;
};
const icon = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
const I = {
  select: '<path d="M4 3l12 6-5 2-2 5z"/>', text: '<path d="M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5"/>', edit: '<path d="M3 5h8M3 9h5M3 13h3M16 5.5l-7 7-1 3.5 3.5-1 7-7z"/>',
  check: '<path d="M3 11l4.5 4.5L17 5"/>', cross: '<path d="M4.5 4.5l11 11M15.5 4.5l-11 11"/>', dot: '<circle cx="10" cy="10" r="4" fill="currentColor"/>',
  image: '<path d="M2.5 4h15v12h-15zM2.5 13l4-4 4 4 2.5-2.5 4.5 4.5"/><circle cx="13" cy="7.5" r="1.2"/>', highlight: '<path d="M12 3l5 5-7 7H6l-1-1v-4zM3 18h14"/>', strike: '<path d="M3 10h14M14 6c0-4-8-3.5-8 0M6 14c0 4 8 3.5 8 0"/>',
  whiteout: '<path d="M8 16l-5-5 8-8 6 6-7 7zM7 7l6 6M8 17h9"/>', pen: '<path d="M3 15c2-8 5-11 6-10s-3 8-1 8 3-4 5-4 0 5 4 4"/>', line: '<path d="M4 16L16 4"/>', arrow: '<path d="M4 16L16 4M9 4h7v7"/>',
  rect: '<path d="M3 5h14v10H3z"/>', ellipse: '<ellipse cx="10" cy="10" rx="7.5" ry="5.5"/>', link: '<path d="M8.5 11.5a3.5 3.5 0 005 0l2.5-2.5a3.5 3.5 0 00-5-5L10 5M11.5 8.5a3.5 3.5 0 00-5 0L4 11a3.5 3.5 0 005 5l1-1"/>',
  undo: '<path d="M4 8h8a4 4 0 010 8H8M7 4.5L3.5 8 7 11.5"/>', redo: '<path d="M16 8H8a4 4 0 000 8h4M13 4.5L16.5 8 13 11.5"/>',
  plus: '<path d="M10 4v12M4 10h12"/>', minus: '<path d="M4 10h12"/>', pages: '<path d="M3 3.5h5v13H3zM11 3.5h6M11 8h6M11 12.5h6"/>', up: '<path d="M5 12l5-5 5 5"/>', down: '<path d="M5 8l5 5 5-5"/>',
  rotate: '<path d="M15.5 10a5.5 5.500 0 11-2-4.200M14 2.500v3.700h-3.700"/>', trash: '<path d="M4 6h12M8 6V4h4v2M5.5 6l.7 11h7.600l.7-11"/>',
};

const TOOLS = [
  [['select', 'Select', 'Click something you added to move or change it.'], ['text', 'Text', 'Click where you want to type.'], ['edit', 'Reword', 'Click any outlined line of printed text to reword it.']],
  [['check', 'Check', 'Click each box to check. Press Esc when done.'], ['cross', 'X', 'Click each spot to mark with an X. Press Esc when done.'], ['dot', 'Dot', 'Click each circle to fill. Press Esc when done.']],
  [['image', 'Picture', 'Click where the picture goes.']],
  [['highlight', 'Highlight', 'Drag across text to highlight it.'], ['strike', 'Strike', 'Drag across text to cross it out.'], ['whiteout', 'Whiteout', 'Drag over anything you want to cover. The text underneath stays in the file unless you remove it when you apply.']],
  [['pen', 'Pen', 'Draw freehand.'], ['line', 'Line', 'Drag to draw a line. Hold Shift to keep it straight.'], ['arrow', 'Arrow', 'Drag towards what you are pointing at.'], ['rect', 'Box', 'Drag to draw a box.'], ['ellipse', 'Ellipse', 'Drag to draw an ellipse.'], ['link', 'Link', 'Drag over the area that should open a web page.']],
];
const HINT = Object.fromEntries(TOOLS.flat().map((t) => [t[0], t[2]]));
const MARKS = ['check', 'cross', 'dot'], STAMPS = ['image', ...MARKS], DRAG = ['highlight', 'strike', 'whiteout', 'pen', 'line', 'arrow', 'rect', 'ellipse', 'link'];
const NAMES = { text: 'Text', img: 'Picture', check: 'Check mark', cross: 'X mark', dot: 'Dot', rect: 'Box', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', pen: 'Pen stroke', highlight: 'Highlight', whiteout: 'Whiteout', link: 'Link' };
const SHAPES = ['rect', 'ellipse', 'highlight', 'whiteout', 'link'];
const INKS = ['#111827', '#1B3FB5', '#C62828', '#1E7A46'];
const INKNAME = { '#111827': 'black', '#1B3FB5': 'blue', '#C62828': 'red', '#1E7A46': 'green', '#FFE34D': 'yellow', '#9BE7A0': 'green', '#9AD5FF': 'blue', '#FFB3CE': 'pink', '#FFFFFF': 'white', '#F3F0E6': 'cream', '#000000': 'black' };
const isImg = (f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name);
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * @param {HTMLElement} root  an empty element with a fixed height
 * @param {{ bytes: Uint8Array, name?: string, openPdf: (bytes: Uint8Array) => Promise<any>, onDirty?: (dirty: boolean) => void }} opts
 */
export function mountEditor(root, opts) {
  const $ = (s, r = root) => r.querySelector(s), $$ = (s, r = root) => [...r.querySelectorAll(s)];
  const openPdf = (bytes) => opts.openPdf(bytes.slice());

  /* ---------- frame ---------- */
  root.classList.add('pe'); root.dataset.tool = 'select';
  const act = (id, label, ic) => el('button', { type: 'button', class: 'icon', 'data-act': id, 'aria-label': label, title: label }, icon(I[ic]));
  root.replaceChildren(
    el('div', { class: 'pe-bar' },
      el('div', { class: 'pe-tools', role: 'toolbar', 'aria-label': 'Editing tools' }),
      el('div', { class: 'pe-side' }, act('undo', 'Undo', 'undo'), act('redo', 'Redo', 'redo'), act('zoomOut', 'Zoom out', 'minus'),
        el('button', { type: 'button', 'data-act': 'zoomFit', title: 'Fit page to width', 'aria-label': 'Fit page to width' }, '100%'), act('zoomIn', 'Zoom in', 'plus'), act('pagesBtn', 'Show or hide the page list', 'pages'))),
    el('div', { class: 'pe-strip', role: 'group', 'aria-label': 'Options' }),
    el('div', { class: 'pe-work' }, el('aside', { class: 'pe-thumbs', 'aria-label': 'Pages' }), el('div', { class: 'pe-pages', tabindex: '0', 'aria-label': 'Document' })),
    el('div', { class: 'pe-toast', role: 'status', 'aria-live': 'polite' }),
    el('dialog', { class: 'pe-ask' }, el('form', { method: 'dialog' }, el('h2', {}), el('div', { class: 'body' }), el('div', { class: 'acts' }))),
    el('input', { type: 'file', class: 'pe-file', hidden: true, multiple: true, accept: 'application/pdf,image/*,.pdf' }),
    el('input', { type: 'file', class: 'pe-img', hidden: true, accept: 'image/*' }),
  );
  const pagesEl = $('.pe-pages'), stripEl = $('.pe-strip'), thumbsEl = $('.pe-thumbs'), toastEl = $('.pe-toast');
  const cleanup = [];
  const on = (target, type, fn, o) => { target.addEventListener(type, fn, o); cleanup.push(() => target.removeEventListener(type, fn, o)); };

  /* ---------- state ---------- */
  const S = { name: opts.name || 'document', hash: '', sources: [], pages: [], objs: [], signers: [], form: {}, log: [], assets: {} };
  const D = { // last-used style per tool
    text: { font: 'sans', size: 12, color: '#111827', bold: false, italic: false, align: 'left' },
    mark: { color: '#111827', size: 14 }, shape: { color: '#C62828', sw: 2, fill: null }, pen: { color: '#1B3FB5', sw: 2 },
    highlight: { color: '#FFE34D' }, whiteout: { color: '#FFFFFF' }, strike: { color: '#C62828', sw: 1.5 },
  };
  let tool = 'select', sel = [], zoom = 1, stamp = null, editing = null, clip = [], curPage = null, firstSrc = null, alive = true;
  let undoS = [], redoS = [], last = '', clean = '';
  const snap = () => JSON.stringify({ pages: S.pages, objs: S.objs });
  const dirty = () => last !== clean;
  function commit() {
    const n = snap();
    if (n === last) return;
    undoS.push(last); if (undoS.length > 150) undoS.shift();
    redoS = []; last = n; hist();
  }
  const hist = () => { $('[data-act=undo]').disabled = !undoS.length; $('[data-act=redo]').disabled = !redoS.length; opts.onDirty?.(dirty()); };
  function travel(from, to) {
    if (editing) endEdit();
    if (!from.length) return;
    to.push(last); last = from.pop(); Object.assign(S, JSON.parse(last));
    sel = sel.filter((id) => byId(id));
    layoutPages(); strip(); hist();
  }
  const byId = (id) => S.objs.find((o) => o.id === id);
  const picked = () => sel.map(byId).filter(Boolean);
  const pageOf = (id) => S.pages.find((p) => p.id === id);
  const srcOf = (p) => S.sources.find((s) => s.id === p.src);

  /* ---------- small helpers ---------- */
  let tt;
  const toast = (m, ms = 4200) => { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('on'), ms); };
  function ask(title, body, acts) {
    return new Promise((res) => {
      const d = $('.pe-ask'), finish = (v) => { d.close(); res(v); };
      $('h2', d).textContent = title;
      $('.body', d).replaceChildren(...[].concat(body).map((b) => (typeof b === 'string' ? el('p', {}, b) : b)));
      $('.acts', d).replaceChildren(...acts.map(([label, v, prim]) => el('button', { type: 'button', class: prim ? 'primary' : null, onclick: () => finish(v) }, label)));
      $('form', d).onsubmit = (e) => { e.preventDefault(); $('.primary', d)?.click(); };
      d.oncancel = () => res(null);
      d.showModal();
    });
  }

  /* ---------- PDF loading ---------- */
  /** Read a PDF. Files pdf-lib cannot open keep their look but lose their structure. */
  async function readSource(bytes, id = uid()) {
    let pdf = await openPdf(bytes), note = '';
    if (!(await canEdit(bytes))) {
      bytes = await picturesPdf(await shoot(pdf)); pdf.destroy?.(); pdf = await openPdf(bytes);
      note = 'This PDF is protected, so its pages were turned into pictures. You can still add everything on top.';
    }
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i), v = p.getViewport({ scale: 1, rotation: 0 });
      pages.push({ w: v.width, h: v.height, rotate: p.rotate });
    }
    return { s: { id, bytes, pdf, pages }, note };
  }
  const render = (pg, c, viewport) => pg.render({ canvasContext: c.getContext('2d'), canvas: c, viewport });
  async function shoot(pdf, dpi = 170) {
    const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i), base = p.getViewport({ scale: 1 });
      const v = p.getViewport({ scale: Math.min(dpi / 72, 4000 / Math.max(base.width, base.height)) });
      const c = el('canvas'); c.width = v.width; c.height = v.height;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await render(p, c, v).promise;
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      out.push({ jpg: new Uint8Array(await b.arrayBuffer()), w: base.width, h: base.height });
      c.width = 0;
    }
    return out;
  }
  async function toImage(blob, max = 2000) {
    const url = URL.createObjectURL(blob);
    try {
      const im = new Image(); im.src = url; await im.decode();
      const W = im.naturalWidth || 600, H = im.naturalHeight || 400, k = Math.min(1, max / Math.max(W, H)), c = el('canvas');
      c.width = Math.round(W * k); c.height = Math.round(H * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return { url: c.toDataURL(blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92), w: c.width, h: c.height, canvas: c };
    } catch { throw new Error('This picture could not be read. Save it as PNG or JPG and try again.'); } finally { URL.revokeObjectURL(url); }
  }
  async function photoPdf(file) {
    const im = await toImage(file, 2600), c = el('canvas'); c.width = im.w; c.height = im.h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im.canvas, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)), land = im.w > im.h, k = Math.min((land ? 792 : 612) / im.w, (land ? 612 : 792) / im.h);
    return picturesPdf([{ jpg: new Uint8Array(await blob.arrayBuffer()), w: im.w * k, h: im.h * k }]);
  }
  /** Add more files: a picture can go on the page or become a page, a PDF adds its pages at the end. */
  async function addFiles(files) {
    const good = [...files].filter((f) => isPdf(f) || isImg(f));
    if (!good.length) return toast('Choose a PDF or a picture. Word files can be saved as PDF first.');
    if (good.length === 1 && isImg(good[0])) {
      const how = await ask(`Use ${good[0].name}`, 'Where should this picture go?', [['Cancel', null], ['As a new page', 'add'], ['On this page', 'img', true]]);
      if (!how) return; if (how === 'img') return pickImage(good[0]);
    }
    toast('Adding…', 60000);
    try {
      for (const f of good) await addSource(isPdf(f) ? new Uint8Array(await f.arrayBuffer()) : await photoPdf(f));
      layoutPages(); commit(); toastEl.classList.remove('on');
    } catch (e) {
      console.warn(e);
      toast(e.message?.startsWith('This picture') ? e.message : 'This file could not be added. It may be password-protected, damaged or not a real PDF.', 7000);
    }
  }
  async function addSource(bytes) {
    const { s, note } = await readSource(bytes);
    S.sources.push(s);
    s.pages.forEach((_, i) => S.pages.push({ id: uid(), src: s.id, index: i, rot: 0 }));
    if (note) toast(note, 8000);
    return s;
  }

  /* ---------- pages on screen ---------- */
  const els = new Map();
  const rotOf = (p) => (((p.src ? srcOf(p).pages[p.index].rotate : 0) + p.rot) % 360 + 360) % 360;
  function size(p) { const b = p.src ? srcOf(p).pages[p.index] : p; return rotOf(p) % 180 ? { w: b.h, h: b.w } : { w: b.w, h: b.h }; }
  const jsPage = (p) => srcOf(p).pdf.getPage(p.index + 1);
  async function viewOf(p) {
    const rot = rotOf(p), { w: W, h: H } = size(p), { w, h } = p;
    if (p.src) return { W, H, rot, transform: (await jsPage(p)).getViewport({ scale: 1, rotation: rot }).transform };
    return { W, H, rot, transform: { 0: [1, 0, 0, -1, 0, h], 90: [0, 1, 1, 0, 0, 0], 180: [-1, 0, 0, 1, w, 0], 270: [0, -1, -1, 0, h, w] }[rot] };
  }
  const near = new IntersectionObserver((es) => {
    for (const { target: t, isIntersecting } of es) {
      t._near = isIntersecting;
      if (isIntersecting) paint(t);
      else if (t._key) { const c = $('canvas.pg', t); c.width = c.height = 0; t._key = ''; delete t.dataset.painted; }
    }
  }, { root: pagesEl, rootMargin: '900px 0px' });
  function layoutPages() {
    const keep = new Set(S.pages.map((p) => p.id));
    for (const [id, e] of els) if (!keep.has(id)) { near.unobserve(e); e.remove(); els.delete(id); }
    S.pages.forEach((p, i) => {
      let e = els.get(p.id);
      if (!e) { e = el('div', { class: 'page', 'data-id': p.id, role: 'group' }, el('canvas', { class: 'pg' }), el('div', { class: 'ov' }), el('div', { class: 'runs' })); els.set(p.id, e); }
      const s = size(p); e.style.width = s.w * zoom + 'px'; e.style.height = s.h * zoom + 'px'; e.dataset.w = String(s.w); e.setAttribute('aria-label', `Page ${i + 1}`);
      if (pagesEl.children[i] !== e) pagesEl.insertBefore(e, pagesEl.children[i] || null);
      near.observe(e); if (e._near) paint(e);
      objects(p.id); runsLayer(p.id);
    });
    if (!pageOf(curPage)) curPage = S.pages[0]?.id;
    $('[data-act=zoomFit]').textContent = Math.round(zoom * 100) + '%'; root.dataset.zoom = String(zoom); thumbs();
  }
  async function paint(e) {
    const p = pageOf(e.dataset.id); if (!p) return;
    const s = size(p), k = Math.min(zoom * Math.min(devicePixelRatio || 1, 2.5), 5000 / Math.max(s.w, s.h)), key = `${k.toFixed(3)}/${rotOf(p)}`;
    if (e._key === key) return;
    e._key = key; if (!p.src) { e.dataset.painted = key; return; }
    const pg = await jsPage(p), c = el('canvas', { class: 'pg' }), v = pg.getViewport({ scale: k, rotation: rotOf(p) });
    c.width = v.width; c.height = v.height;
    e._task?.cancel();
    const t = (e._task = render(pg, c, v));
    try { await t.promise; } catch { return; }
    if (e._key === key && alive) { $('canvas.pg', e).replaceWith(c); e.dataset.painted = key; }
  }
  const phone = () => innerWidth < 821;
  const fitZoom = () => Math.max(0.25, Math.min(1.5, (pagesEl.clientWidth - (phone() ? 20 : 96)) / Math.max(...S.pages.map((p) => size(p).w))));
  function fit() { zoom = fitZoom(); layoutPages(); }
  function setZoom(z) {
    const r = (pagesEl.scrollTop + pagesEl.clientHeight / 2) / pagesEl.scrollHeight;
    zoom = Math.max(0.25, Math.min(4, z)); layoutPages(); pagesEl.scrollTop = r * pagesEl.scrollHeight - pagesEl.clientHeight / 2;
  }

  /* ---------- objects ---------- */
  function inner(o) {
    if (o.type === 'text') return layout(o).map((l) => el('div', { class: 'ln', dir: 'auto' }, l || '​'));
    if (o.type === 'img') { const i = el('img', { alt: '', draggable: 'false' }); i.src = S.assets[o.asset]?.url || ''; return [i]; }
    if (o.type === 'link') return [];
    return [svg(o.w, o.h, paths(o))];
  }
  const place = (e, o) => Object.assign(e.style, { left: o.x * zoom + 'px', top: o.y * zoom + 'px', width: o.w * zoom + 'px', height: o.h * zoom + 'px' });
  const textCss = (o) => ({ font: cssFont(o, o.size * zoom), lineHeight: '1.2', color: o.color, textAlign: o.align || 'left' });
  function objEl(o) {
    const onNow = sel.includes(o.id);
    const e = el('div', { class: `obj t-${o.type}${onNow ? ' sel' : ''}`, 'data-o': o.id, tabindex: '0', role: 'button', 'aria-label': o.type === 'text' ? `Text: ${o.text}` : NAMES[o.type] });
    place(e, o);
    if (o.type === 'text') Object.assign(e.style, textCss(o));
    if (o.type === 'link') e.classList.add('lnk');
    e.append(...inner(o));
    if (onNow && sel.length === 1) {
      const out = !o.pts && Math.min(o.w, o.h) * zoom < 48 ? 11 : 0; // on small items the handles sit outside, so the item itself can still be clicked
      for (const [id, x, y, cursor] of handles(o)) e.append(el('span', { class: `h ${id}`, 'data-h': id, style: { left: `calc(${x * 100}% + ${(x - 0.5) * 2 * out}px)`, top: `calc(${y * 100}% + ${(y - 0.5) * 2 * out}px)`, cursor } }));
    }
    return e;
  }
  function handles(o) {
    const C = [['nw', 0, 0, 'nwse-resize'], ['ne', 1, 0, 'nesw-resize'], ['sw', 0, 1, 'nesw-resize'], ['se', 1, 1, 'nwse-resize']];
    if (o.type === 'text') return [['e', 1, 0.5, 'ew-resize'], C[3]];
    if (o.type === 'line' || o.type === 'arrow') return o.pts.map((p, i) => ['p' + i, p[0], p[1], 'crosshair']);
    if (SHAPES.includes(o.type)) return [...C, ['n', 0.5, 0, 'ns-resize'], ['s', 0.5, 1, 'ns-resize'], ['w', 0, 0.5, 'ew-resize'], ['e', 1, 0.5, 'ew-resize']];
    return C;
  }
  function objects(pid) {
    const e = els.get(pid); if (!e) return;
    const ov = $('.ov', e); if (editing && ov.contains(editing.box)) return;
    ov.replaceChildren(...S.objs.filter((o) => o.page === pid).map(objEl));
  }
  const redraw = (...objs) => new Set(objs.map((o) => o.page)).forEach(objects);
  function select(ids) { const old = picked(); sel = ids; redraw(...old, ...picked()); strip(); }
  function add(o, choose = true) { o = { ...o, id: uid() }; S.objs.push(o); if (choose) select([o.id]); else objects(o.page); return o; }
  function remove(objs) { const ids = new Set(objs.map((o) => o.id)); S.objs = S.objs.filter((o) => !ids.has(o.id)); sel = sel.filter((i) => !ids.has(i)); redraw(...objs); strip(); commit(); }

  /* ---------- text editing ---------- */
  function startEdit(o, cover) {
    if (editing) endEdit();
    sel = [o.id]; objects(o.page); strip();
    const box = $(`[data-o="${o.id}"]`), t = el('textarea', { dir: 'auto', rows: '1', spellcheck: 'false', 'aria-label': 'Text', class: 'pe-text' });
    t.value = o.text; box.classList.add('editing'); box.replaceChildren(t);
    const sizeUp = () => {
      o.text = t.value; fitText(o);
      box.style.width = o.w * zoom + (o.auto ? 14 : 0) + 'px'; box.style.height = o.h * zoom + 'px';
      Object.assign(t.style, textCss(o), { width: '100%', height: '100%', whiteSpace: o.auto ? 'pre' : 'pre-wrap' });
    };
    t.addEventListener('input', sizeUp);
    t.addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey) return; e.stopPropagation(); if (e.key === 'Escape') endEdit(); });
    t.addEventListener('blur', (e) => {
      if (e.relatedTarget?.closest?.('.pe-strip')) return;
      setTimeout(() => editing?.t === t && document.activeElement !== t && !document.activeElement?.closest('.pe-strip') && endEdit(), 0);
    });
    editing = { o, box, t, sizeUp, cover, was: o.text }; sizeUp(); t.focus(); t.select();
    setTimeout(() => editing?.t === t && t.focus(), 0);
  }
  function endEdit() {
    const { o, cover, was } = editing; editing = null;
    if (cover && o.text === was) { S.objs = S.objs.filter((x) => x !== o && x !== cover); sel = []; } // looked, changed nothing
    else if (!o.text.trim()) { S.objs = S.objs.filter((x) => x !== o); sel = []; }
    objects(o.page);
    if (tool === 'text' || tool === 'edit') setTool('select', true);
    strip(); commit();
  }

  /* ---------- printed text: reword, highlight, strike ---------- */
  const runCache = new Map();
  async function runsOf(p) {
    if (!p.src) return [];
    const ck = `${p.src}/${p.index}/${rotOf(p)}`; if (runCache.has(ck)) return runCache.get(ck);
    const pg = await jsPage(p), vt = pg.getViewport({ scale: 1, rotation: rotOf(p) }).transform, tc = await pg.getTextContent(), runs = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const t = mul(vt, it.transform); if (Math.abs(t[1]) > 0.05 || t[0] < 0) continue;
      const sz = Math.hypot(t[2], t[3]), r = runs[runs.length - 1], gap = r ? t[4] - (r.x + r.w) : 0;
      if (r && Math.abs(r.b - t[5]) < sz * 0.25 && Math.abs(r.size - sz) < 1 && r.fn === it.fontName && gap > -sz * 0.3 && gap < sz * 0.9) {
        r.str += (gap > sz * 0.15 && !/\s$/.test(r.str) && !/^\s/.test(it.str) ? ' ' : '') + it.str; r.w = t[4] + it.width - r.x;
      } else if (it.str.trim()) runs.push({ str: it.str, x: t[4], b: t[5], size: sz, w: it.width, fn: it.fontName, fam: tc.styles[it.fontName]?.fontFamily || '' });
    }
    runs.forEach((r, i) => { r.key = `${ck}/${i}`; r.str = r.str.trimEnd(); r.y = r.b - r.size * 0.95; r.h = r.size * 1.22; });
    runCache.set(ck, runs); return runs;
  }
  async function runsLayer(pid) {
    const e = els.get(pid); if (!e) return;
    const layer = $('.runs', e); if (tool !== 'edit') return layer.replaceChildren();
    const p = pageOf(pid), runs = await runsOf(p), used = new Set(S.objs.map((o) => o.covers).filter(Boolean));
    if (tool !== 'edit') return;
    layer.replaceChildren(...runs.filter((r) => !used.has(r.key)).map((r) => el('button', { type: 'button', 'aria-label': `Reword: ${r.str}`, style: { left: r.x * zoom - 2 + 'px', top: r.y * zoom + 'px', width: r.w * zoom + 4 + 'px', height: r.h * zoom + 'px' }, onclick: () => editRun(p, r) })));
  }
  async function editRun(p, r) {
    const c = $('canvas.pg', els.get(p.id)), k = c.width / size(p).w; let bg = [255, 255, 255], ink = [17, 24, 39];
    try {
      const d = c.getContext('2d').getImageData(Math.max(0, (r.x - 1) * k), Math.max(0, r.y * k), Math.max(1, (r.w + 2) * k), Math.max(1, r.h * k)).data, count = {};
      for (let i = 0; i < d.length; i += 4) { const q = `${d[i]},${d[i + 1]},${d[i + 2]}`; count[q] = (count[q] || 0) + 1; }
      bg = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number); let far = 0;
      for (let i = 0; i < d.length; i += 4) { const x = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]); if (x > far) { far = x; ink = [d[i], d[i + 1], d[i + 2]]; } }
    } catch {}
    const hex = (a) => '#' + a.map((v) => v.toString(16).padStart(2, '0')).join('');
    let name = r.fam; try { name += ' ' + (await jsPage(p)).commonObjs.get(r.fn).name; } catch {}
    const font = /mono|cour|consol/i.test(name) ? 'mono' : /times|roman|georgia|garamond|minion|cambria|serif/i.test(name.replace(/sans-?serif/gi, '')) ? 'serif' : 'sans';
    const cover = add({ type: 'whiteout', page: p.id, x: r.x - 1, y: r.b - r.size * 0.86, w: r.w + 2, h: r.size * 1.19, color: hex(bg), covers: r.key }, false);
    const o = add({ type: 'text', page: p.id, x: r.x, y: r.b - FONTS[font].base * r.size, w: r.w, h: r.h, text: r.str, font, size: +r.size.toFixed(2), bold: /bold|black|heavy|demi/i.test(name), italic: /ital|obliq/i.test(name), color: hex(ink), align: 'left', auto: true });
    startEdit(o, cover);
  }

  /* ---------- tools ---------- */
  const sticky = () => MARKS.includes(tool);
  function setTool(t, keepSel) {
    if (editing && t !== tool) { const was = tool; tool = t; endEdit(); tool = was; }
    const edit = tool === 'edit' || t === 'edit'; tool = t;
    root.dataset.tool = t; root.classList.toggle('draws', DRAG.includes(t)); $$('.ghost').forEach((g) => g.remove());
    $$('.pe-tools button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    if (!keepSel && t !== 'select') { const o = picked(); sel = []; redraw(...o); }
    if (t !== 'image') stamp = null;
    if (edit) S.pages.forEach((p) => runsLayer(p.id));
    strip();
  }
  function choose(t) {
    if (t === 'image') { const f = $('.pe-img'); f.value = ''; return f.click(); }
    setTool(t);
  }
  const asset = (a) => { for (const [k, v] of Object.entries(S.assets)) if (v.url === a.url) return k; const k = uid(); S.assets[k] = { url: a.url, w: a.w, h: a.h }; return k; };
  async function pickImage(file) { try { const im = await toImage(file); setTool('image'); stamp = { asset: asset(im), w: im.w, h: im.h }; strip(); } catch (e) { toast(e.message); } }
  function stampObj(page) { // the object the current tool would place
    const M = D.mark;
    if (MARKS.includes(tool)) return { type: tool, page, w: M.size, h: M.size, color: M.color };
    if (!stamp) return null;
    const pw = size(pageOf(page)).w, k = Math.min((pw * 0.4) / stamp.w, (pw * 0.4) / stamp.h);
    return { type: 'img', asset: stamp.asset, page, w: stamp.w * k, h: stamp.h * k };
  }
  function stampAt(page, x, y) {
    const o = stampObj(page); if (!o) return;
    const s = size(pageOf(page)), st = sticky();
    o.x = Math.max(0, Math.min(s.w - o.w, x - o.w / 2)); o.y = Math.max(0, Math.min(s.h - o.h, y - o.h / 2));
    add(o, !st); if (!st) setTool('select', true);
    commit();
  }
  const at2 = (pe, ev) => { const r = pe.getBoundingClientRect(); return [(ev.clientX - r.left) / zoom, (ev.clientY - r.top) / zoom]; };

  on(pagesEl, 'pointermove', (ev) => {
    const pe = ev.target.closest?.('.page'); $$('.ghost').forEach((g) => g.closest('.page') !== pe && g.remove());
    if (!pe || ev.pointerType !== 'mouse' || !STAMPS.includes(tool) || ev.buttons) return;
    const g = $('.ghost', pe), [x, y] = at2(pe, ev), o = stampObj(pe.dataset.id); if (!o) return;
    o.x = x - o.w / 2; o.y = y - o.h / 2;
    if (g) return place(g, o);
    const n = objEl({ ...o, id: 'ghost' }); n.classList.add('ghost'); n.removeAttribute('tabindex'); $('.ov', pe).append(n);
  });
  on(pagesEl, 'pointerleave', () => $$('.ghost').forEach((g) => g.remove()));
  on(pagesEl, 'pointerdown', (ev) => {
    const pe = ev.target.closest('.page'); if (pe) { curPage = pe.dataset.id; markThumb(); }
    if (ev.button || ev.target.closest('textarea,.runs button')) return;
    if (editing) return endEdit();
    if (!pe) { if (sel.length) select([]); return; }
    const pid = pe.dataset.id, [x, y] = at2(pe, ev), h = ev.target.closest('.h'), oe = ev.target.closest('.obj'), o = oe && byId(oe.dataset.o);
    if (h && sel.length === 1) return resize(ev, byId(sel[0]), h.dataset.h, pe);
    if (tool === 'select') { if (o) return move(ev, o, pe); if (sel.length) select([]); return; }
    if (tool === 'text') {
      ev.preventDefault(); if (o?.type === 'text') return startEdit(o);
      return startEdit(add({ type: 'text', page: pid, text: '', auto: true, w: 6, h: 14, ...D.text, x, y: y - D.text.size * 0.6 }));
    }
    if (STAMPS.includes(tool)) { ev.preventDefault(); return stampAt(pid, x, y); }
    if (DRAG.includes(tool)) { ev.preventDefault(); draw(ev, pe, pid, x, y); }
  });
  function track(ev, onMove, onUp) {
    const id = ev.pointerId, mv = (e) => e.pointerId === id && onMove(e);
    const up = (e) => { if (e.pointerId !== id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); onUp(e); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function move(ev, o, pe) {
    const was = sel.includes(o.id); ev.preventDefault();
    if (ev.shiftKey) return select(was ? sel.filter((i) => i !== o.id) : [...sel, o.id]);
    if (!was) select([o.id]);
    const list = picked(), start = list.map((q) => [q.x, q.y]), [x0, y0] = at2(pe, ev); let moved = false;
    document.activeElement?.blur?.();
    track(ev, (e) => {
      const [x, y] = at2(pe, e); let dx = x - x0, dy = y - y0;
      if (!moved && Math.hypot(dx, dy) * zoom < 3) return;
      moved = true; if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      list.forEach((q, i) => { q.x = start[i][0] + dx; q.y = start[i][1] + dy; const n = $(`[data-o="${q.id}"]`); n && place(n, q); });
    }, (e) => {
      if (!moved) {
        if (o.type === 'text' && was && list.length === 1) startEdit(o);
        else $(`[data-o="${o.id}"]`)?.focus({ preventScroll: true });
        return;
      }
      const over = document.elementsFromPoint(e.clientX, e.clientY).map((n) => n.closest?.('.page')).find(Boolean); // dropped on another page
      if (over && over !== pe && root.contains(over)) {
        const a = pe.getBoundingClientRect(), b = over.getBoundingClientRect();
        for (const q of list) { q.x += (a.left - b.left) / zoom; q.y += (a.top - b.top) / zoom; q.page = over.dataset.id; }
        objects(pe.dataset.id);
      }
      for (const q of list) { const s = size(pageOf(q.page)); q.x = Math.max(6 - q.w, Math.min(s.w - 6, q.x)); q.y = Math.max(6 - q.h, Math.min(s.h - 6, q.y)); }
      redraw(...list); commit();
    });
  }
  function setEnds(o, a, b) {
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.max(0.5, Math.abs(a[0] - b[0])), h = Math.max(0.5, Math.abs(a[1] - b[1]));
    Object.assign(o, { x, y, w, h, pts: [a, b].map((p) => [(p[0] - x) / w, (p[1] - y) / h]) });
  }
  const snap45 = (a, b) => { const t = (Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / (Math.PI / 4)) * Math.PI) / 4, r = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]; };
  function resize(ev, o, h, pe) {
    ev.preventDefault(); ev.stopPropagation();
    const s = { ...o }, [x0, y0] = at2(pe, ev), keep = o.type === 'img' || MARKS.includes(o.type), ends = o.pts?.map(([a, b]) => [o.x + a * o.w, o.y + b * o.h]);
    track(ev, (e) => {
      const [x, y] = at2(pe, e), dx = x - x0, dy = y - y0;
      if (h[0] === 'p') { const i = +h[1], other = ends[1 - i], q = e.shiftKey ? snap45(other, [x, y]) : [x, y]; setEnds(o, i ? other : q, i ? q : other); }
      else if (o.type === 'text') {
        if (h === 'e') { o.auto = false; o.w = Math.max(20, s.w + dx); }
        else { o.size = Math.max(4, Math.min(200, Math.round(s.size * Math.max(0.2, (s.h + dy) / s.h) * 2) / 2)); if (!o.auto) o.w = s.w * (o.size / s.size); }
        fitText(o);
      } else {
        const L = h.includes('w'), T = h.includes('n');
        let w = L ? s.w - dx : h.includes('e') ? s.w + dx : s.w, H = T ? s.h - dy : h.includes('s') ? s.h + dy : s.h;
        if (keep && !(e.shiftKey && o.type === 'img')) { const k = Math.max(w / s.w, H / s.h, 5 / Math.min(s.w, s.h)); w = s.w * k; H = s.h * k; }
        o.w = Math.max(5, w); o.h = Math.max(5, H); o.x = L ? s.x + s.w - o.w : s.x; o.y = T ? s.y + s.h - o.h : s.y;
      }
      objects(o.page);
    }, () => { if (MARKS.includes(o.type)) D.mark.size = Math.round(o.w); if (o.type === 'text') D.text.size = o.size; strip(); commit(); });
  }
  function draw(ev, pe, pid, x, y) {
    const t = tool, ov = $('.ov', pe), shp = D.shape, raw = [[x, y]]; let o = null, box, live, r = { x, y, w: 0, h: 0 };
    if (t === 'pen') o = { type: t, ...D.pen }; else if (t === 'line' || t === 'arrow') o = { type: t, color: shp.color, sw: shp.sw };
    else if (t === 'rect' || t === 'ellipse') o = { type: t, ...shp }; else if (t === 'whiteout') o = { type: t, ...D.whiteout };
    if (o) Object.assign(o, { id: 'live', page: pid, x, y, w: 1, h: 1 }); else { box = el('div', { class: 'marquee' }); ov.append(box); }
    const show = () => { if (box) return place(box, r); const n = objEl(o); n.style.pointerEvents = 'none'; live ? live.replaceWith(n) : ov.append(n); live = n; };
    track(ev, (e) => {
      let q = at2(pe, e);
      if (t === 'pen') {
        const co = e.getCoalescedEvents?.() || [];
        for (const c of co.length ? co : [e]) { const p = at2(pe, c), l = raw[raw.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.8) raw.push(p); }
        const X = raw.map((p) => p[0]), Y = raw.map((p) => p[1]), a = Math.min(...X), b = Math.min(...Y), w = Math.max(1, Math.max(...X) - a), h = Math.max(1, Math.max(...Y) - b);
        Object.assign(o, { x: a, y: b, w, h, pts: raw.map((p) => [+((p[0] - a) / w).toFixed(4), +((p[1] - b) / h).toFixed(4)]) });
      } else if (t === 'line' || t === 'arrow') { if (e.shiftKey) q = snap45([x, y], q); setEnds(o, [x, y], q); }
      else { r = { x: Math.min(x, q[0]), y: Math.min(y, q[1]), w: Math.abs(q[0] - x), h: Math.abs(q[1] - y) }; if (e.shiftKey && o) r.w = r.h = Math.max(r.w, r.h); if (o) Object.assign(o, r); }
      show();
    }, async () => {
      live?.remove(); box?.remove();
      if (o) {
        if (o.pts ? Math.max(o.w, o.h) < 3 : t === 'pen' || ['line', 'arrow'].includes(t) || Math.min(o.w, o.h) < 3) return;
        const stay = t === 'pen' || t === 'whiteout'; add(o, !stay); if (!stay) setTool('select', true); return commit();
      }
      if (Math.max(r.w, r.h) < 4) return;
      if (t === 'link') { if (r.h < 6) return; add({ type: 'link', page: pid, ...r, url: '' }); setTool('select', true); commit(); return $('[data-k=linkUrl]')?.focus(); }
      const hits = (await runsOf(pageOf(pid))).map((k) => {
        const top = Math.max(k.y, r.y), bot = Math.min(k.y + k.h, r.y + Math.max(r.h, 2)), a = Math.max(k.x, r.x), b = Math.min(k.x + k.w, r.x + r.w);
        return bot > top && bot - top > 0.4 * Math.min(k.h, Math.max(r.h, 2)) && b - a > 2 ? { k, a, b } : null;
      }).filter(Boolean);
      if (t === 'highlight') {
        const c = D.highlight.color;
        if (hits.length) hits.forEach(({ k, a, b }) => add({ type: 'highlight', page: pid, x: a, y: k.y, w: b - a, h: k.h, color: c }, false));
        else if (r.h > 2) add({ type: 'highlight', page: pid, ...r, color: c }, false);
      } else for (const [a, b, yy] of hits.length ? hits.map(({ k, a, b }) => [a, b, k.b - k.size * 0.27]) : [[r.x, r.x + r.w, r.y + r.h / 2]]) {
        const l = { type: 'line', page: pid, color: D.strike.color, sw: D.strike.sw }; setEnds(l, [a, yy], [b, yy]); add(l, false);
      }
      commit();
    });
  }

  /* ---------- options strip ---------- */
  function swatches(now, list, pick, label = 'Color') {
    const w = el('span', { class: 'swatches', role: 'group', 'aria-label': label }), up = (c) => $$('button', w).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c.toLowerCase() === String(c).toLowerCase())));
    w.append(...list.map((c) => el('button', { type: 'button', 'data-c': c, 'aria-label': `${label}: ${INKNAME[c] || c}`, title: INKNAME[c], style: { background: c }, onclick: () => { up(c); pick(c); } })),
      el('input', { type: 'color', value: /^#/.test(now) ? now : '#111827', 'aria-label': `Any ${label.toLowerCase()}`, title: 'Any color', oninput: (e) => { up(''); pick(e.target.value); } }));
    up(now); return w;
  }
  const toggle = (label, title, isOn, fn, style) => el('button', { type: 'button', title, 'aria-label': title, 'aria-pressed': String(!!isOn), style, onclick: (e) => { const b = e.currentTarget, v = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(v)); fn(v); } }, label);
  const pickList = (id, label, list, now, fn) => el('select', { 'data-k': id, 'aria-label': label, title: label, onchange: (e) => fn(e.target.value) }, ...list.map(([v, t]) => el('option', { value: v, selected: v === now }, t)));
  const number = (id, label, now, lo, hi, step, fn) => el('input', { type: 'number', 'data-k': id, 'aria-label': label, title: label, value: String(+(+now).toFixed(1)), min: String(lo), max: String(hi), step: String(step), onchange: (e) => { const v = Math.max(lo, Math.min(hi, +e.target.value || lo)); e.target.value = v; fn(v); } });
  function strip() {
    const P = picked(), one = P.length === 1 ? P[0] : null, t = one ? one.type : P.length ? 'many' : tool, K = [];
    const set = (k, v, bag) => {
      if (bag) bag[k] = v; if (!P.length) return;
      for (const o of P) { o[k] = v; if (o.type === 'text' && o !== editing?.o) fitText(o); }
      if (editing) { editing.sizeUp(); editing.t.focus(); }
      redraw(...P); if (!editing) commit();
    };
    if (t === 'text') {
      const s = one || D.text, B = D.text;
      K.push(pickList('font', 'Font', Object.entries(FONTS).map(([k, f]) => [k, f.label]), s.font, (v) => set('font', v, B)), number('size', 'Text size', s.size, 4, 200, 1, (v) => set('size', v, B)),
        toggle('B', 'Bold', s.bold, (v) => set('bold', v, B), { fontWeight: 700 }), toggle('I', 'Italic', s.italic, (v) => set('italic', v, B), { fontStyle: 'italic' }),
        pickList('align', 'Alignment', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], s.align, (v) => set('align', v, B)), swatches(s.color, INKS, (c) => set('color', c, B)));
    } else if (MARKS.includes(t)) {
      const s = one ? { color: one.color, size: one.w } : D.mark;
      K.push(number('msize', 'Size', s.size, 5, 200, 1, (v) => { D.mark.size = v; if (one) { one.x += (one.w - v) / 2; one.y += (one.h - v) / 2; one.w = one.h = v; redraw(one); commit(); } }), swatches(s.color, INKS, (c) => set('color', c, D.mark)));
    } else if (['rect', 'ellipse', 'line', 'arrow', 'pen', 'strike'].includes(t)) {
      const bag = t === 'pen' ? D.pen : t === 'strike' ? D.strike : D.shape, s = one || bag, area = t === 'rect' || t === 'ellipse';
      K.push(swatches(s.color, INKS, (c) => set('color', c, bag)), number('sw', 'Line thickness', s.sw, area ? 0 : 0.5, 40, 0.5, (v) => set('sw', v, bag)));
      if (area) K.push(pickList('fill', 'Fill', [['', 'No fill'], ['#FFFFFF', 'White'], ['#FFF3A3', 'Yellow'], ['#D9E4FF', 'Blue'], ['#111827', 'Black']], s.fill || '', (v) => set('fill', v || null, bag)));
    } else if (t === 'highlight') K.push(swatches((one || D.highlight).color, ['#FFE34D', '#9BE7A0', '#9AD5FF', '#FFB3CE'], (c) => set('color', c, D.highlight)));
    else if (t === 'whiteout') K.push(swatches((one || D.whiteout).color, ['#FFFFFF', '#F3F0E6', '#000000'], (c) => set('color', c, D.whiteout)));
    else if (one?.type === 'link') K.push(el('input', { type: 'url', 'data-k': 'linkUrl', 'aria-label': 'Web address', placeholder: 'https://example.com', value: one.url, style: { width: '300px' }, onchange: (e) => { let v = e.target.value.trim(); if (v && !/^(https?:|mailto:|tel:)/i.test(v)) v = 'https://' + v; e.target.value = v; one.url = v; commit(); } }));
    if (P.length) {
      if (P.length > 1) K.push(el('span', { class: 'hint' }, `${P.length} items selected`));
      K.push(el('button', { type: 'button', 'data-act': 'dup', onclick: () => duplicate(P) }, 'Duplicate'));
      if (S.pages.length > 1) K.push(el('button', { type: 'button', 'data-act': 'every', title: 'Put a copy at the same spot on every other page', onclick: () => everyPage(P) }, 'Every page'));
      K.push(el('button', { type: 'button', 'data-act': 'front', onclick: () => { S.objs = [...S.objs.filter((o) => !P.includes(o)), ...P]; redraw(...P); commit(); } }, 'Bring to front'), el('button', { type: 'button', 'data-act': 'del', onclick: () => remove(P) }, 'Delete'));
    } else {
      K.push(el('span', { class: 'hint' }, HINT[tool] || ''));
      if (sticky() || DRAG.includes(tool)) K.push(el('button', { type: 'button', class: 'fin', onclick: () => setTool('select') }, 'Done'));
    }
    stripEl.replaceChildren(...K);
  }
  const copyOf = (o, more) => { const c = { ...structuredClone(o), id: uid(), ...more }; delete c.covers; return c; };
  function duplicate(P) { const n = P.map((o) => copyOf(o, { x: o.x + 12, y: o.y + 12 })); S.objs.push(...n); select(n.map((o) => o.id)); commit(); }
  function everyPage(P) { for (const p of S.pages) for (const o of P) if (o.page !== p.id) S.objs.push(copyOf(o, { page: p.id })); S.pages.forEach((p) => objects(p.id)); commit(); toast(`Added to all ${S.pages.length} pages.`); }

  /* ---------- page list ---------- */
  const markThumb = () => $$('.th').forEach((t) => t.classList.toggle('cur', t.dataset.id === curPage));
  const shots = new Map();
  async function thumbPic(p, c) {
    const key = `${p.src}/${p.index}/${rotOf(p)}`, s = size(p); c.width = 240; c.height = Math.round((240 * s.h) / s.w);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); if (!p.src) return;
    let im = shots.get(key);
    if (!im) { const pg = await jsPage(p); im = el('canvas'); im.width = c.width; im.height = c.height; await render(pg, im, pg.getViewport({ scale: 240 / s.w, rotation: rotOf(p) })).promise; shots.set(key, im); }
    g.drawImage(im, 0, 0);
  }
  const seen = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { seen.unobserve(e.target); const p = pageOf(e.target.dataset.p); p && thumbPic(p, e.target).catch(() => {}); } }), { root: thumbsEl, rootMargin: '300px' });
  let dragId = null;
  function thumbs() {
    const top = thumbsEl.scrollTop;
    thumbsEl.replaceChildren(...S.pages.map((p, i) => {
      const c = el('canvas', { 'data-p': p.id }), s = size(p); c.width = 24; c.height = Math.round((24 * s.h) / s.w); seen.observe(c);
      const b = (ic, label, fn, off) => el('button', { type: 'button', class: 'icon', 'aria-label': `${label} page ${i + 1}`, title: label, disabled: off, onclick: fn }, icon(I[ic]));
      const drop = (e) => {
        if (!dragId || dragId === p.id) return; e.preventDefault(); e.stopPropagation();
        const [m] = S.pages.splice(S.pages.findIndex((q) => q.id === dragId), 1); S.pages.splice(S.pages.indexOf(p), 0, m); dragId = null; layoutPages(); commit();
      };
      return el('div', { class: 'th', 'data-id': p.id, draggable: 'true', ondrop: drop, ondragstart: (e) => { dragId = p.id; e.dataTransfer.effectAllowed = 'move'; }, ondragend: () => { dragId = null; }, ondragover: (e) => { if (dragId) { e.preventDefault(); e.currentTarget.classList.add('over'); } }, ondragleave: (e) => e.currentTarget.classList.remove('over') },
        el('button', { type: 'button', class: 'pic', 'aria-label': `Go to page ${i + 1}`, onclick: () => { curPage = p.id; markThumb(); els.get(p.id).scrollIntoView({ block: 'start' }); if (phone()) root.classList.add('nothumbs-m'); } }, c),
        el('div', { class: 'ops' }, b('up', 'Move up', () => shift(i, -1), i === 0), b('down', 'Move down', () => shift(i, 1), i === S.pages.length - 1), el('span', { class: 'num' }, String(i + 1)), b('rotate', 'Rotate', () => rotate(p)), b('trash', 'Delete', () => dropPage(p), S.pages.length === 1)));
    }), el('div', { class: 'add' }, el('button', { type: 'button', 'data-act': 'addBlank', onclick: addBlank }, 'Add blank page'), el('button', { type: 'button', 'data-act': 'addFile', onclick: () => { const f = $('.pe-file'); f.value = ''; f.click(); } }, 'Add another file')));
    thumbsEl.scrollTop = top; markThumb();
  }
  function addBlank() { const i = S.pages.findIndex((p) => p.id === curPage), s = size(S.pages[Math.max(0, i)]), n = { id: uid(), w: s.w, h: s.h, rot: 0 }; S.pages.splice(i + 1, 0, n); layoutPages(); commit(); els.get(n.id).scrollIntoView(); }
  const shift = (i, d) => { const [p] = S.pages.splice(i, 1); S.pages.splice(i + d, 0, p); layoutPages(); commit(); };
  function dropPage(p) { S.pages = S.pages.filter((q) => q !== p); S.objs = S.objs.filter((o) => o.page !== p.id); sel = []; layoutPages(); strip(); commit(); toast('Page deleted. Undo brings it back.'); }
  function rotate(p) {
    const { h: H } = size(p); p.rot = (p.rot + 90) % 360;
    for (const o of S.objs) if (o.page === p.id) {
      if (o.pts) o.pts = o.pts.map(([u, v]) => [1 - v, u]);
      const cx = H - (o.y + o.h / 2), cy = o.x + o.w / 2; if (o.pts || SHAPES.includes(o.type)) [o.w, o.h] = [o.h, o.w];
      o.x = cx - o.w / 2; o.y = cy - o.h / 2;
    }
    layoutPages(); commit();
  }

  /* ---------- wiring ---------- */
  TOOLS.forEach((g, i) => { if (i) $('.pe-tools').append(el('hr')); g.forEach(([id, label]) => $('.pe-tools').append(el('button', { type: 'button', 'data-tool': id, 'aria-pressed': 'false', onclick: () => choose(id) }, icon(I[id]), label))); });
  root.classList.add('nothumbs-m');
  $('[data-act=undo]').onclick = () => travel(undoS, redoS); $('[data-act=redo]').onclick = () => travel(redoS, undoS);
  $('[data-act=zoomIn]').onclick = () => setZoom(zoom * 1.2); $('[data-act=zoomOut]').onclick = () => setZoom(zoom / 1.2); $('[data-act=zoomFit]').onclick = fit;
  $('[data-act=pagesBtn]').onclick = () => { root.classList.toggle(phone() ? 'nothumbs-m' : 'nothumbs'); if (!phone()) fit(); };
  $('.pe-file').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
  $('.pe-img').onchange = (e) => { const f = e.target.files[0]; if (f) pickImage(f); };
  const mine = (e) => root.isConnected && (root.contains(e.target) || e.target === document.body || e.target === document.documentElement);
  on(window, 'paste', (e) => {
    if (!mine(e) || !S.pages.length || e.target.closest?.('input,textarea')) return;
    const f = [...(e.clipboardData?.files || [])].find(isImg); if (f) { e.preventDefault(); return pickImage(f); }
    if (!clip.length) return; const same = clip.every((c) => c.page === clip[0].page);
    const n = clip.map((o) => copyOf(o, { page: same || !pageOf(o.page) ? curPage : o.page, x: o.x + 12, y: o.y + 12 })); clip = structuredClone(n); S.objs.push(...n); select(n.map((o) => o.id)); commit();
  });
  on(window, 'copy', (e) => { if (!mine(e) || !sel.length || e.target.closest?.('input,textarea') || String(getSelection())) return; clip = picked().map((o) => copyOf(o)); e.clipboardData.setData('text/plain', clip.map((o) => o.text || '').join('\n')); e.preventDefault(); });
  on(window, 'keydown', (e) => {
    if (!mine(e) || !S.pages.length || document.querySelector('dialog[open]')) return;
    const typing = e.target.closest?.('input,textarea,select'), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (typing) return;
    if (mod && k === 'z') { e.preventDefault(); return $(e.shiftKey ? '[data-act=redo]' : '[data-act=undo]').click(); }
    if (mod && k === 'y') { e.preventDefault(); return $('[data-act=redo]').click(); }
    if (mod && k === 'd' && sel.length) { e.preventDefault(); return duplicate(picked()); }
    if (mod && k === 'a') { e.preventDefault(); return select(S.objs.filter((o) => o.page === curPage).map((o) => o.id)); }
    if (k === 'escape') return tool !== 'select' ? setTool('select') : select([]);
    if ((k === 'delete' || k === 'backspace') && sel.length) { e.preventDefault(); return remove(picked()); }
    if (k.startsWith('arrow') && sel.length) {
      e.preventDefault(); const d = e.shiftKey ? 10 : 1; for (const o of picked()) { o.x += k === 'arrowright' ? d : k === 'arrowleft' ? -d : 0; o.y += k === 'arrowdown' ? d : k === 'arrowup' ? -d : 0; }
      redraw(...picked()); $(`[data-o="${sel[0]}"]`)?.focus({ preventScroll: true }); return commit();
    }
    const ob = e.target.closest?.('.obj');
    if (ob && (k === 'enter' || k === ' ')) {
      e.preventDefault(); const o = byId(ob.dataset.o); if (!o) return;
      if (!sel.includes(o.id)) { select([o.id]); $(`[data-o="${o.id}"]`)?.focus(); } else if (o.type === 'text') startEdit(o);
      return;
    }
    if (k === 'enter' && !e.target.closest?.('.th,.pe-strip,.pe-bar') && (STAMPS.includes(tool) || tool === 'text')) { // place without a mouse: middle of what is in view
      e.preventDefault(); const r = els.get(curPage).getBoundingClientRect(), v = pagesEl.getBoundingClientRect(), y = ((Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2 - r.top) / zoom, x = size(pageOf(curPage)).w / 2;
      if (tool === 'text') startEdit(add({ type: 'text', page: curPage, text: '', auto: true, w: 6, h: 14, ...D.text, x, y })); else stampAt(curPage, x, y);
    }
  });
  let rw = innerWidth;
  on(window, 'resize', () => { if (!S.pages.length || innerWidth === rw) return; const flip = rw < 821 !== phone(); rw = innerWidth; if (flip || zoom > fitZoom()) fit(); });

  /* ---------- start ---------- */
  const ready = (async () => {
    firstSrc = (await addSource(opts.bytes)).id;
    if (!alive) return;
    curPage = S.pages[0].id; last = clean = snap(); setTool('select'); fit(); hist();
  })();

  /**
   * Write the edited PDF.
   * `pageMap[i]` says where output page i came from: `from` is the page's 0-based index in the PDF the
   * editor was opened with (null for blank or merged pages), `rot` is how far it was turned, clockwise.
   */
  async function apply({ raster = false } = {}) {
    await ready; if (editing) endEdit();
    const V = await Promise.all(S.pages.map(viewOf));
    let { bytes, warnings } = await buildPdf(S, { mode: 'final', flatten: false }, V, async () => []);
    if (raster) { const pdf = await openPdf(bytes); bytes = await picturesPdf(await shoot(pdf, 200)); pdf.destroy?.(); }
    const norm = await normalizePages(bytes);
    if (norm.flattened.length) warnings = [...warnings, `Page ${norm.flattened.map((n) => n + 1).join(', ')} was turned or cropped, so form fields and comments on it were dropped.`];
    return { bytes: norm.bytes, warnings, pageMap: S.pages.map((p) => ({ from: p.src === firstSrc ? p.index : null, rot: p.rot })) };
  }

  return {
    ready,
    apply,
    isDirty: dirty,
    /** True when something that hides printed text is on a page, so the caller can offer to remove it for good. */
    hasCovers: () => S.objs.some((o) => o.type === 'whiteout'),
    markClean() { clean = last; hist(); },
    destroy() {
      alive = false; cleanup.forEach((f) => f()); near.disconnect(); seen.disconnect(); clearTimeout(tt);
      for (const s of S.sources) { try { s.pdf.destroy?.(); } catch {} }
      root.replaceChildren(); root.classList.remove('pe', 'draws', 'nothumbs', 'nothumbs-m'); delete root.dataset.tool; delete root.dataset.zoom;
    },
  };
}
