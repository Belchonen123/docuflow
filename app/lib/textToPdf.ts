import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 72;
const BODY_SIZE = 12;
const BODY_LEADING = 14;
const HEADING_SIZE = 14;
const PARA_GAP_AFTER = BODY_LEADING * 0.35;
const SECTION_GAP = BODY_LEADING * 1.25;

type PdfSegment =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "signature"; lines: string[] };

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseHtmlToSegments(html: string): PdfSegment[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(
    `<div class="pdf-parse-root">${html}</div>`,
    "text/html",
  );
  const wrap = doc.querySelector(".pdf-parse-root");
  const root =
    (wrap?.querySelector("article") as HTMLElement | null) ?? wrap ?? null;
  if (!root) return [];

  const out: PdfSegment[] = [];

  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "h2" || tag === "h3") {
      const t = normalizeWhitespace(el.textContent ?? "");
      if (t) out.push({ kind: "heading", text: t });
      return;
    }

    if (tag === "p") {
      const isSig = el.getAttribute("data-block") === "signature";
      const raw = (el.textContent ?? "").replace(/\u00a0/g, " ").trim();
      if (!raw) return;
      if (isSig) {
        const lines = raw
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        out.push({ kind: "signature", lines: lines.length ? lines : [raw] });
      } else {
        out.push({ kind: "paragraph", text: normalizeWhitespace(raw) });
      }
      return;
    }

    if (tag === "ul" || tag === "ol") {
      for (const li of Array.from(el.children)) {
        if (li.tagName.toLowerCase() !== "li") continue;
        const t = normalizeWhitespace(li.textContent ?? "");
        if (t) out.push({ kind: "bullet", text: t });
      }
      return;
    }

    if (tag === "li") {
      return;
    }

    if (tag === "br") {
      return;
    }

    for (const c of Array.from(el.childNodes)) {
      walk(c);
    }
  }

  for (const c of Array.from(root.childNodes)) {
    walk(c);
  }

  return out;
}

function wrapText(
  font: PDFFont,
  text: string,
  fontSize: number,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const trial = current ? `${current} ${w}` : w;
    const width = font.widthOfTextAtSize(trial, fontSize);
    if (width <= maxWidth) {
      current = trial;
    } else {
      if (current) lines.push(current);
      const ww = font.widthOfTextAtSize(w, fontSize);
      if (ww <= maxWidth) {
        current = w;
      } else {
        let chunk = "";
        for (const ch of w) {
          const next = chunk + ch;
          if (font.widthOfTextAtSize(next, fontSize) <= maxWidth) {
            chunk = next;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function htmlArticleToPdfBytes(html: string): Promise<Uint8Array> {
  let segments = parseHtmlToSegments(html);
  if (segments.length === 0) {
    segments = [
      {
        kind: "paragraph",
        text: "Document generated from AI draft.",
      },
    ];
  }

  const pdf = await PDFDocument.create();
  const fontBody = await pdf.embedFont(StandardFonts.TimesRoman);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const maxW = PAGE_W - 2 * MARGIN;

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN) {
      newPage();
    }
  };

  for (const seg of segments) {
    if (seg.kind === "heading") {
      const lines = wrapText(fontBold, seg.text.toUpperCase(), HEADING_SIZE, maxW);
      const blockH = lines.length * HEADING_SIZE + SECTION_GAP;
      ensureSpace(blockH);
      for (const line of lines) {
        ensureSpace(HEADING_SIZE + 2);
        page.drawText(line, {
          x: MARGIN,
          y: y - HEADING_SIZE,
          size: HEADING_SIZE,
          font: fontBold,
          color: rgb(0, 0, 0),
        });
        y -= HEADING_SIZE + 2;
      }
      y -= PARA_GAP_AFTER;
    } else if (seg.kind === "paragraph" || seg.kind === "bullet") {
      const prefix = seg.kind === "bullet" ? "• " : "";
      const bodyText =
        seg.kind === "bullet" ? `${prefix}${seg.text}` : seg.text;
      const lines = wrapText(fontBody, bodyText, BODY_SIZE, maxW);
      const blockH = lines.length * BODY_LEADING + PARA_GAP_AFTER;
      ensureSpace(blockH + BODY_LEADING);
      for (const line of lines) {
        ensureSpace(BODY_LEADING);
        page.drawText(line, {
          x: MARGIN,
          y: y - BODY_SIZE,
          size: BODY_SIZE,
          font: fontBody,
          color: rgb(0, 0, 0),
        });
        y -= BODY_LEADING;
      }
      y -= PARA_GAP_AFTER;
    } else if (seg.kind === "signature") {
      ensureSpace(80);
      y -= SECTION_GAP;
      const sigLines =
        seg.lines.length > 0
          ? seg.lines
          : [
              "Signature: ________________________",
              "Printed Name: _______________",
              "Date: ________________________",
            ];
      for (const raw of sigLines) {
        ensureSpace(BODY_LEADING * 1.5);
        page.drawText(raw, {
          x: MARGIN,
          y: y - BODY_SIZE,
          size: BODY_SIZE,
          font: fontBody,
          color: rgb(0, 0, 0),
        });
        y -= BODY_LEADING * 1.35;
      }
      y -= SECTION_GAP;
    }
  }

  return pdf.save();
}
