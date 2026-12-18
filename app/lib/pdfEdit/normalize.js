import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFDict, PDFNumber, degrees } from 'pdf-lib';

const same = (a, b) => Math.abs(a - b) < 0.01;

/**
 * Make every page upright with its visible area starting at (0, 0).
 *
 * DocuFlow stores a signature field as a percentage of the page as it is shown, and the signed PDF is
 * stamped from the page's raw width and height (convex/pdfGeneration.ts, fieldRectPdf). Those two only
 * agree on a page that is not turned and not cropped. A page that is turned or cropped is redrawn here as
 * a plain page that looks the same, so a field placed on it is stamped where it was placed.
 *
 * Web links on a redrawn page are kept. Form fields and comments on it are not.
 * @returns {Promise<{ bytes: Uint8Array, flattened: number[] }>} flattened = 0-based indexes of redrawn pages
 */
export async function normalizePages(bytes) {
  const src = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = src.getPages();
  const info = pages.map((p) => {
    const rot = ((p.getRotation().angle % 360) + 360) % 360, crop = p.getCropBox(), media = p.getMediaBox();
    const plain = rot === 0 && same(crop.x, 0) && same(crop.y, 0) && same(media.x, 0) && same(media.y, 0) && same(crop.width, media.width) && same(crop.height, media.height);
    return { rot, crop, plain };
  });
  const flattened = info.map((f, i) => (f.plain ? -1 : i)).filter((i) => i >= 0);
  if (!flattened.length) return { bytes, flattened };

  if (src.catalog.lookup(PDFName.of('AcroForm'))) { try { src.getForm().flatten(); } catch { /* fields stay as drawn */ } }
  const out = await PDFDocument.create();
  for (let i = 0; i < pages.length; i++) {
    const { rot, crop, plain } = info[i];
    if (plain) { const [c] = await out.copyPages(src, [i]); out.addPage(c); continue; }
    const w = crop.width, h = crop.height, side = rot % 180 !== 0;
    const page = out.addPage(side ? [h, w] : [w, h]);
    const emb = await out.embedPage(pages[i], { left: crop.x, bottom: crop.y, right: crop.x + w, top: crop.y + h });
    const at = { 0: [0, 0, 0], 90: [0, w, -90], 180: [w, h, 180], 270: [h, 0, 90] }[rot];
    page.drawPage(emb, { x: at[0], y: at[1], rotate: degrees(at[2]) });
    const move = (X, Y) => { const u = X - crop.x, v = Y - crop.y; return { 0: [u, v], 90: [v, w - u], 180: [w - u, h - v], 270: [h - v, u] }[rot]; };
    for (const link of webLinks(pages[i])) {
      const a = move(link.rect[0], link.rect[1]), b = move(link.rect[2], link.rect[3]);
      page.node.addAnnot(out.context.register(out.context.obj({
        Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], F: 4,
        Rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
        A: { Type: 'Action', S: 'URI', URI: PDFString.of(link.uri) },
      })));
    }
  }
  out.setProducer(src.getProducer() || 'DocuFlow');
  return { bytes: await out.save(), flattened };
}

function webLinks(page) {
  const out = [], annots = page.node.Annots();
  if (!(annots instanceof PDFArray)) return out;
  for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookup(i);
    if (!(a instanceof PDFDict) || a.lookup(PDFName.of('Subtype')) !== PDFName.of('Link')) continue;
    const act = a.lookup(PDFName.of('A')), rect = a.lookup(PDFName.of('Rect'));
    if (!(act instanceof PDFDict) || !(rect instanceof PDFArray) || rect.size() !== 4) continue;
    const uri = act.lookup(PDFName.of('URI'));
    if (!(uri instanceof PDFString) && !(uri instanceof PDFHexString)) continue;
    const nums = [0, 1, 2, 3].map((k) => rect.lookup(k));
    if (!nums.every((n) => n instanceof PDFNumber)) continue;
    out.push({ uri: uri.decodeText(), rect: nums.map((n) => n.asNumber()) });
  }
  return out;
}
