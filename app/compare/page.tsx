"use client";

import { ComparisonView } from "@/app/components/ComparisonView";
import { UploadDropzone } from "@/app/components/UploadDropzone";
import { useToast } from "@/app/components/ToastProvider";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import type { ComparisonItem } from "@/app/lib/comparisonTypes";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useState } from "react";

function uploadFileWithProgress(
  uploadUrl: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<{ storageId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", uploadUrl);
    xhr.responseType = "json";
    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/pdf",
    );

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const body = xhr.response as { storageId?: string };
        if (!body?.storageId) {
          reject(new Error("Upload response missing storage id"));
          return;
        }
        resolve({ storageId: body.storageId });
        return;
      }
      reject(new Error(`Upload failed (${xhr.status})`));
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Network error while uploading"));
    });

    xhr.send(file);
  });
}

type SideReady =
  | null
  | {
      kind: "storage";
      storageId: Id<"_storage">;
      title: string;
    }
  | {
      kind: "document";
      documentId: Id<"documents">;
      title: string;
    };

function SideCard(props: {
  label: string;
  side: SideReady;
  fileBusy: boolean;
  uploadPct: number;
  canPickExisting: boolean;
  onPickExisting: () => void;
  onClear: () => void;
  onLocalUpload: (file: File) => void;
}) {
  const {
    label,
    side,
    fileBusy,
    uploadPct,
    canPickExisting,
    onPickExisting,
    onClear,
    onLocalUpload,
  } = props;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
        {label}
      </h2>

      {side ? (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-zinc-600 dark:bg-zinc-800">
          <p className="font-medium text-neutral-900 dark:text-zinc-100">
            {side.title}
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-400">
            {side.kind === "storage"
              ? "Uploaded PDF"
              : "Existing document"}
          </p>
          <button
            type="button"
            onClick={onClear}
            className="mt-2 text-xs font-semibold text-blue-600 hover:text-blue-800 dark:text-blue-400"
          >
            Remove and choose again
          </button>
        </div>
      ) : fileBusy ? (
        <div className="rounded-xl border border-dashed border-neutral-300 px-6 py-14 text-center dark:border-zinc-600">
          <p className="text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Uploading… {uploadPct}%
          </p>
          <div className="mx-auto mt-3 h-2 max-w-xs rounded-full bg-neutral-200 dark:bg-zinc-700">
            <div
              className="h-2 rounded-full bg-blue-600 transition-[width]"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
        </div>
      ) : (
        <>
          <UploadDropzone onFile={onLocalUpload} />
          {canPickExisting ? (
            <button
              type="button"
              onClick={onPickExisting}
              className="text-center text-sm font-semibold text-blue-600 hover:text-blue-800 dark:text-blue-400"
            >
              Pick existing document
            </button>
          ) : (
            <p className="text-center text-xs text-neutral-500 dark:text-zinc-400">
              No dashboard documents yet — upload a PDF from Upload first.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function DocumentPickModal({
  open,
  rows,
  onClose,
  onSelect,
}: {
  open: boolean;
  rows:
    | Array<{ document: Doc<"documents">; recipients: Doc<"recipients">[] }>
    | undefined;
  onClose: () => void;
  onSelect: (doc: Doc<"documents">) => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4 dark:bg-black/60"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pick-doc-title"
        className="max-h-[min(80vh,560px)] w-full max-w-lg overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-neutral-200 px-4 py-3 dark:border-zinc-700">
          <h2 id="pick-doc-title" className="text-lg font-semibold text-neutral-900 dark:text-zinc-100">
            Choose a document
          </h2>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-400">
            Recent uploads from your dashboard (latest first).
          </p>
        </div>
        <div className="max-h-[min(60vh,480px)] overflow-y-auto">
          {rows === undefined ? (
            <p className="p-6 text-sm text-neutral-500">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-neutral-500">
              No documents yet — upload a PDF first from Upload or Dashboard.
            </p>
          ) : (
            <ul className="divide-y divide-neutral-100 dark:divide-zinc-800">
              {rows.map((row) => (
                <li key={row.document._id}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 px-4 py-3 text-left text-sm hover:bg-neutral-50 dark:hover:bg-zinc-800"
                    onClick={() => {
                      onSelect(row.document);
                      onClose();
                    }}
                  >
                    <span className="font-medium text-neutral-900 dark:text-zinc-100">
                      {row.document.title}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-zinc-400">
                      {row.document.originalFilename} ·{" "}
                      <span className="capitalize">
                        {row.document.status.replace("_", " ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t border-neutral-200 px-4 py-3 dark:border-zinc-700">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ComparePage() {
  const toast = useToast();
  const viewer = useQuery(api.viewer.viewer);

  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const runComparison = useAction(api.aiCompare.runComparison);
  const saveComparison = useMutation(api.comparisons.saveComparison);

  const [sideA, setSideA] = useState<SideReady>(null);
  const [sideB, setSideB] = useState<SideReady>(null);

  const [busyA, setBusyA] = useState(false);
  const [busyB, setBusyB] = useState(false);
  const [pctA, setPctA] = useState(0);
  const [pctB, setPctB] = useState(0);

  const [compareBusy, setCompareBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  const [items, setItems] = useState<ComparisonItem[]>([]);
  const [titleA, setTitleA] = useState("Version A");
  const [titleB, setTitleB] = useState("Version B");
  const [truncatedA, setTruncatedA] = useState(false);
  const [truncatedB, setTruncatedB] = useState(false);

  const dashboardRows = useQuery(api.documents.listDashboardDocuments, {});

  const [pickOpen, setPickOpen] = useState(false);
  const [pickTarget, setPickTarget] = useState<"a" | "b">("a");

  const openPick = (which: "a" | "b") => {
    setPickTarget(which);
    setPickOpen(true);
  };

  const handleUploadedPdf = useCallback(
    async (file: File, which: "a" | "b") => {
      const setBusy = which === "a" ? setBusyA : setBusyB;
      const setPct = which === "a" ? setPctA : setPctB;
      const setSide = which === "a" ? setSideA : setSideB;
      setBusy(true);
      setPct(0);
      try {
        const uploadUrl = await generateUploadUrl();
        const { storageId } = await uploadFileWithProgress(
          uploadUrl,
          file,
          setPct,
        );
        const title =
          file.name.replace(/\.pdf$/i, "") || `PDF ${which.toUpperCase()}`;
        setSide({
          kind: "storage",
          storageId: storageId as Id<"_storage">,
          title,
        });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setBusy(false);
      }
    },
    [generateUploadUrl, toast],
  );

  const handlePickDoc = (doc: Doc<"documents">) => {
    const row = {
      kind: "document" as const,
      documentId: doc._id,
      title: doc.title.trim() || doc.originalFilename,
    };
    if (pickTarget === "a") setSideA(row);
    else setSideB(row);
  };

  const compareEnabled =
    Boolean(viewer?.email?.trim()) &&
    sideA !== null &&
    sideB !== null &&
    !compareBusy;

  const runCompare = async () => {
    if (!viewer?.email?.trim() || !sideA || !sideB) return;
    setCompareBusy(true);
    setItems([]);
    try {
      const sideAV =
        sideA.kind === "storage"
          ? {
              kind: "storage" as const,
              storageId: sideA.storageId,
              title: sideA.title,
            }
          : {
              kind: "document" as const,
              documentId: sideA.documentId,
            };
      const sideBV =
        sideB.kind === "storage"
          ? {
              kind: "storage" as const,
              storageId: sideB.storageId,
              title: sideB.title,
            }
          : {
              kind: "document" as const,
              documentId: sideB.documentId,
            };

      const result = await runComparison({
        sideA: sideAV,
        sideB: sideBV,
      });

      setItems(result.items as ComparisonItem[]);
      setTitleA(result.titleA);
      setTitleB(result.titleB);
      setTruncatedA(result.truncatedA);
      setTruncatedB(result.truncatedB);
      toast.success("Comparison ready");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Comparison failed");
    } finally {
      setCompareBusy(false);
    }
  };

  const handleSave = async () => {
    if (items.length === 0 || !viewer?.email?.trim()) return;
    setSaveBusy(true);
    try {
      await saveComparison({
        titleA,
        titleB,
        items,
        documentIdA:
          sideA?.kind === "document" ? sideA.documentId : undefined,
        documentIdB:
          sideB?.kind === "document" ? sideB.documentId : undefined,
      });
      toast.success("Comparison saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaveBusy(false);
    }
  };

  if (viewer === undefined) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <header className="mb-8 border-b border-neutral-200 pb-6 dark:border-zinc-800">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-zinc-100">
          Compare contracts
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-neutral-600 dark:text-zinc-400">
          Upload two PDFs (or choose existing documents) for an AI-powered semantic
          diff: added, removed, modified, and cosmetic changes with severity.
        </p>

        <div className="mt-6 text-sm text-neutral-600 dark:text-zinc-400">
          Workspace:{" "}
          <span className="font-medium text-neutral-800 dark:text-zinc-200">
            {creatorDisplayLabel(viewer?.email)}
          </span>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <SideCard
          label="Version A"
          side={sideA}
          fileBusy={busyA}
          uploadPct={pctA}
          canPickExisting
          onPickExisting={() => openPick("a")}
          onClear={() => setSideA(null)}
          onLocalUpload={(f) => void handleUploadedPdf(f, "a")}
        />
        <SideCard
          label="Version B"
          side={sideB}
          fileBusy={busyB}
          uploadPct={pctB}
          canPickExisting
          onPickExisting={() => openPick("b")}
          onClear={() => setSideB(null)}
          onLocalUpload={(f) => void handleUploadedPdf(f, "b")}
        />
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!compareEnabled}
          onClick={() => void runCompare()}
          className="rounded-lg bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-brand-500 dark:hover:bg-brand-600"
        >
          {compareBusy ? "Comparing…" : "Compare"}
        </button>
      </div>

      {items.length > 0 ? (
        <div className="mt-12">
          <ComparisonView
            titleA={titleA}
            titleB={titleB}
            truncatedA={truncatedA}
            truncatedB={truncatedB}
            items={items}
            onSave={() => void handleSave()}
            saveBusy={saveBusy}
          />
        </div>
      ) : null}

      <DocumentPickModal
        open={pickOpen}
        rows={dashboardRows}
        onClose={() => setPickOpen(false)}
        onSelect={handlePickDoc}
      />
    </div>
  );
}
