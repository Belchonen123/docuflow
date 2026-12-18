// Test page for the Edit PDF workspace: the same editor module the app mounts, with no backend.
import * as pdfjs from 'pdfjs-dist';
import { mountEditor } from '../../../app/lib/pdfEdit/editor.js';
import '../../../app/lib/pdfEdit/editor.css';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
const openPdf = (data) => pdfjs.getDocument({ data, cMapUrl: '/pdfjs/cmaps/', standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/' }).promise;
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };

let editor = null;
window.__load = async (data, name) => {
  editor?.destroy();
  editor = mountEditor(document.getElementById('root'), { bytes: unb64(data), name, openPdf, onDirty: (d) => { document.body.dataset.dirty = String(d); } });
  await editor.ready;
};
window.__apply = async (opts) => { const r = await editor.apply(opts); return { data: b64(r.bytes), pageMap: r.pageMap, warnings: r.warnings }; };
window.__state = () => ({ dirty: editor.isDirty(), covers: editor.hasCovers() });
document.body.dataset.ready = 'true';
