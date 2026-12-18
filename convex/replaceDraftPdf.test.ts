// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const HASH = "a".repeat(64);

/** A draft with three pages, one signer and a field on each of pages 1, 2 and 3. */
async function seed(status: "draft" | "sent" = "draft") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const store = () => ctx.storage.store(new Blob(["%PDF-1.7 test"], { type: "application/pdf" }));
    const oldFile = await store();
    const newFile = await store();
    const documentId = await ctx.db.insert("documents", {
      title: "Lease",
      originalFilename: "lease.pdf",
      storageId: oldFile,
      status,
      createdBy: "__mvp_local_creator__",
      documentHash: "b".repeat(64),
      pageCount: 3,
    });
    const recipientId = await ctx.db.insert("recipients", {
      documentId,
      name: "Dana",
      email: "dana@example.com",
      order: 0,
      accessToken: "tok_dana",
      status: "pending",
    });
    const field = (page: number) =>
      ctx.db.insert("signatureFields", {
        documentId,
        recipientId,
        type: "signature",
        page,
        x: 10,
        y: 20,
        width: 30,
        height: 5,
        required: true,
      });
    const f1 = await field(1);
    const f2 = await field(2);
    const f3 = await field(3);
    await ctx.db.patch(f3, { condition: { dependsOnFieldId: f1, operator: "filled" } });
    return { documentId, recipientId, oldFile, newFile, f1, f2, f3 };
  });
  return { t, ...ids };
}
const args = (documentId: Id<"documents">, storageId: Id<"_storage">, pageMap: { from: number | null; rot: number }[]) => ({
  documentId,
  storageId,
  documentHash: HASH,
  extractedFullText: "new text",
  extractedPageTexts: pageMap.map(() => "new text"),
  pageMap,
});

describe("documents.replaceDraftPdf (acceptance E and O)", () => {
  it("swaps the file and leaves fields alone when pages did not move", async () => {
    const s = await seed();
    const out = await s.t.mutation(api.documents.replaceDraftPdf, args(s.documentId, s.newFile, [0, 1, 2].map((from) => ({ from, rot: 0 }))));
    expect(out).toEqual({ fieldsMoved: 0, fieldsRemoved: 0 });
    const after = await s.t.query(api.documents.getDocument, { id: s.documentId });
    expect(after?.document.storageId).toBe(s.newFile);
    expect(after?.document.documentHash).toBe(HASH);
    expect(after?.document.pageCount).toBe(3);
    expect(after?.document.status).toBe("draft");
    expect(after?.signatureFields.map((f) => [f.page, f.x, f.y, f.width, f.height])).toEqual([
      [1, 10, 20, 30, 5],
      [2, 10, 20, 30, 5],
      [3, 10, 20, 30, 5],
    ]);
  });

  it("moves, turns and removes fields with their pages, and records it", async () => {
    const s = await seed();
    // New order: old page 3, a new blank page, old page 2 turned a quarter. Old page 1 is deleted.
    const out = await s.t.mutation(api.documents.replaceDraftPdf, args(s.documentId, s.newFile, [{ from: 2, rot: 0 }, { from: null, rot: 0 }, { from: 1, rot: 90 }]));
    expect(out).toEqual({ fieldsMoved: 2, fieldsRemoved: 1 });
    const after = await s.t.query(api.documents.getDocument, { id: s.documentId });
    const byId = new Map(after!.signatureFields.map((f) => [f._id, f]));
    expect(byId.has(s.f1)).toBe(false);
    expect(byId.get(s.f3)).toMatchObject({ page: 1, x: 10, y: 20, width: 30, height: 5 });
    expect(byId.get(s.f2)).toMatchObject({ page: 3, x: 75, y: 10, width: 5, height: 30 });
    // f3 depended on the removed field, so its condition is cleared rather than left dangling.
    expect(byId.get(s.f3)?.condition).toBeUndefined();
    const log = await s.t.query(api.documents.listAuditLog, { documentId: s.documentId });
    const entry = (log as { event: string; metadata?: Record<string, unknown> }[]).find((e) => e.event === "document.pdf_edited");
    expect(entry?.metadata).toMatchObject({ previousStorageId: s.oldFile, previousDocumentHash: "b".repeat(64), fieldsMoved: 2, fieldsRemoved: 1 });
  });

  it("refuses once the document has been sent, and changes nothing", async () => {
    const s = await seed("sent");
    await expect(
      s.t.mutation(api.documents.replaceDraftPdf, args(s.documentId, s.newFile, [{ from: 0, rot: 0 }])),
    ).rejects.toThrow(/already been sent/);
    const after = await s.t.query(api.documents.getDocument, { id: s.documentId });
    expect(after?.document.storageId).toBe(s.oldFile);
    expect(after?.signatureFields).toHaveLength(3);
  });

  it("refuses a page map that points at pages the document never had", async () => {
    const s = await seed();
    await expect(
      s.t.mutation(api.documents.replaceDraftPdf, args(s.documentId, s.newFile, [{ from: 7, rot: 0 }])),
    ).rejects.toThrow();
  });

  it("a signing link still opens the document after an edit", async () => {
    const s = await seed();
    await s.t.mutation(api.documents.replaceDraftPdf, args(s.documentId, s.newFile, [{ from: 1, rot: 0 }, { from: 0, rot: 0 }, { from: 2, rot: 0 }]));
    await s.t.run((ctx) => ctx.db.patch(s.documentId, { status: "sent" }));
    const viaToken = await s.t.query(api.documents.getDocumentByToken, { token: "tok_dana" });
    expect("error" in viaToken).toBe(false);
    if ("error" in viaToken) return;
    expect(viaToken.document._id).toBe(s.documentId);
    // The signer is shown the edited file, with their fields on the pages those fields moved to.
    expect(viaToken.pdfUrl).toBeTruthy();
    expect(viaToken.fields.map((f) => f.page).sort()).toEqual([1, 2, 3]);
    expect(viaToken.fields.find((f) => f._id === s.f1)?.page).toBe(2);
  });
});
