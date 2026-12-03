# Digital Signature — Repo Orientation & Gap Audit

_Generated from a full read-through of `app/`, `convex/`, and root configs (excluding `node_modules`, `.next`)._

---

## Architecture map (routes & API)

| Route / entry | Purpose |
|---------------|---------|
| **`app/layout.tsx`** | Root HTML shell, global CSS, wraps children in `ConvexClientProvider`. |
| **`app/page.tsx`** | Home: creator-email gate (localStorage), tabbed document list (`listDashboardDocuments`). |
| **`app/upload/page.tsx`** | Upload PDF → hash + text extraction + Convex `createDocument` → redirect to editor. Optional AI prefill modal. |
| **`app/editor/[documentId]/page.tsx`** | Draft/sent editor: title, recipients, `PDFFieldEditor` + AI suggestions; send for signature / view status link; template save; verification URL link. |
| **`app/document/[documentId]/page.tsx`** | Post-send document hub: status, signed PDF download, audit trail, recipient progress (resend / reminders when allowed). |
| **`app/sign/[token]/page.tsx`** | Thin wrapper loading `SigningClient` for token-based signing. |
| **`app/sign/[token]/complete/page.tsx`** | Minimal completion acknowledgement after signing flow navigates here. |
| **`app/templates/page.tsx`** | List saved templates (`listTemplates`). |
| **`app/templates/new/page.tsx`** | Create document from template flow → editor. |
| **`app/verify/page.tsx`** | Public: upload signed PDF, SHA-256 match against `verifyDocument` (issued-file verification). |
| **`app/api/download/[documentId]/route.ts`** | Server route: streams signed PDF via Convex HTTP client + auth query (`authorizeSignedPdfDownload`). |

**Supporting UI (not routes):** `app/components/*` — PDF viewer/editor chrome (`PDFViewer`, `PDFFieldEditor`, `FieldOverlay`, `SignatureCanvas`, etc.), templates modals, AI panels, upload dropzone.

---

## Convex surface — public APIs only

_Convex also exposes **internal** `internalQuery` / `internalMutation` / `internalAction` helpers used by actions, crons, and HTTP; those are omitted here unless noted._

### `convex/documents.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| `generateUploadUrl` | mutation | Convex storage upload URL for PDF bytes. |
| `createDocument` | mutation | Insert document + optional AI text + recipients pipeline hook. |
| `getDocument` | query | Document + recipients + fields for editor/detail views. |
| `getDocumentPdfUrl` | query | Signed GET URL for original PDF in storage (viewer). |
| `getDocumentByToken` | query | Recipient + document + fields + `pdfUrl` for signing page. |
| `recordView` | mutation | Audit when signer opens doc (token path). |
| `submitSignature` | mutation | Persist field values + advance signing order / completion pipeline. |
| `updateDocumentTitle` | mutation | Rename document (draft). |
| `addRecipient` | mutation | Add signer row + audit. |
| `removeRecipient` | mutation | Remove signer + audit. |
| `reorderRecipients` | mutation | Re-order signing sequence. |
| `createFromTemplate` | mutation | New doc from template PDF + field defs. |
| `addField` | mutation | Place signature field on PDF (percent coords). |
| `updateField` | mutation | Patch field geom/value. |
| `removeField` | mutation | Delete field + audit. |
| `sendDocument` | mutation | Draft→sent, schedule first recipient email/SMS. |
| `listDashboardDocuments` | query | Creator-scoped dashboard rows with recipients. |
| `voidDocument` | mutation | Void non-completed doc + notify pending recipients. |
| `authorizeSignedPdfDownload` | query | Token gate for downloading completed PDF. |
| `listAuditLog` | query | Audit events for document + creator check. |
| `resendSigningInvitation` | mutation | Resend signing link to current signer. |
| `sendSigningReminder` | action | Creator-triggered reminder email/SMS + `markReminded`. |
| `listDocuments` | query | **Appears unused by the Next app** (optional email filter); returns recent documents. |

_Internal-only (scheduler/crons/completion): e.g. `sendRecipientEmail`, `sendReminderEmail`, `sendDailyReminders`, `checkDocumentCompletion`, `generateSignedPDF` chain, `notifyPendingRecipientsVoided`, etc._

### `convex/ai.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| — | — | **`analyzeDocument` is `internalAction` only** (no public callable from client API). Front-end AI flows invoke other paths (`aiPrefill`, document mutations). |

### `convex/aiPrefill.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| `prefillFromContext` | action | Claude-powered recipient/context prefill from pasted text (upload modal). |

### `convex/aiExplain.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| `explainClause` | action | Claude explanation for a PDF clause + field (signing UI). |

### `convex/templates.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| `listTemplates` | query | Templates for creator email. |
| `getTemplate` | query | Single template + metadata. |
| `createTemplateFromDocument` | mutation | Snapshot editor doc into reusable template. |
| `deleteTemplate` | mutation | Remove template. |

### `convex/email.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| — | — | **All functions are `internalAction`** (`sendSigningEmail`, `sendSigningReminderEmail`, `sendCompletionEmail`, `sendDocumentVoidedEmail`). Emails are triggered from `documents.ts` and related actions. |

### `convex/sms.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| — | — | **`internalAction` only** (`sendSMS`, `sendSigningSMS`). |

### `convex/pdfGeneration.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| — | — | **`generateSignedPDF` is `internalAction` only** — merges field values into PDF via pdf-lib + certificate page + storage. |

### `convex/verify.ts`

