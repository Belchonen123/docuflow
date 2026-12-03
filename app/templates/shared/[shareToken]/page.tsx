"use client";

import { ApplyFromTemplateDialog } from "@/app/components/ApplyFromTemplateDialog";
import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import { useToast } from "@/app/components/ToastProvider";
import { api } from "@/convex/_generated/api";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";

const ROLE_RING = [
  "border-blue-500/70 bg-blue-500/15",
  "border-amber-500/70 bg-amber-500/15",
  "border-emerald-500/70 bg-emerald-500/15",
  "border-violet-500/70 bg-violet-500/15",
  "border-rose-500/70 bg-rose-500/15",
];

export default function SharedTemplatePage() {
  const params = useParams();
  const toast = useToast();
  const rawToken =
    typeof params.shareToken === "string"
      ? decodeURIComponent(params.shareToken)
      : "";
  const token = rawToken.trim();

  const data = useQuery(
    api.templates.getTemplateByShareToken,
    token ? { token } : "skip",
  );

  const saveSharedTemplateToLibrary = useMutation(
    api.templates.saveSharedTemplateToLibrary,
  );

  const [applyOpen, setApplyOpen] = useState(false);

  const roleClass = useMemo(() => {
    const map = new Map<string, string>();
    if (!data) return map;
    data.roles.forEach((r, i) => {
      map.set(r, ROLE_RING[i % ROLE_RING.length]!);
    });
    return map;
  }, [data]);

  if (!token) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center text-sm text-neutral-600 dark:text-zinc-400">
        Missing share link.
      </main>
    );
  }

  if (data === undefined) {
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
          This shared template is not available (link disabled or revoked).
        </p>
        <Link href="/" className="mt-6 inline-block text-blue-600 hover:underline">
          Back home
        </Link>
      </main>
    );
  }

  const pdfUrl = data.pdfUrl;

  const saveCopy = async () => {
    const suggestion = `${data.name} (copy)`;
    const name = window.prompt("Name in your library", suggestion);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.warning("Enter a name.");
      return;
    }
    try {
      await saveSharedTemplateToLibrary({
        shareToken: token,
        newName: trimmed,
      });
      toast.success("Saved to your templates.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save.");
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="mb-8">
        <p className="text-xs uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
          Shared template
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 dark:text-zinc-100">
          {data.name}
        </h1>
        {data.description?.trim() ? (
          <p className="mt-3 text-sm text-neutral-600 dark:text-zinc-400">
            {data.description.trim()}
          </p>
        ) : null}
        <p className="mt-3 text-sm text-neutral-500 dark:text-zinc-500">
          {data.pageCount} page{data.pageCount === 1 ? "" : "s"}
          {data.category?.trim() ? ` · ${data.category.trim()}` : ""}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-neutral-200 pb-8 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => {
            setApplyOpen(true);
          }}
          className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Use this template
        </button>
        <button
          type="button"
          onClick={() => void saveCopy()}
          className="rounded-lg border border-neutral-300 px-5 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-900"
        >
          Save to my templates
        </button>
        <Link
          href="/templates"
          className="rounded-lg px-5 py-2 text-sm font-medium text-blue-600 hover:underline"
        >
          Your templates
        </Link>
      </div>

      <section className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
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
              <p className="text-sm text-neutral-600">PDF unavailable.</p>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          {data.thumbnailUrl ? (
            <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-neutral-200 dark:border-zinc-800">
              <Image
                src={data.thumbnailUrl}
                alt=""
                fill
                className="object-cover object-top"
                sizes="300px"
                unoptimized
              />
            </div>
          ) : null}
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Fields
            </h3>
            <ul className="mt-2 space-y-1 text-xs text-neutral-600 dark:text-zinc-400">
              {data.fieldDefinitions.map((f, i) => (
                <li key={i}>
                  {f.label} · {f.role} · page {f.page}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </section>

      <ApplyFromTemplateDialog
        template={
          applyOpen
            ? {
                _id: data.templateId,
                name: data.name,
                roles: data.roles,
              }
            : null
        }
        shareToken={token}
        onClose={() => setApplyOpen(false)}
      />
    </main>
  );
}
