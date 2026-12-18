# Edit PDF: acceptance check

Written before the build. The feature is done when every line below passes.

The editor writes PDFs with pdf-lib and draws them on screen with pdf.js. Neither grades the result.
Every saved file is opened again with MuPDF (the `mupdf` npm package, test-only) and checked there.

## `npm test` (no browser)

A. Each kind of mark is in the saved PDF within 3 pt of where it was placed: text, check, X, dot,
   picture, highlight, strikethrough, whiteout, pen, line, arrow, box, ellipse, link.
B. Text that the standard PDF fonts cannot write (Hebrew) is still visible in the saved file.
C. Marks land in the right place on a page that is rotated and has an offset crop box.
D. Rotate, reorder, delete, blank page and merge produce the expected pages in the expected order.
E. Signature fields already placed follow their page: they move with a reordered page, turn with a
   rotated page, and are removed with a deleted page. Fields on untouched pages do not change.
F. The 35 tests that existed before this change still pass.

## `npm run test:editor` (real Chrome)

G. Each tool in A can be used with the mouse, and the mark is in the applied PDF within 3 pt.
H. "Reword text" replaces a printed line with new wording on the same baseline.
I. Undo, redo, duplicate, delete, move and resize work.
J. Rotate, move down, delete, add blank page and add another file work from the page list, and a mark
   drawn before a rotation is still on the same spot of the paper afterwards.
K. With "Remove covered text for good" ticked, no text can be extracted from under a whiteout.
L. The editor makes no network request to another host.
M. At phone width a mark can be placed by tap and the page does not scroll sideways.

## Existing documents and signing links

N. A PDF that has been through the editor still goes through DocuFlow's own signing code: fields are
   stamped on it by `convex/pdfGeneration.ts` helpers without error, at the positions the fields had.
O. Nothing in `app/sign`, `convex/pdfGeneration.ts`, `convex/email.ts` or the schema changes. A document
   can only be edited while it is a draft; once sent, the server refuses.
P. `npm run typecheck:convex`, `npm run lint` and `npm run build` pass.

## Not covered by any check here

- A full run against a live Convex backend (upload, edit, send, sign through an emailed link). No test
  backend exists for this repo and none was created.
- Whether email is delivered. No email was sent.

---

## Result (2026-12-17, branch `feat/pdf-edit-tools`)

| Check | Where it is tested | Result |
|-------|--------------------|--------|
| A, B, C, D, N | `tests/pdf/pdfEdit.test.mjs` (24 tests) | pass |
| E | `convex/lib/pageRemap.test.ts` (9 tests), `convex/replaceDraftPdf.test.ts` | pass |
| F | the 35 earlier tests, unchanged | pass |
| G to M | `tests/pdf/editor.acceptance.mjs` in Chrome (35 checks) | pass |
| O | `convex/replaceDraftPdf.test.ts` (5 tests, DocuFlow's real functions on an in-memory backend): a sent document refuses the edit and is left untouched; after an edit the signer's link returns the new file and the moved fields. `git diff main -- app/sign convex/pdfGeneration.ts convex/email.ts convex/schema.ts` is empty | pass |
| P | `npm run typecheck:convex`, `npm run lint` (0 errors), `npm run build` | pass |

`npm test` runs 73 tests: the 35 that existed and 38 new ones.

Added after the check was first written: turned or cropped pages are redrawn upright when changes are applied
(`app/lib/pdfEdit/normalize.js`). Without it, check N fails, because the existing signing code places fields from
the page's raw size and ignores rotation.

Still not covered, as stated above: the Edit PDF page talking to a live Convex backend (fetching the file,
uploading the new one, calling `replaceDraftPdf` from the browser), and email delivery.
