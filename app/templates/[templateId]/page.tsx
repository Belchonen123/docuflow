"use client";

import { ShareTemplateModal } from "@/app/components/ShareTemplateModal";
import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import {
  TemplateVariablesEditor,
  type TemplateVariableDraft,
} from "@/app/components/TemplateVariablesEditor";
import { formatRelativeTime } from "@/app/lib/formatRelativeTime";
import { useToast } from "@/app/components/ToastProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

const ROLE_RING = [
  "border-blue-500/70 bg-blue-500/15",
  "border-amber-500/70 bg-amber-500/15",
  "border-emerald-500/70 bg-emerald-500/15",
  "border-violet-500/70 bg-violet-500/15",
  "border-rose-500/70 bg-rose-500/15",
];

export default function TemplateDetailPage() {
  const params = useParams();
  const router = useRouter();
  const toast = useToast();
  const raw = params.templateId;
  const templateId =
    typeof raw === "string" ? (raw as Id<"templates">) : null;

  const data = useQuery(
    api.templates.getTemplate,
    templateId ? { templateId } : "skip",
  );
  const categories = useQuery(api.templates.listTemplateCategories, {});
  const usageRows = useQuery(
    api.templates.listDocumentsUsingTemplate,
    templateId ? { templateId } : "skip",
  );

  const updateTemplate = useMutation(api.templates.updateTemplate);
  const updateTemplateVariables = useMutation(api.templates.updateTemplateVariables);
  const removeTemplate = useMutation(api.templates.deleteTemplate);
  const duplicateTemplate = useMutation(api.templates.duplicateTemplate);

  const [shareOpen, setShareOpen] = useState(false);

  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editCat, setEditCat] = useState("");
  const [metaBusy, setMetaBusy] = useState(false);
  const [editVariables, setEditVariables] = useState<TemplateVariableDraft[]>(
    [],
  );
  const [varsBusy, setVarsBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEditName(data.name);
    setEditDesc(data.description ?? "");
    setEditCat(data.category ?? "");
    setEditVariables(data.variables ?? []);
  }, [data]);

  const roleClass = useMemo(() => {
    const map = new Map<string, string>();
    if (!data) return map;
    data.roles.forEach((r, i) => {
      map.set(r, ROLE_RING[i % ROLE_RING.length]!);
    });
    return map;
  }, [data]);

  if (!templateId) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Invalid template link.
      </div>
    );
  }

  if (data === undefined || usageRows === undefined) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  if (data === null) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-neutral-600 dark:text-zinc-400">
          Template not found or you do not have access.
        </p>
        <Link
          href="/templates"
          className="mt-6 inline-block text-blue-600 hover:underline"
        >
          ← Back to templates
        </Link>
      </main>
    );
  }

  const pdfUrl = data.pdfUrl;
  const datalistId = "template-detail-categories";

  const saveVariables = async () => {
    const keys = editVariables.map((v) => v.key.trim()).filter(Boolean);
    if (new Set(keys).size !== keys.length) {
      toast.warning("Each variable needs a unique key.");
      return;
    }
    setVarsBusy(true);
    try {
      await updateTemplateVariables({
        templateId,
        variables: editVariables,
      });
      toast.success("Variables saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save variables.");
    } finally {
      setVarsBusy(false);
    }
  };

  const saveMeta = async () => {
    const name = editName.trim();
    if (!name) {
      toast.warning("Name is required.");
      return;
    }
    setMetaBusy(true);
    try {
      await updateTemplate({
        templateId,
        name,
        description: editDesc.trim(),
        category: editCat.trim() ? editCat.trim() : null,
      });
      toast.success("Saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setMetaBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (
      !window.confirm(`Delete template “${data.name}”? This cannot be undone.`)
    ) {
      return;
    }
    try {
      await removeTemplate({ templateId });
      toast.success("Deleted.");
      router.push("/templates");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete.");
    }
  };

  const duplicate = async () => {
    const suggestion = `${data.name} copy`;
    const name = window.prompt("Name for the duplicate", suggestion);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.warning("Enter a name.");
      return;
    }
    try {
      await duplicateTemplate({ templateId, newName: trimmed });
      toast.success("Duplicated.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Duplicate failed.");
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="mb-8 flex flex-col gap-4 border-b border-neutral-200 pb-8 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/templates"
            className="text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
          >
            ← Templates
          </Link>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-zinc-100">
            {data.name}
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-zinc-400">
            {data.pageCount} page{data.pageCount === 1 ? "" : "s"} · Used{" "}
            {data.usageCount} time{data.usageCount === 1 ? "" : "s"} · Last{" "}
            {formatRelativeTime(data.lastUsedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/templates/${templateId}/edit`}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            Edit template
          </Link>
          <Link
            href={`/templates/${templateId}/use`}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Use template
          </Link>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            Share
          </button>
          <button
            type="button"
            onClick={() => void duplicate()}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            Save as new template
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            Delete
          </button>
        </div>
      </div>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
            Preview
          </h2>
          <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            {pdfUrl ? (
              <PDFViewer
                fileUrl={pdfUrl}
                pageCountHint={data.pageCount}
                hidePageLabels
                renderPageOverlay={(pageNumber) => (
                  <div className="relative h-full w-full">
                    {data.fieldDefinitions
                      .filter((f) => f.page === pageNumber)
                      .map((f, idx) => (
                        <div
                          key={`${f.role}-${idx}`}
                          title={`${f.label} (${f.role})`}
                          className={`pointer-events-none absolute rounded border-2 ${roleClass.get(f.role) ?? "border-neutral-400/80 bg-neutral-400/10"}`}
                          style={{
                            left: `${f.x}%`,
                            top: `${f.y}%`,
                            width: `${f.width}%`,
                            height: `${f.height}%`,
                          }}
                        />
                      ))}
                  </div>
                )}
              />
            ) : (
              <p className="text-sm text-neutral-600 dark:text-zinc-400">
                PDF preview unavailable.
              </p>
            )}
          </div>
        </div>

        <aside className="space-y-6">
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            {data.thumbnailUrl ? (
              <div className="relative aspect-[3/4] w-full">
                <Image
                  src={data.thumbnailUrl}
                  alt=""
                  fill
                  className="object-cover object-top"
                  sizes="280px"
                  unoptimized
                />
              </div>
            ) : null}
            <div className="space-y-3 p-4">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
                Details
              </h3>
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Name
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={metaBusy}
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Description
                <textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  disabled={metaBusy}
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Category
                <input
                  value={editCat}
                  onChange={(e) => setEditCat(e.target.value)}
                  disabled={metaBusy}
                  list={datalistId}
                  placeholder="Type new or pick existing…"
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
                <datalist id={datalistId}>
                  {(categories ?? []).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
              <button
                type="button"
                disabled={metaBusy}
                onClick={() => void saveMeta()}
                className="w-full rounded-lg bg-neutral-900 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                {metaBusy ? "Saving…" : "Save details"}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Variables
            </h3>
            <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
              Define placeholders for the “Use template” flow. Changes apply to
              new documents only.
            </p>
            <div className="mt-4">
              <TemplateVariablesEditor
                variables={editVariables}
                onChange={setEditVariables}
                disabled={varsBusy}
              />
            </div>
            <button
              type="button"
              disabled={varsBusy}
              onClick={() => void saveVariables()}
              className="mt-4 w-full rounded-lg border border-neutral-300 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              {varsBusy ? "Saving…" : "Save variables"}
            </button>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Recent documents
            </h3>
            <ul className="mt-3 space-y-2">
              {usageRows.length === 0 ? (
                <li className="text-sm text-neutral-500 dark:text-zinc-500">
                  No drafts yet from this template.
                </li>
              ) : (
                usageRows.map((row) => (
                  <li key={row._id}>
                    <Link
                      href={`/editor/${row._id}`}
                      className="flex flex-col rounded-lg border border-neutral-100 px-3 py-2 text-sm hover:bg-neutral-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                    >
                      <span className="font-medium text-neutral-900 dark:text-zinc-100">
                        {row.title}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-zinc-500">
                        {row.status} ·{" "}
                        {formatRelativeTime(row._creationTime)}
                      </span>
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Fields
            </h3>
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-neutral-600 dark:text-zinc-400">
              {data.fieldDefinitions.map((f, i) => (
                <li key={i}>
                  {f.label} · {f.role} · page {f.page}
                </li>
              ))}
            </ul>
          </div>

          <Link
            href={`/templates`}
            className="block text-center text-sm text-blue-600 hover:underline"
          >
            Edit fields in editor (save as template from draft)
          </Link>
        </aside>
      </section>

      <ShareTemplateModal
        open={shareOpen}
        templateId={shareOpen ? templateId : null}
        onClose={() => setShareOpen(false)}
      />

    </main>
  );
}
