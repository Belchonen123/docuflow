"use client";

import "@/app/lib/pdfEdit/editor.css";

import { useToast } from "@/app/components/ToastProvider";
import { computeBufferHash } from "@/app/lib/hash";
import { loadPdfDocument } from "@/app/lib/pdf";
import { extractTextFromPdfBuffer } from "@/app/lib/pdfText";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type PageMapEntry = { from: number | null; rot: number };
type Editor = {
  ready: Promise<void>;
  apply: (opts?: { raster?: boolean }) => Promise<{
    bytes: Uint8Array;
    warnings: string[];
    pageMap: PageMapEntry[];
  }>;
  isDirty: () => boolean;
  hasCovers: () => boolean;
  markClean: () => void;
  destroy: () => void;
};

/** Exact-size copy, so the worker and the hash never see bytes from a neighbouring view. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export default function EditPdfPage({
  params,
}: {
  params: { documentId: string };
}) {
  const documentId = params.documentId as Id<"documents">;
  const router = useRouter();
  const toast = useToast();
  const data = useQuery(api.documents.getDocument, { id: documentId });
  const liveUrl = useQuery(api.documents.getDocumentPdfUrl, { documentId });
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const replaceDraftPdf = useMutation(api.documents.replaceDraftPdf);

  /** The file this session edits. Kept from the first answer so a later change cannot swap it mid-edit. */
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  useEffect(() => {
    if (liveUrl && !pdfUrl) setPdfUrl(liveUrl);
  }, [liveUrl, pdfUrl]);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const [dirty, setDirty] = useState(false);
  const [covers, setCovers] = useState(false);
  const [removeCovered, setRemoveCovered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmLoss, setConfirmLoss] = useState<number | null>(null);

  const status = data?.document.status;
  const title = data?.document.title;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !pdfUrl || status !== "draft") return;
    let cancelled = false;
    let editor: Editor | null = null;
    void (async () => {
      try {
        const [{ mountEditor }, res] = await Promise.all([
          import("@/app/lib/pdfEdit/editor"),
          fetch(pdfUrl, { mode: "cors", credentials: "omit", cache: "no-store" }),
        ]);
        if (!res.ok) throw new Error(`Could not load the PDF (${res.status}).`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (cancelled) return;
        editor = mountEditor(host, {
          bytes,
          name: title ?? "document",
          openPdf: (b: Uint8Array) => loadPdfDocument(toArrayBuffer(b)),
          onDirty: (d: boolean) => {
            setDirty(d);
            setCovers(editor?.hasCovers() ?? false);
          },
        }) as Editor;
        editorRef.current = editor;
        await editor.ready;
        if (!cancelled) setPhase("ready");
      } catch (e) {
        if (cancelled) return;
        setPhase("failed");
        toast.error(e instanceof Error ? e.message : "Could not open the PDF.");
      }
    })();
    return () => {
      cancelled = true;
      editor?.destroy();
      editorRef.current = null;
    };
    // The title is only a label inside the editor; reloading the workspace when it changes would drop edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfUrl, status === "draft", toast]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const backHref = `/editor/${documentId}`;

  const apply = useCallback(
    async (lossConfirmed: boolean) => {
      const editor = editorRef.current;
      if (!editor || busy) return;
      setBusy(true);
      try {
        const result = await editor.apply({ raster: removeCovered && covers });
        const kept = new Set(result.pageMap.map((p) => p.from));
        const lost = (data?.signatureFields ?? []).filter(
          (f) => !kept.has(f.page - 1),
        ).length;
        if (lost > 0 && !lossConfirmed) {
          setConfirmLoss(lost);
          return;
        }
        setConfirmLoss(null);

        const buffer = toArrayBuffer(result.bytes);
        const [documentHash, extracted] = await Promise.all([
          computeBufferHash(buffer),
          extractTextFromPdfBuffer(buffer),
        ]);
        const uploadUrl = await generateUploadUrl();
        const upload = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": "application/pdf" },
          body: new Blob([buffer], { type: "application/pdf" }),
        });
        if (!upload.ok) throw new Error(`Upload failed (${upload.status}).`);
        const { storageId } = (await upload.json()) as {
          storageId?: Id<"_storage">;
        };
        if (!storageId) throw new Error("Upload response missing storage id");

        const outcome = await replaceDraftPdf({
          documentId,
          storageId,
          documentHash,
          extractedFullText: extracted.text,
          extractedPageTexts: extracted.pageTexts,
          pageMap: result.pageMap,
        });
        editor.markClean();
        setDirty(false);
        const notes = [
          outcome.fieldsRemoved > 0
            ? `${outcome.fieldsRemoved} field${outcome.fieldsRemoved === 1 ? "" : "s"} on deleted pages removed.`
            : "",
          ...result.warnings,
        ].filter(Boolean);
        toast.success(["Changes applied to the document.", ...notes].join(" "));
        router.push(backHref);
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "Could not apply the changes.",
        );
      } finally {
        setBusy(false);
      }
    },
    [
      backHref,
      busy,
      covers,
      data?.signatureFields,
      documentId,
      generateUploadUrl,
      removeCovered,
      replaceDraftPdf,
      router,
      toast,
    ],
  );

  const leave = (e: React.MouseEvent) => {
    if (
      dirty &&
      !window.confirm("Leave without applying? Your changes will be lost.")
    ) {
      e.preventDefault();
    }
  };

  if (data === undefined) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-neutral-50 text-neutral-600">
        Loading document…
      </div>
    );
  }

  if (data === null || status !== "draft") {
    return (
      <div className="flex h-[100dvh] flex-col items-center justify-center gap-4 bg-neutral-50 px-4 text-center">
        <p className="max-w-md text-neutral-700">
          {data === null
            ? "Document not found."
            : "This document has already been sent, so its pages can no longer be edited. Signers must all see the same pages."}
        </p>
        <Link
          href={data === null ? "/upload" : `/document/${documentId}`}
          className="text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          {data === null ? "Back to upload" : "View status"}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col bg-neutral-50">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-200 bg-white px-3 py-2.5 shadow-sm sm:px-4">
        <Link
          href={backHref}
          onClick={leave}
          className="shrink-0 text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          ← Fields
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-neutral-900">
          <span className="text-neutral-500">Edit PDF · </span>
          {title}
        </h1>
        {covers ? (
          <label
            className="flex shrink-0 items-center gap-2 text-sm text-neutral-700"
            title="Rebuilds each page as a picture. Covered and reworded text can no longer be copied out, and the remaining text can no longer be selected or searched."
          >
            <input
              type="checkbox"
              checked={removeCovered}
              onChange={(e) => setRemoveCovered(e.target.checked)}
              className="h-4 w-4 rounded border-neutral-300 accent-blue-600"
            />
            Remove covered text for good
          </label>
        ) : null}
        <button
          type="button"
          disabled={!dirty || busy || phase !== "ready"}
          onClick={() => void apply(false)}
          className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Applying…" : "Apply changes"}
        </button>
      </header>

      {confirmLoss !== null ? (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950"
        >
          <p>
            {confirmLoss} signing field{confirmLoss === 1 ? " is" : "s are"} on
            a page you deleted. Applying removes{" "}
            {confirmLoss === 1 ? "it" : "them"}.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmLoss(null)}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 font-medium text-neutral-800 hover:bg-neutral-50"
            >
              Keep editing
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void apply(true)}
              className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Apply and remove
            </button>
          </div>
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className="h-full" />
        {phase !== "ready" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-neutral-50 text-neutral-600">
            {phase === "loading"
              ? "Opening the PDF…"
              : "The PDF could not be opened for editing."}
          </div>
        ) : null}
      </div>
    </div>
  );
}