| Export | Kind | One-line purpose |
|--------|------|------------------|
| `verifyDocument` | query | Lookup by `signedDocumentHash`; returns signer metadata for `/verify`. |

### Other Convex modules

| File | Notes |
|------|--------|
| **`convex/schema.ts`** | Schema definition (tables/indexes). |
| **`convex/crons.ts`** | Daily `send-signing-reminders` → `internal.documents.sendDailyReminders`. |
| **`convex/http.ts`** | **`POST /telnyx-webhook`** — inbound SMS (Telnyx), not a JS query/mutation. |
| **`convex/smsWebhook.ts`** | Internal queries/actions for SMS AI replies / opt-out. |
| **`convex/emailTemplates.ts`** | Pure HTML builders (imported by `email.ts`). |

---

## Schema summary

### Tables

| Table | Role |
|-------|------|
| **`documents`** | Core PDF job: storage refs, status, hashes (`documentHash`, `signedDocumentHash`), `createdBy`, optional `expiresAt`, optional `aiAnalysis`, optional `pageCount`. |
| **`recipients`** | Per-signer: name, email, phone, order, `accessToken`, status lifecycle, optional `lastReminderAt`, view/sign metadata. |
| **`signatureFields`** | Placed fields: type enum (signature / initial / date / text / checkbox), page + normalized coords, `required`, optional `value`. |
| **`auditLog`** | Append-only events (`event` string + timestamp + optional recipient + IP/UA). |
| **`templates`** | Saved layouts: storage ref, hash, field definitions, roles, usage counters. |

### Indexes

- **`documents`:** `by_status` (`status`), `by_hash` (`signedDocumentHash`).
- **`recipients`:** `by_document`, `by_token` (`accessToken`).
- **`signatureFields`:** `by_document`, `by_recipient`.
- **`auditLog`:** `by_document`.
- **`templates`:** `by_creator` (`createdByEmail`).

### Status enums

- **Document:** `draft` \| `sent` \| `partially_signed` \| `completed` \| `expired` \| `voided`.
- **Recipient:** `pending` \| `notified` \| `viewed` \| `signed` \| `declined`.

---

## Known bugs / gaps (from user & code review)

Tracked so follow-up work stays explicit:

1. **Uploaded PDF does not render on the editor canvas (blank white area)** — Historically tied to pdf.js worker CDN, detached `ArrayBuffer` parallel loads, and/or stale `.next` chunks; mitigations include same-origin worker (`public/pdf.worker.min.mjs`), buffer cloning in `loadPdfDocument`, URL-based `getDocument`, render cancellation. **Still worth verifying end-to-end on a clean dev build.**

2. **Signature image captured but not embedded in final signed PDF** — Backend embedding (`pdfGeneration.ts`) only draws PNG when `field.value` starts with `data:image/png`. Any mismatch in how `submitSignature` stores initials/signature (format, prefix, or empty value) would yield missing ink.

3. **Text, initial, and checkbox fields don’t appear on the canvas after placement** — Editor overlay (`FieldOverlay`) shows placement chrome; underlying PDF render is separate. Signing vs export paths differ: pdf-lib draws text/checkbox from `field.value`; if values aren’t persisted or coordinates misaligned, output looks blank.

4. **Email send appears to silently fail (no inbox delivery)** — Transactional mail uses **Resend** inside Convex **`internalAction`s**. **`RESEND_API_KEY`**, **`RESEND_FROM_EMAIL`**, and **`NEXT_PUBLIC_APP_URL`** (signing links) must be set on the **Convex deployment**, not only in Next `.env.local`. `sendDocument` schedules email asynchronously; failures surface in **Convex logs**, not necessarily the browser.

---

## Dead code / unfinished / TODO markers

- **`TODO` / `FIXME`:** None in `app/` or `convex/` source (only in dependencies).
- **`app/lib/email-templates.ts`** — Re-exports Convex HTML builders; **no imports from elsewhere in `app/`** → unused shim (safe to delete or wire up).
- **`documents.listDocuments`** — Public query **not referenced** by the Next.js client (dashboard uses `listDashboardDocuments`). Possibly retained for admin/CLI/debug.
- **`email.ts` void path** — Uses `console.warn` + skip when Resend missing (partial soft-fail); signing/completion paths **throw** if Resend not configured.

---

## Dependency versions & freshness

| Package | Version in `package.json` | Note |
|---------|---------------------------|------|
| **next** | `^14.2.35` | Next.js **15** is available; staying on 14 is stable but not latest major. |
| **convex** | `^1.29.0` | Recent 1.x; follow Convex release notes for breaking changes. |
| **@anthropic-ai/sdk** | `^0.91.1` | SDK moves quickly; pin upgrades intentionally. |
| **pdf-lib** | `^1.17.1` | Mature; rarely urgent to bump. |
| **pdfjs-dist** | `^5.7.284` | Major pdf.js line; keep aligned with worker file in `public/`. |
| **resend** | `^6.12.2` | Check Resend changelog for API/schema changes on upgrade. |

_No automated vulnerability audit was run; run `npm audit` periodically._

---

## Root config files (quick reference)

| File | Role |
|------|------|
| `next.config.mjs` | Webpack: `canvas` alias false; dev-only `webpack.cache = false` to reduce stale chunks. |
| `tailwind.config.ts` | Content globs under `./app/**`. |
| `postcss.config.js` | Tailwind + autoprefixer. |
| `tsconfig.json` | Next/React paths (`@/*`). |
| `.eslintrc.json` | `next/core-web-vitals`. |
| `.gitignore` | Includes `.env.local`. |

---

_End of audit._
