"use client";

import { useToast } from "@/app/components/ToastProvider";
import { computeBufferHash } from "@/app/lib/hash";
import { getPageCount } from "@/app/lib/pdf";
import { extractTextFromPdfBuffer } from "@/app/lib/pdfText";
import { generateAccessToken } from "@/app/lib/token";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export type ApplyTemplateInput = Pick<
  Doc<"templates">,
  "_id" | "name" | "roles"
>;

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

function friendlyConvexError(message: string): string {
  const key = message.trim();
  const map: Record<string, string> = {
    template_not_found: "Template was not found or you don't have access.",
    storage_required: "Upload a PDF or choose to reuse the template PDF.",
    document_hash_required:
      "Missing document fingerprint — try uploading again.",
    page_count_required: "Could not read page count from the PDF.",
    duplicate_role: "Each role must match exactly one signer.",
    missing_recipient_for_role:
      "Provide a signer for each role listed on the template.",
    recipient_count_mismatch: "Signer count does not match this template.",
  };
  return map[key] ?? message;
}

type Props = {
  template: ApplyTemplateInput | null;
  /** When set, creates via shared-link mutation instead of owner template id. */
  shareToken?: string | null;
  onClose: () => void;
};

export function ApplyFromTemplateDialog({
  template,
  shareToken,
  onClose,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const createFromTemplate = useMutation(api.documents.createFromTemplate);
  const createFromSharedTemplate = useMutation(
    api.documents.createFromSharedTemplate,
  );

  const [docTitle, setDocTitle] = useState("");
  const [originalFilename, setOriginalFilename] = useState("document.pdf");
  const [useTemplatePdf, setUseTemplatePdf] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [signerRows, setSignerRows] = useState<
    Array<{ name: string; email: string; phone: string }>
  >([]);
  const [applyBusy, setApplyBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  useEffect(() => {
    if (!template) return;
    setDocTitle(template.name);
    setOriginalFilename(`${template.name.replace(/\s+/g, "_")}.pdf`);
    setUseTemplatePdf(true);
    setFile(null);
    setSignerRows(
      template.roles.map(() => ({ name: "", email: "", phone: "" })),
    );
  }, [template]);

  const submitApply = async () => {
    if (!template) return;
    const title = docTitle.trim();
    if (!title) {
      toast.warning("Enter a document title.");
      return;
    }
    const fn = originalFilename.trim() || "document.pdf";
    for (let i = 0; i < signerRows.length; i++) {
      const row = signerRows[i];
      if (!row.name.trim()) {
        toast.warning(`Enter a name for ${template.roles[i]}.`);
        return;
      }
      if (!isValidEmail(row.email)) {
        toast.warning(`Enter a valid email for ${template.roles[i]}.`);
        return;
      }
    }

    setApplyBusy(true);

    try {
      let storageId: Id<"_storage"> | undefined;
      let documentHash: string | undefined;
      let pageCount: number | undefined;
      let extractedFullText: string | undefined;
      let extractedPageTexts: string[] | undefined;

      if (useTemplatePdf) {
        storageId = undefined;
      } else {
        if (!file) {
          toast.warning("Choose a PDF file.");
          setApplyBusy(false);
          return;
        }
        const buf = await file.arrayBuffer();
        documentHash = await computeBufferHash(buf);
        const extracted = await extractTextFromPdfBuffer(buf);
        extractedFullText = extracted.text;
        extractedPageTexts = extracted.pageTexts;
        pageCount = await getPageCount(buf);
        const uploadUrl = await generateUploadUrl();
        const up = await uploadFileWithProgress(uploadUrl, file, setUploadProgress);
        storageId = up.storageId as Id<"_storage">;
      }

      const recipients = template.roles.map((role, i) => ({
        name: signerRows[i].name.trim(),
        email: signerRows[i].email.trim(),
        phone: signerRows[i].phone.trim() || undefined,
        role,
        accessToken: generateAccessToken(),
      }));

      const payload = {
        title,
        originalFilename: fn,
        useTemplatePdf,
        storageId,
        documentHash,
        pageCount,
        extractedFullText,
        extractedPageTexts,
        recipients,
      };

      const tok = shareToken?.trim();
      const documentId =
        tok && tok.length > 0
          ? await createFromSharedTemplate({
              shareToken: tok,
              ...payload,
            })
          : await createFromTemplate({
              templateId: template._id,
              ...payload,
            });

      onClose();
      router.push(`/editor/${documentId}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(friendlyConvexError(msg));
    } finally {
      setApplyBusy(false);
    }
  };

  if (!template) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="presentation"
      onClick={() => !applyBusy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-zinc-700 dark:bg-zinc-950"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-neutral-900 dark:text-zinc-100">
          Start from “{template.name}”
        </h2>
        <p className="mt-1 text-sm text-neutral-600 dark:text-zinc-400">
          Assign signers to each role. Fields from the template will be placed
          automatically.
        </p>

        <label className="mt-4 block">
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Document title
          </span>
          <input
            type="text"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            disabled={applyBusy}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </label>

        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Original filename
          </span>
          <input
            type="text"
            value={originalFilename}
            onChange={(e) => setOriginalFilename(e.target.value)}
            disabled={applyBusy}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </label>

        <fieldset className="mt-4 space-y-2">
          <legend className="text-sm font-medium text-neutral-700 dark:text-zinc-300">
            PDF source
          </legend>
          <label className="flex cursor-pointer items-center gap-2 text-sm dark:text-zinc-300">
            <input
              type="radio"
              name="pdfsrc"
              checked={useTemplatePdf}
              onChange={() => setUseTemplatePdf(true)}
              disabled={applyBusy}
            />
            Use template PDF (same file as when the template was saved)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm dark:text-zinc-300">
            <input
              type="radio"
              name="pdfsrc"
              checked={!useTemplatePdf}
              onChange={() => setUseTemplatePdf(false)}
              disabled={applyBusy}
            />
            Upload a different PDF (same layout recommended)
          </label>
        </fieldset>

        {!useTemplatePdf ? (
          <div className="mt-3">
            <input
              type="file"
              accept="application/pdf"
              disabled={applyBusy}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
            {applyBusy && !useTemplatePdf ? (
              <p className="mt-2 text-xs text-neutral-500">
                Uploading… {uploadProgress}%
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-6 space-y-4 border-t border-neutral-100 pt-4 dark:border-zinc-800">
          <p className="text-sm font-medium text-neutral-800 dark:text-zinc-200">
            Signers
          </p>
          {template.roles.map((role, i) => (
            <div
              key={`${role}-${i}`}
              className="rounded-lg border border-neutral-100 bg-neutral-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
                {role}
              </p>
              <input
                type="text"
                placeholder="Full name"
                value={signerRows[i]?.name ?? ""}
                onChange={(e) =>
                  setSignerRows((prev) => {
                    const next = [...prev];
                    next[i] = {
                      ...next[i],
                      name: e.target.value,
                    };
                    return next;
                  })
                }
                disabled={applyBusy}
                className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <input
                type="email"
                placeholder="Email"
                value={signerRows[i]?.email ?? ""}
                onChange={(e) =>
                  setSignerRows((prev) => {
                    const next = [...prev];
                    next[i] = {
                      ...next[i],
                      email: e.target.value,
                    };
                    return next;
                  })
                }
                disabled={applyBusy}
                className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={signerRows[i]?.phone ?? ""}
                onChange={(e) =>
                  setSignerRows((prev) => {
                    const next = [...prev];
                    next[i] = {
                      ...next[i],
                      phone: e.target.value,
                    };
                    return next;
                  })
                }
                disabled={applyBusy}
                className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          ))}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={applyBusy}
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={applyBusy}
            onClick={() => void submitApply()}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {applyBusy ? "Creating…" : "Create draft"}
          </button>
        </div>
      </div>
    </div>
  );
}
