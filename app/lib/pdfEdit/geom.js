// Shared by the screen and the PDF writer so both draw the same thing.
export const FONTS = {
  sans: { label: 'Helvetica', css: 'Arial, Helvetica, "Liberation Sans", sans-serif', base: 0.9465 },
  serif: { label: 'Times', css: '"Times New Roman", Times, "Liberation Serif", serif', base: 0.9375 },
  mono: { label: 'Courier', css: '"Courier New", Courier, "Liberation Mono", monospace', base: 0.8665 },
};
export const LINE = 1.2;
export const cssFont = (o, px) =>
  `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${px}px ${FONTS[o.font || 'sans'].css}`;

let mctx;
export function measure(text, o) {
  mctx ||= document.createElement('canvas').getContext('2d');
  mctx.font = cssFont(o, 100);
  return (mctx.measureText(text).width * o.size) / 100;
}

/** Break text into the lines that are shown and saved. A fixed width wraps; auto width does not. */
export function layout(o) {
  const out = [];
  for (const para of String(o.text ?? '').split('\n')) {
    if (o.auto || !para) { out.push(para); continue; }
    let line = '';
    for (const tok of para.split(/(?<=\s)/)) {
      if (line && measure((line + tok).trimEnd(), o) > o.w + 0.5) { out.push(line.trimEnd()); line = ''; }
      line += tok;
      while (line.length > 1 && measure(line.trimEnd(), o) > o.w + 0.5) {
        let n = line.length - 1;
        while (n > 1 && measure(line.slice(0, n), o) > o.w) n--;
        out.push(line.slice(0, n)); line = line.slice(n);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
export function fitText(o) {
  const lines = layout(o);
  if (o.auto) o.w = Math.max(6, ...lines.map((l) => measure(l, o))) + 1;
  o.h = lines.length * o.size * LINE;
  return o;
}
export const isRtl = (s) => {
  const m = /[A-Za-zÀ-ɏͰ-ӿ]|[֐-ࣿיִ-﷿ﹰ-ﻼ]/.exec(s);
  return !!m && m[0] >= '֐' && m[0] !== '' && !/[A-Za-zÀ-ӿ]/.test(m[0]);
};

const n = (v) => +v.toFixed(2);
export function smoothPath(pts, w, h) {
  const p = pts.map(([x, y]) => [x * w, y * h]);
  if (p.length < 3) return `M${p.map((q) => q.map(n).join(' ')).join('L')}`;
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
    d += `Q${n(p[i][0])} ${n(p[i][1])} ${n(mx)} ${n(my)}`;
  }
  const e = p[p.length - 1];
  return d + `L${n(e[0])} ${n(e[1])}`;
}
export function ellipsePath(x, y, w, h) {
  const k = 0.5523, rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
  return `M${n(cx - rx)} ${n(cy)}C${n(cx - rx)} ${n(cy - ry * k)} ${n(cx - rx * k)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)}`
    + `C${n(cx + rx * k)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ry * k)} ${n(cx + rx)} ${n(cy)}`
    + `C${n(cx + rx)} ${n(cy + ry * k)} ${n(cx + rx * k)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)}`
    + `C${n(cx - rx * k)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ry * k)} ${n(cx - rx)} ${n(cy)}Z`;
}
const rectPath = (x, y, w, h) => `M${n(x)} ${n(y)}L${n(x + w)} ${n(y)}L${n(x + w)} ${n(y + h)}L${n(x)} ${n(y + h)}Z`;

/** Vector objects as a list of {d, stroke, fill, sw, multiply}, in the object's own box. */
export function paths(o) {
  const { w, h } = o, c = o.color || '#111827';
  const sw = Math.max(1, Math.min(w, h) * 0.13);
  switch (o.type) {
    case 'check': return [{ d: `M${n(w * .08)} ${n(h * .56)}L${n(w * .37)} ${n(h * .86)}L${n(w * .92)} ${n(h * .14)}`, stroke: c, sw }];
    case 'cross': return [{ d: `M${n(w * .12)} ${n(h * .12)}L${n(w * .88)} ${n(h * .88)}M${n(w * .88)} ${n(h * .12)}L${n(w * .12)} ${n(h * .88)}`, stroke: c, sw }];
    case 'dot': return [{ d: ellipsePath(w * .1, h * .1, w * .8, h * .8), fill: c }];
    case 'checkbox': {
      const b = Math.max(0.8, Math.min(w, h) * 0.07);
      const out = [{ d: rectPath(b / 2, b / 2, w - b, h - b), stroke: c, fill: o.clear ? null : '#ffffff', sw: b }];
      if (o.checked) out.push({ d: `M${n(w * .22)} ${n(h * .54)}L${n(w * .42)} ${n(h * .75)}L${n(w * .79)} ${n(h * .27)}`, stroke: c, sw: sw * .95 });
      return out;
    }
    case 'rect': return [{ d: rectPath(0, 0, w, h), stroke: o.sw ? c : null, fill: o.fill, sw: o.sw }];
    case 'ellipse': return [{ d: ellipsePath(0, 0, w, h), stroke: o.sw ? c : null, fill: o.fill, sw: o.sw }];
    case 'highlight': return [{ d: rectPath(0, 0, w, h), fill: c, multiply: true }];
    case 'whiteout': return [{ d: rectPath(0, 0, w, h), fill: c }];
    case 'pen': return [{ d: smoothPath(o.pts, w, h), stroke: c, sw: o.sw }];
    case 'line': return [{ d: smoothPath(o.pts, w, h), stroke: c, sw: o.sw }];
    case 'arrow': {
      const [a, b] = o.pts.map(([x, y]) => [x * w, y * h]);
      const t = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 6 + o.sw * 3;
      const wing = (s) => `${n(b[0] - L * Math.cos(t + s))} ${n(b[1] - L * Math.sin(t + s))}`;
      return [{ d: `${smoothPath(o.pts, w, h)}M${wing(.5)}L${n(b[0])} ${n(b[1])}L${wing(-.5)}`, stroke: c, sw: o.sw }];
    }
  }
  return [];
}

/** What a completed signer field looks like, as ordinary objects placed inside its box. */
export function fieldParts(f, assets) {
  const pad = 2;
  if (f.kind === 'sign' || f.kind === 'initials') {
    const a = assets[f.value]; if (!a) return [];
    const k = Math.min(f.w / a.w, f.h / a.h);
    return [{ type: 'img', asset: f.value, x: f.x, y: f.y + f.h - a.h * k, w: a.w * k, h: a.h * k }];
  }
  if (f.kind === 'checkbox') return [{ type: 'checkbox', x: f.x, y: f.y, w: f.w, h: f.h, checked: !!f.value, color: '#111827' }];
  if (!f.value) return [];
  const multi = f.h > 34;
  const t = { type: 'text', font: 'sans', color: '#111827', text: String(f.value), size: multi ? 11 : Math.min(12, f.h * .68), auto: !multi, w: f.w - pad * 2 };
  if (!multi) { const w = measure(t.text, t); if (w > f.w - pad * 2) t.size *= (f.w - pad * 2) / w; }
  fitText(t);
  return [{ ...t, x: f.x + pad, y: multi ? f.y + pad : f.y + (f.h - t.h) / 2 }];
}

/** Invert a PDF matrix [a b c d e f]. */
export function invert([a, b, c, d, e, f]) {
  const k = a * d - b * c;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
}
export const mul = (m, t) => [
  m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1],
  m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3],
  m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
