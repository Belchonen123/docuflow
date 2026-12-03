"use client";

import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import { useToast } from "@/app/components/ToastProvider";
import { UploadDropzone } from "@/app/components/UploadDropzone";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import { computeBufferHash } from "@/app/lib/hash";
import { getPageCount } from "@/app/lib/pdf";
import { extractTextFromPdfBuffer } from "@/app/lib/pdfText";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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


const TEMPLATE_BANNER_KEY = "SHOW_TEMPLATE_SAVE_BANNER_FOR";

export default function NewTemplatePage() {
  const router = useRouter();
  const toast = useToast();
  const viewer = useQuery(api.viewer.viewer);

  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const createDoc = useMutation(api.documents.createDocument);

  const [documentTitle, setDocumentTitle] = useState("");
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

        try {
          sessionStorage.setItem(TEMPLATE_BANNER_KEY, documentId);
        } catch {
          // ignore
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

  if (viewer === undefined) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/templates"
          className="text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          ← Templates
        </Link>
      </div>

      <p className="text-sm text-neutral-500">
        {creatorDisplayLabel(viewer?.email)}
      </p>

      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900">
        New template
      </h1>
      <p className="mt-2 text-sm text-neutral-600">
        Upload a PDF, add recipients and place fields in the editor, then choose{" "}
        <strong>Save as template</strong>.
      </p>

      <label className="mt-8 block">
        <span className="mb-2 block text-sm font-medium text-neutral-700">
          Working title
        </span>
        <input
          type="text"
          value={documentTitle}
          onChange={(e) => setDocumentTitle(e.target.value)}
          placeholder="e.g. Lease template"
          disabled={busy}
          className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none ring-blue-600 placeholder:text-neutral-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60"
        />
      </label>

      <div className="mt-8">
        {!previewUrl ? (
          <UploadDropzone onFile={handleFile} />
        ) : (
          <div className="space-y-6">
            {busy ? (
              <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-neutral-700">
                  Uploading… {progress}%
                </p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-[width] duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            ) : null}

            <section className="rounded-xl border border-neutral-200 bg-neutral-100/60 p-4">
              <h2 className="mb-4 text-sm font-semibold text-neutral-800">
                Preview
              </h2>
              <PDFViewer fileUrl={previewUrl} />
            </section>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (previewUrl) URL.revokeObjectURL(previewUrl);
                setPreviewUrl(null);
                stagedFileRef.current = null;
                setProgress(0);
              }}
              className="text-sm font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50"
            >
              Choose a different file
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
