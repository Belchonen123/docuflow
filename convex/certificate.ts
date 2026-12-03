"use node";

/**
 * Certificate of Completion PDF - separate from the signed document PDF.
 */

import { createHash } from "crypto";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { PDFPage, PDFFont } from "pdf-lib";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

const LETTER_W = 612;
const LETTER_H = 792;
const MARGIN = 48;
const HEADER_Y_TOP = LETTER_H - 36;
const FOOTER_Y = 28;
const CONTENT_TOP = LETTER_H - 72;
const CONTENT_BOTTOM = FOOTER_Y + 52;
const AUDIT_LINES_PER_PAGE = 30;

type FieldDoc = Doc<"signatureFields">;
type RecipientDoc = Doc<"recipients">;
type AuditDoc = Doc<"auditLog">;

function formatHashGrouped(hex: string): string {
  const clean = hex.replace(/\s/g, "").toLowerCase();
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    parts.push(clean.slice(i, i + 4));
  }
  return parts.join(" ");
}

function decodePossibleDataUrl(value: string): Uint8Array | null {
  let payload = value.trim();
  const comma = payload.indexOf(",");
  if (payload.startsWith("data:") && comma !== -1) {
    payload = payload.slice(comma + 1);
  }
  payload = payload.replace(/\s/g, "");
  if (!payload.length) return null;
  try {
    const buf = Buffer.from(payload, "base64");
    if (!buf.length) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function embedRasterBytes(pdfDoc: PDFDocument, bytes: Uint8Array) {
  try {
    return await pdfDoc.embedPng(bytes);
  } catch {
    try {
      return await pdfDoc.embedJpg(bytes);
    } catch {
      return null;
    }
  }
}

function humanizeEventName(event: string): string {
  const EVENT_LABELS: Record<string, string> = {
    "document.created": "Document created",
    "document.completed": "Document completed",
    "document.voided": "Document voided",
    "certificate.generated": "Certificate generated",
    "certificate.downloaded": "Certificate downloaded",
    "certificate.regenerated": "Certificate regenerated",
  };
  if (EVENT_LABELS[event]) return EVENT_LABELS[event]!;
  return event
    .split(/[._]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function prettyMetadata(meta: unknown): string {
  if (meta === undefined || meta === null) return "";
  try {
    return JSON.stringify(meta, null, 2);
  } catch {
    return String(meta);
  }
}

function truncateUa(ua: string | undefined, max = 72): string {
  if (!ua) return "-";
  const t = ua.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 3)}...`;
}

function formatSignedTimestamp(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(ms));
}

function longDayHeader(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(ms));
}

function verificationLabel(r: RecipientDoc): {
  method: string;
  verifiedAt: string;
} {
  const method = r.verificationMethod ?? "none";
  const m =
    method === "sms"
      ? "SMS"
      : method === "kba"
        ? "KBA"
        : method === "none"
          ? "None"
          : method;
  const va =
    r.verifiedAt != null ? formatSignedTimestamp(r.verifiedAt) : "-";
  return { method: m, verifiedAt: va };
}

function wrapLines(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.split("\n");
  for (const para of paragraphs) {
    let rest = para;
    while (rest.length > maxChars) {
      let cut = rest.lastIndexOf(" ", maxChars);
      if (cut < maxChars * 0.5) cut = maxChars;
      lines.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    if (rest.length) lines.push(rest);
  }
  return lines.length ? lines : [""];
}

function paginateLines(lines: string[], perPage: number): string[][] {
  if (lines.length === 0) return [["No audit events."]];
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += perPage) {
    pages.push(lines.slice(i, i + perPage));
  }
  return pages;
}

function drawHeaderFooter(
  page: PDFPage,
  docTitle: string,
  pageNum: number,
  totalPages: number,
  font: PDFFont,
) {
  const { width } = page.getSize();
  const titleShort =
    docTitle.length > 52 ? `${docTitle.slice(0, 49)}...` : docTitle;
  page.drawText(`Certificate of Completion - ${titleShort}`, {
    x: MARGIN,
    y: HEADER_Y_TOP,
    size: 8,
    font,
    color: rgb(0.35, 0.35, 0.35),
    maxWidth: width - MARGIN * 2 - 80,
  });
  const right = `Page ${pageNum} of ${totalPages}`;
  const rw = font.widthOfTextAtSize(right, 8);
  page.drawText(right, {
    x: width - MARGIN - rw,
    y: HEADER_Y_TOP,
    size: 8,
    font,
    color: rgb(0.35, 0.35, 0.35),
  });
  page.drawLine({
    start: { x: MARGIN, y: FOOTER_Y + 38 },
    end: { x: width - MARGIN, y: FOOTER_Y + 38 },
    thickness: 0.5,
    color: rgb(0.85, 0.85, 0.85),
  });
}

export const generateCertificate = internalAction({
  args: {
    documentId: v.id("documents"),
    regenerate: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.runQuery(internal.documents.getDocumentInternal, {
      id: args.documentId,
    });
    if (!doc || doc.status !== "completed" || !doc.signedStorageId) {
      return { ok: false as const, reason: "not_completed" };
    }
    if (!doc.signedDocumentHash) {
      return { ok: false as const, reason: "missing_hash" };
    }
    if (doc.certificateStorageId && args.regenerate !== true) {
      return { ok: false as const, reason: "already_generated" };
    }

    const recipients: RecipientDoc[] = await ctx.runQuery(
      internal.documents.getRecipientsInternal,
      { documentId: args.documentId },
    );
    const auditEvents: AuditDoc[] = await ctx.runQuery(
      internal.documents.getAuditLogInternal,
      { documentId: args.documentId },
    );
    const fields: FieldDoc[] = await ctx.runQuery(
      internal.documents.getFieldsInternal,
      { documentId: args.documentId },
    );

    const signingImages = new Map<string, string>();
    for (const f of fields) {
      if (
        (f.type === "signature" || f.type === "initial") &&
        f.recipientId &&
        f.value?.startsWith("data:image")
      ) {
        const rid = f.recipientId as string;
        if (!signingImages.has(rid)) {
          signingImages.set(rid, f.value);
        }
      }
    }

    const signedBlob = await ctx.storage.get(doc.signedStorageId);
    if (!signedBlob) throw new Error("Signed PDF missing");
    const signedBuf = new Uint8Array(await signedBlob.arrayBuffer());
    let signedPageCount = doc.pageCount ?? 1;
    try {
      const signedPdfProbe = await PDFDocument.load(signedBuf);
      signedPageCount = signedPdfProbe.getPageCount();
    } catch {
      /* keep doc.pageCount */
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const verifyUrl = baseUrl
      ? `${baseUrl.replace(/\/$/, "")}/verify?id=${args.documentId}`
      : `/verify?id=${args.documentId}`;

    const auditSorted = [...auditEvents].sort(
      (a, b) => a.timestamp - b.timestamp,
    );

    const auditLines: string[] = [];
    let lastDayKey = "";
    for (const e of auditSorted) {
      const dk = new Date(e.timestamp).toDateString();
      if (dk !== lastDayKey) {
        lastDayKey = dk;
        auditLines.push(`-- ${longDayHeader(e.timestamp)} --`, "");
      }
      const linked =
        e.recipientId &&
        recipients.find((r) => r._id === e.recipientId);
      const actor = linked?.name ?? doc.createdBy;
      auditLines.push(
        `${formatSignedTimestamp(e.timestamp)} - ${humanizeEventName(e.event)} - ${actor}`,
      );
      if (e.metadata !== undefined) {
        const metaStr = prettyMetadata(e.metadata);
        for (const wl of wrapLines(metaStr, 88)) {
          auditLines.push(`  ${wl}`);
        }
      }
      if (e.ipAddress || e.userAgent) {
        auditLines.push(
          `  IP: ${e.ipAddress ?? "-"} - UA: ${truncateUa(e.userAgent)}`,
        );
      }
      auditLines.push("");
    }

    const auditPages = paginateLines(auditLines, AUDIT_LINES_PER_PAGE);
    const auditSectionPages = auditPages.length;
    const verificationPages = 1;
    const totalPages = 1 + 1 + auditSectionPages + verificationPages;

    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const completionTs =
      auditEvents.find((e) => e.event === "document.completed")
        ?.timestamp ?? Date.now();

    let pageNum = 0;

    pageNum += 1;
    {
      const page = pdfDoc.addPage([LETTER_W, LETTER_H]);
      drawHeaderFooter(page, doc.title, pageNum, totalPages, font);
      let y = CONTENT_TOP;
      page.drawText("CERTIFICATE OF COMPLETION", {
        x: MARGIN,
        y,
        size: 20,
        font: fontBold,
        color: rgb(0.1, 0.1, 0.15),
      });
      y -= 40;
      page.drawText(doc.title, {
        x: MARGIN,
        y,
        size: 14,
        font: fontBold,
        maxWidth: LETTER_W - MARGIN * 2,
      });
      y -= 28;
      page.drawText(`Document ID: ${doc._id}`, {
        x: MARGIN,
        y,
        size: 10,
        font,
      });
      y -= 18;
      page.drawText(`Completed: ${formatSignedTimestamp(completionTs)}`, {
        x: MARGIN,
        y,
        size: 10,
        font,
      });
      y -= 18;
      page.drawText(`Pages in signed PDF: ${signedPageCount}`, {
        x: MARGIN,
        y,
        size: 10,
        font,
      });
      y -= 28;
      page.drawText(
        "SHA-256 of signed PDF (compare to downloaded signed file)",
        {
          x: MARGIN,
          y,
          size: 10,
          font: fontBold,
        },
      );
      y -= 16;
      const hashLines = wrapLines(
        formatHashGrouped(doc.signedDocumentHash),
        64,
      );
      for (const hl of hashLines) {
        page.drawText(hl, {
          x: MARGIN,
          y,
          size: 9,
          font,
          color: rgb(0.15, 0.15, 0.2),
        });
        y -= 12;
        if (y < CONTENT_BOTTOM + 40) break;
      }
    }

    pageNum += 1;
    {
      const page = pdfDoc.addPage([LETTER_W, LETTER_H]);
      drawHeaderFooter(page, doc.title, pageNum, totalPages, font);
      let y = CONTENT_TOP;
      page.drawText("Signers", {
        x: MARGIN,
        y,
        size: 14,
        font: fontBold,
      });
      y -= 28;
      const colName = MARGIN;
      const colEmail = MARGIN + 128;
      const colDetail = MARGIN + 248;
      const colSig = MARGIN + 400;
      page.drawText("Name", { x: colName, y, size: 8, font: fontBold });
      page.drawText("Email", { x: colEmail, y, size: 8, font: fontBold });
      page.drawText("Details", { x: colDetail, y, size: 8, font: fontBold });
      page.drawText("Signature", { x: colSig, y, size: 8, font: fontBold });
      y -= 14;
      page.drawLine({
        start: { x: MARGIN, y: y + 4 },
        end: { x: LETTER_W - MARGIN, y: y + 4 },
        thickness: 0.75,
        color: rgb(0.75, 0.75, 0.75),
      });
      y -= 12;

      for (const r of recipients) {
        if (y < CONTENT_BOTTOM + 70) break;
        page.drawText(r.name, {
          x: colName,
          y,
          size: 8,
          font,
          maxWidth: 118,
        });
        page.drawText(r.email, {
          x: colEmail,
          y,
          size: 7,
          font,
          maxWidth: 112,
        });
        const vl = verificationLabel(r);
        const lines = [
          r.phone ? `Phone: ${r.phone}` : "",
          r.signedAt
            ? `Signed: ${formatSignedTimestamp(r.signedAt)}`
            : "Not signed",
          `Verification: ${vl.method}`,
          `Verified: ${vl.verifiedAt}`,
          r.ipAddress ? `IP: ${r.ipAddress}` : "",
          truncateUa(r.userAgent, 44),
        ].filter(Boolean);
        page.drawText(lines.join("\n"), {
          x: colDetail,
          y,
          size: 7,
          font,
          maxWidth: 138,
        });

        const imgData = signingImages.get(r._id as string);
        if (imgData) {
          const bytes = decodePossibleDataUrl(imgData);
          if (bytes) {
            const img = await embedRasterBytes(pdfDoc, bytes);
            if (img) {
              const tw = 95;
              const th = Math.min(28, (img.height / img.width) * tw);
              page.drawImage(img, {
                x: colSig,
                y: y - th + 8,
                width: tw,
                height: th,
              });
            }
          }
        }
        y -= 58;
      }
    }

    for (const block of auditPages) {
      pageNum += 1;
      const page = pdfDoc.addPage([LETTER_W, LETTER_H]);
      drawHeaderFooter(page, doc.title, pageNum, totalPages, font);
      let y = CONTENT_TOP;
      page.drawText("Audit trail", {
        x: MARGIN,
        y,
        size: 14,
        font: fontBold,
      });
      y -= 24;
      for (const line of block) {
        if (y < CONTENT_BOTTOM) break;
        page.drawText(line.length ? line : " ", {
          x: MARGIN,
          y,
          size: 8,
          font,
          maxWidth: LETTER_W - MARGIN * 2,
          lineHeight: 10,
        });
        y -= 10;
      }
    }

    pageNum += 1;
    {
      const page = pdfDoc.addPage([LETTER_W, LETTER_H]);
      drawHeaderFooter(page, doc.title, pageNum, totalPages, font);
      let y = CONTENT_TOP;
      page.drawText("Verification", {
        x: MARGIN,
        y,
        size: 14,
        font: fontBold,
      });
      y -= 28;
      const paras = [
        "To verify the integrity of the signed PDF file:",
        verifyUrl,
        "",
        "Visit the URL above (the document ID may be filled in automatically).",
        "Upload the signed PDF or enter the document ID.",
        "The SHA-256 digest shown on the cover of this certificate must exactly match the issued signed PDF bytes.",
      ];
      for (const line of paras) {
        page.drawText(line, {
          x: MARGIN,
          y,
          size: 10,
          font,
          maxWidth: LETTER_W - MARGIN * 2,
        });
        y -= 16;
      }
    }

    const certificatePageCount = pdfDoc.getPageCount();
    const certBytes = await pdfDoc.save();
    const certHash = createHash("sha256")
      .update(Buffer.from(certBytes))
      .digest("hex");

    const certStorageId = (await ctx.storage.store(
      new Blob([Buffer.from(certBytes)], { type: "application/pdf" }),
    )) as Id<"_storage">;

    const versionToStore =
      args.regenerate === true ? (doc.certificateVersion ?? 0) + 1 : 1;

    const append = doc.appendCertificateToFinalPdf !== false;

    let combinedId: Id<"_storage"> | undefined;
    let combinedLen: number | undefined;
    if (append) {
      const merged = await PDFDocument.create();
      const signedPdfDoc = await PDFDocument.load(signedBuf);
      const certPdfDoc = await PDFDocument.load(certBytes);
      const sp = await merged.copyPages(
        signedPdfDoc,
        signedPdfDoc.getPageIndices(),
      );
      sp.forEach((p) => merged.addPage(p));
      const cp = await merged.copyPages(
        certPdfDoc,
        certPdfDoc.getPageIndices(),
      );
      cp.forEach((p) => merged.addPage(p));
      const mergedBytes = await merged.save();
      combinedLen = mergedBytes.length;
      combinedId = (await ctx.storage.store(
        new Blob([Buffer.from(mergedBytes)], { type: "application/pdf" }),
      )) as Id<"_storage">;
    }

    await ctx.runMutation(internal.certificateMutations.patchCertificateGenerationResult, {
      documentId: args.documentId,
      certificateStorageId: certStorageId,
      certificateGeneratedAt: Date.now(),
      certificateVersion: versionToStore,
      certificatePdfByteLength: certBytes.length,
      combinedStorageId: combinedId,
      combinedPdfByteLength: combinedLen,
      clearCombinedWhenSkipped: !append,
    });

    await ctx.runMutation(internal.documents.insertAuditEntry, {
      documentId: args.documentId,
      event:
        args.regenerate === true
          ? "certificate.regenerated"
          : "certificate.generated",
      timestamp: Date.now(),
      metadata: {
        pageCount: certificatePageCount,
        certificateSha256: certHash,
      },
    });

    return {
      ok: true as const,
      certificateStorageId: certStorageId,
      combinedStorageId: combinedId,
    };
  },
});
