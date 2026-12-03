export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  if (t.length < 4 || t.length > 140) return false;
  if (/^\d+\.\s+[A-Za-z]/.test(t)) return true;
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) return true;
  return false;
}

/**
 * Converts model plain-text output into semantic HTML for DraftEditor / PDF.
 */
export function plainTextDraftToArticleHtml(plain: string): string {
  const text = plain.trim();
  const witnessIdx = text.search(/\n\s*IN WITNESS WHEREOF/i);

  let body = text;
  let witnessBlock = "";
  if (witnessIdx >= 0) {
    body = text.slice(0, witnessIdx).trimEnd();
    witnessBlock = text.slice(witnessIdx).trim();
  }

  let html = "<article>";

  const paras = body.split(/\n\s*\n+/);
  for (const para of paras) {
    const p = para.trim();
    if (!p) continue;
    const lines = p.split(/\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1 && lines[0] && looksLikeHeading(lines[0])) {
      html += `<h2>${escapeHtml(lines[0])}</h2>`;
    } else {
      const inner = lines.map(escapeHtml).join("<br/>");
      html += `<p>${inner}</p>`;
    }
  }

  if (witnessBlock) {
    const wbParas = witnessBlock.split(/\n\s*\n+/);
    for (const wp of wbParas) {
      const block = wp.trim();
      if (!block) continue;
      const multi = block.includes("\n");
      const sigCue =
        /signature|printed name|title:|____|___|^_{3,}/i.test(block) || multi;
      if (sigCue) {
        for (const ln of block.split("\n")) {
          const L = ln.trim();
          if (L) {
            html += `<p data-block="signature">${escapeHtml(L)}</p>`;
          }
        }
      } else {
        html += `<p>${escapeHtml(block)}</p>`;
      }
    }
  }

  html += "</article>";
  return html;
}

/** Convert clause plain text (paragraphs separated by blank lines) into HTML paragraphs. */
export function clausePlainTextToHtml(plain: string): string {
  const trimmed = plain.trim();
  if (!trimmed) return "";
  const blocks = trimmed.split(/\n\s*\n+/);
  let html = "";
  for (const block of blocks) {
    const inner = block
      .split(/\n/)
      .map((line) => escapeHtml(line.trim()))
      .filter(Boolean)
      .join("<br>");
    if (inner) html += `<p>${inner}</p>`;
  }
  return html;
}
