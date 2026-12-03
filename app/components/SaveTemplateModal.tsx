"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Modal } from "@/app/components/ui/Modal";
import { renderFirstPageToPngBlob } from "@/app/lib/templateThumbnail";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useConvex, useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Props = {
  open: boolean;
  onClose: () => void;
  documentId: Id<"documents">;
  defaultTitle: string;
};

async function postBlobToUploadUrl(
  uploadUrl: string,
  blob: Blob,
): Promise<string> {
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": blob.type || "image/png" },
    body: blob,
  });
  if (!res.ok) {
    throw new Error("Upload failed");
  }
  const body = (await res.json()) as { storageId?: string };
  if (!body.storageId) {
    throw new Error("Missing storage id");
  }
  return body.storageId;
}

export function SaveTemplateModal({
  open,
  onClose,
  documentId,
  defaultTitle,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const convex = useConvex();
  const createTemplate = useMutation(api.templates.createTemplateFromDocument);
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const setTemplateThumbnail = useMutation(api.templates.setTemplateThumbnail);

  const categories = useQuery(
    api.templates.listTemplateCategories,
    open ? {} : "skip",
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [autoDetectVariables, setAutoDetectVariables] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setName(defaultTitle.trim() || "Untitled template");
    setDescription("");
    setCategory("");
    setAutoDetectVariables(true);
  }, [open, defaultTitle]);

  const submit = useCallback(async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.warning("Template name is required.");
      return;
    }

    const cat = category.trim();

    setBusy(true);
    try {
      const templateId = await createTemplate({
        documentId,
        name: trimmedName,
        description: description.trim() || undefined,
        ...(cat ? { category: cat } : {}),
        autoDetectVariables,
      });
      onClose();

      void (async () => {
        try {
          const pdfUrl = await convex.query(api.documents.getDocumentPdfUrl, {
            documentId,
          });
          if (!pdfUrl) return;
          const buf = await fetch(pdfUrl).then((r) => r.arrayBuffer());
          const png = await renderFirstPageToPngBlob(buf);
          if (!png) return;
          const uploadUrl = await generateUploadUrl();
          const storageId = await postBlobToUploadUrl(uploadUrl, png);
          await setTemplateThumbnail({
            templateId,
            thumbnailStorageId: storageId as Id<"_storage">,
          });
        } catch {
          // best-effort thumbnail
        }
      })();

      router.push(`/templates/${templateId}`);
    } catch (e) {
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Could not save template.",
      );
    } finally {
      setBusy(false);
    }
  }, [
    autoDetectVariables,
    category,
    convex,
    createTemplate,
    description,
    documentId,
    generateUploadUrl,
    name,
    onClose,
    router,
    setTemplateThumbnail,
    toast,
  ]);

  const datalistId = "save-template-category-options";

  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="save-template-title"
      closeOnOverlayClick={!busy}
      panelClassName="max-w-lg overflow-y-auto p-6 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <h2
        id="save-template-title"
        className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-zinc-100"
      >
        Save as template
      </h2>
      <p className="mt-1 text-sm leading-snug text-neutral-600 dark:text-zinc-400">
        Recipient names and field values are not saved — only field placement and
        types. Roles are labeled automatically for reuse.
      </p>

      <div className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Template name *
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            placeholder="Commercial lease — dual signers"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Description (optional)
          </span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={busy}
            rows={2}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            placeholder="Short note for your team…"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Category (optional)
          </span>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={busy}
            list={datalistId}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            placeholder="Choose existing or type a new category…"
          />
          <datalist id={datalistId}>
            {(categories ?? []).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
            Suggestions come from categories you have used before.
          </p>
        </label>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3 dark:border-zinc-700 dark:bg-zinc-900/60">
          <input
            type="checkbox"
            className="mt-0.5 rounded border-neutral-300 dark:border-zinc-600"
            checked={autoDetectVariables}
            disabled={busy}
            onChange={(e) => setAutoDetectVariables(e.target.checked)}
          />
          <span>
            <span className="block text-sm font-medium text-neutral-800 dark:text-zinc-200">
              Auto-detect variables (uses AI)
            </span>
            <span className="mt-0.5 block text-xs text-neutral-500 dark:text-zinc-500">
              Suggests placeholders from document text. You can edit them on the
              template detail or field editor pages.
            </span>
          </span>
        </label>
      </div>

      <div className="mt-6 flex justify-end gap-2 border-t border-neutral-100 pt-4 dark:border-zinc-700">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onClose}
          className="dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 focus-visible:ring-emerald-500"
          loading={busy}
          disabled={busy}
          onClick={() => void submit()}
        >
          Save template
        </Button>
      </div>
    </Modal>
  );
}
