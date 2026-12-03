"use client";

import { PDFViewer } from "@/app/components/PDFViewer";
import { useToast } from "@/app/components/ToastProvider";
import { UploadDropzone } from "@/app/components/UploadDropzone";
import { Button } from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { Input } from "@/app/components/ui/Input";
import { AIPrefillModal } from "@/app/upload/AIPrefillModal";
import type { AIPrefillApplyResult } from "@/app/upload/AIPrefillModal";
import { computeBufferHash } from "@/app/lib/hash";
import {
  RECIPIENT_PREFILL_STORAGE_KEY,
  type QueuedRecipientPrefill,
} from "@/app/lib/recipientPrefillQueue";
import { getPageCount } from "@/app/lib/pdf";
import { extractTextFromPdfBuffer } from "@/app/lib/pdfText";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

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

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export default function UploadPage() {
  const router = useRouter();
  const toast = useToast();
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const createDoc = useMutation(api.documents.createDocument);

  const [documentTitle, setDocumentTitle] = useState("");
  const [prefillModalOpen, setPrefillModalOpen] = useState(false);
  const [prefillSummary, setPrefillSummary] = useState<string | null>(null);
  const queuedRecipientsRef = useRef<
    Array<{ name: string; email: string; phone?: string }>
  >([]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const stagedFileRef = useRef<File | null>(null);
  const uploadLockRef = useRef(false);

  const runPipeline = useCallback(
    async (selected: File) => {
      if (uploadLockRef.current) return;
      uploadLockRef.current = true;
      setBusy(true);
      setProgress(0);

      try {
        const buf = await selected.arrayBuffer();
        const documentHash = await computeBufferHash(buf);
        const [
          { text: extractedFullText, pageTexts: extractedPageTexts },
          pageCount,
        ] = await Promise.all([
          extractTextFromPdfBuffer(buf),
          getPageCount(buf),
        ]);

        const uploadUrl = await generateUploadUrl();
        const { storageId } = await uploadFileWithProgress(
          uploadUrl,
          selected,
          setProgress,
        );

        const documentId = await createDoc({
          title:
            documentTitle.trim() ||
            selected.name.replace(/\.pdf$/i, "") ||
            "Untitled",
          originalFilename: selected.name,
          storageId: storageId as Id<"_storage">,
          documentHash,
          pageCount,
          extractedFullText,
          extractedPageTexts,
        });

        const queued = queuedRecipientsRef.current;
        if (queued.length > 0) {
          try {
            sessionStorage.setItem(
              RECIPIENT_PREFILL_STORAGE_KEY,
              JSON.stringify({
                documentId,
                recipients: queued,
              } satisfies QueuedRecipientPrefill),
            );
          } catch {
            // ignore quota / private mode
          }
          queuedRecipientsRef.current = [];
          setPrefillSummary(null);
        }

        router.push(`/editor/${documentId}`);
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      } finally {
        uploadLockRef.current = false;
        setBusy(false);
      }
    },
    [createDoc, generateUploadUrl, router, documentTitle, toast],
  );

  const handleFile = useCallback(
    (selected: File) => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      const url = URL.createObjectURL(selected);
      setPreviewUrl(url);
      stagedFileRef.current = selected;

      void runPipeline(selected);
    },
    [previewUrl, runPipeline],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  return (
    <main className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-8 lg:py-10">
      <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            New packet
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
            Upload document
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">
            Add a PDF, optionally seed recipients from context, and jump straight
            into field placement.
          </p>
        </div>
      </div>

      <div className="mb-5 grid gap-3 sm:mb-6 lg:grid-cols-3">
        <div className="rounded-lg border-2 border-neutral-950 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-neutral-950">Upload PDF</p>
            <span className="rounded-full bg-neutral-950 px-2 py-0.5 text-[11px] font-semibold uppercase text-white">
              Current
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-neutral-600">
            Start from an existing agreement, form, or packet.
          </p>
        </div>
        <Link
          href="/templates"
          className="rounded-lg border border-neutral-200 bg-white p-4 shadow-card transition hover:border-neutral-300 hover:bg-neutral-50"
        >
          <p className="text-sm font-semibold text-neutral-950">
            Use template
          </p>
          <p className="mt-2 text-sm leading-6 text-neutral-600">
            Reuse saved fields, roles, and routing.
          </p>
        </Link>
        <Link
          href="/draft"
          className="rounded-lg border border-neutral-200 bg-white p-4 shadow-card transition hover:border-neutral-300 hover:bg-neutral-50"
        >
          <p className="text-sm font-semibold text-neutral-950">
            Draft with AI
          </p>
          <p className="mt-2 text-sm leading-6 text-neutral-600">
            Generate a fresh document before sending.
          </p>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <section className="space-y-6">
          <Card className="p-4 sm:p-6">
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
              <Input
                label="Document title"
                type="text"
                value={documentTitle}
                onChange={(e) => setDocumentTitle(e.target.value)}
                placeholder="e.g. Lease agreement - Main St"
                disabled={busy}
                helperText="Leave blank to use the PDF filename."
              />

              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setPrefillModalOpen(true)}
                className="w-full justify-center border-amber-200 bg-amber-50 text-amber-950 hover:bg-amber-100 md:w-auto"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M12 3l1.7 5.3H19l-4.3 3.1 1.7 5.3L12 13.4l-4.4 3.3 1.7-5.3L5 8.3h5.3L12 3Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                </svg>
                Pre-fill
              </Button>
            </div>
            {prefillSummary ? (
              <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {prefillSummary}
              </p>
            ) : null}
          </Card>

          {!previewUrl ? (
            <UploadDropzone onFile={handleFile} />
          ) : (
            <div className="space-y-6">
              {busy ? (
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm font-medium text-neutral-800">
                      Uploading...
                    </p>
                    <span className="text-sm font-semibold tabular-nums text-neutral-950">
                      {progress}%
                    </span>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                    <div
                      className="h-full rounded-full bg-neutral-950 transition-[width] duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </Card>
              ) : null}

              <Card className="border-neutral-200 bg-neutral-100/60 p-4">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold tracking-tight text-neutral-900">
                    Preview
                  </h2>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      if (previewUrl) URL.revokeObjectURL(previewUrl);
                      setPreviewUrl(null);
                      stagedFileRef.current = null;
                      setProgress(0);
                    }}
                  >
                    Choose another
                  </Button>
                </div>
                <PDFViewer fileUrl={previewUrl} />
              </Card>
            </div>
          )}
        </section>

        <aside className="rounded-lg border border-neutral-200 bg-white p-4 shadow-card sm:p-5">
          <h2 className="text-sm font-semibold text-neutral-950">
            Next steps
          </h2>
          <ol className="mt-4 space-y-4 text-sm text-neutral-600">
            {[
              "Upload and scan the PDF.",
              "Place signature, date, and text fields.",
              "Add recipients and send for signing.",
            ].map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-white">
                  {index + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <div className="mt-5 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs leading-5 text-neutral-600">
            Files are hashed before the draft is created, and the editor opens
            automatically after upload.
          </div>
        </aside>
      </div>

      <AIPrefillModal
        open={prefillModalOpen}
        onClose={() => setPrefillModalOpen(false)}
        onApply={(result: AIPrefillApplyResult) => {
          if (result.title?.trim()) {
            setDocumentTitle(result.title.trim());
          }
          const valid = result.recipients.filter((r) =>
            isValidEmail(r.email),
          );
          queuedRecipientsRef.current = valid.map((r) => ({
            name: r.name.trim(),
            email: r.email.trim(),
            phone: r.phone?.trim() ? r.phone.trim() : undefined,
          }));
          if (valid.length > 0) {
            setPrefillSummary(
              `Will add ${valid.length} signer${valid.length === 1 ? "" : "s"} after upload.`,
            );
          } else {
            setPrefillSummary(null);
          }
        }}
      />
    </main>
  );
}
