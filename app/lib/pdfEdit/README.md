# Edit PDF

The tools behind `/editor/[documentId]/edit`: text, reword printed text, check, X, dot, pictures,
highlight, strike, whiteout, pen, line, arrow, box, ellipse, links, and page rotate, reorder, delete,
blank page and merge.

| File | What it is |
|------|------------|
| `geom.js` | Shapes and text layout shared by the screen and the PDF writer. Copied unchanged from Dotted Line (`belchonen/dotted-line`, branch `build-v1`, commit `c8381a4`, `src/geom.js`). |
| `pdf-out.js` | Writes the PDF with pdf-lib. Copied unchanged from the same commit (`src/pdf-out.js`). |
| `editor.js` | The workspace itself, plain DOM. Adapted from Dotted Line's `src/main.js`: editing tools and page list kept, signing and saving removed because DocuFlow does those. |
| `normalize.js` | New. Redraws turned or cropped pages as plain upright pages, so signature fields are stamped where they were placed. |
| `editor.css` | Styles, all scoped under `.pe`. |

Keep `geom.js` and `pdf-out.js` identical to Dotted Line so fixes can be copied either way. Put DocuFlow-only
behaviour in `editor.js` or `normalize.js`.

How it fits DocuFlow: the editor never touches fields or signing. "Apply changes" writes a new PDF, uploads
it, and `documents.replaceDraftPdf` swaps it in while the document is still a draft. Placed fields follow their
pages (`convex/lib/pageRemap.ts`). After that, sending and signing work on the new file exactly as before.

Checks: `docs/PDF-EDIT-ACCEPTANCE.md`. Run `npm test` and `npm run test:editor`.
