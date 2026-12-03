"use client";

import { formatRelativeTime } from "@/app/lib/formatRelativeTime";
import type { Doc } from "@/convex/_generated/dataModel";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";

export type TemplateListRow = Doc<"templates"> & {
  thumbnailUrl: string | null;
};

type Props = {
  template: TemplateListRow;
  useHref: string;
  onDuplicate: () => void;
  onShare: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
};

function CategoryPlaceholder({ category }: { category?: string }) {
  const letter = category?.trim().charAt(0).toUpperCase() ?? "T";
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-neutral-100 to-neutral-200 text-neutral-500 dark:from-zinc-800 dark:to-zinc-900 dark:text-zinc-400">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="h-12 w-12 opacity-80"
        aria-hidden
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 18H18a2.25 2.25 0 0 0 2.25-2.25V7.757c0-1.108-.806-2.057-1.907-2.185a48.507 48.507 0 0 0-11.186 0C6.042 4.598 5.25 5.547 5.25 6.653V18a2.25 2.25 0 0 0 2.25 2.25H14"
        />
      </svg>
      <span className="rounded-full bg-white/80 px-3 py-0.5 text-lg font-semibold text-neutral-700 shadow-sm dark:bg-zinc-950/80 dark:text-zinc-200">
        {letter}
      </span>
    </div>
  );
}

export function TemplateCard({
  template,
  useHref,
  onDuplicate,
  onShare,
  onDelete,
  onToggleFavorite,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const starred = template.isFavorite === true;

  return (
    <article className="group relative flex w-full flex-col rounded-2xl border border-neutral-200 bg-white shadow-sm transition hover:border-neutral-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950">
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-t-2xl bg-neutral-100 dark:bg-zinc-900">
        {template.thumbnailUrl ? (
          <Image
            src={template.thumbnailUrl}
            alt=""
            fill
            className="object-cover object-top"
            sizes="(max-width: 768px) 100vw, 33vw"
            unoptimized
          />
        ) : (
          <CategoryPlaceholder category={template.category} />
        )}
        <button
          type="button"
          aria-label={starred ? "Remove favorite" : "Mark favorite"}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleFavorite();
          }}
          className="absolute right-2 top-2 z-10 rounded-full bg-black/35 p-1.5 text-white backdrop-blur-sm hover:bg-black/50"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill={starred ? "currentColor" : "none"}
            stroke="currentColor"
            className="h-5 w-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 0 0 .95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 0 0-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 0 0-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 0 0-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 0 0 .951-.69l1.519-4.674Z"
            />
          </svg>
        </button>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={`/templates/${template._id}`}
            className="min-w-0 flex-1 font-semibold leading-snug text-neutral-900 hover:text-blue-700 dark:text-zinc-100 dark:hover:text-blue-400"
          >
            {template.name}
          </Link>
          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="Template actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="rounded-lg p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-5 w-5"
              >
                <path d="M12 16a2 2 0 1 1-.001 3.999A2 2 0 0 1 12 16Zm0-7a2 2 0 1 1-.001 3.999A2 2 0 0 1 12 9Zm0-7a2 2 0 1 1-.001 3.999A2 2 0 0 1 12 2Z" />
              </svg>
            </button>
            {menuOpen ? (
              <>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="fixed inset-0 z-40 bg-black/30 md:hidden"
                  onClick={closeMenu}
                />
                <div className="fixed inset-x-0 bottom-0 z-50 flex max-h-[55vh] flex-col rounded-t-2xl border border-neutral-200 bg-white p-3 pb-6 pt-4 shadow-2xl dark:border-zinc-700 dark:bg-zinc-950 md:absolute md:inset-auto md:right-0 md:top-full md:mt-1 md:max-h-none md:w-52 md:rounded-xl md:p-1 md:shadow-lg">
                  <MenuBtn
                    label="Use template"
                    href={useHref}
                    onNavigate={closeMenu}
                    primary
                  />
                  <MenuBtn
                    label="Edit"
                    href={`/templates/${template._id}`}
                    onNavigate={closeMenu}
                  />
                  <MenuBtn
                    label="Duplicate"
                    onClick={() => {
                      onDuplicate();
                      closeMenu();
                    }}
                  />
                  <MenuBtn
                    label="Share"
                    onClick={() => {
                      onShare();
                      closeMenu();
                    }}
                  />
                  <MenuBtn
                    label="Delete"
                    danger
                    onClick={() => {
                      onDelete();
                      closeMenu();
                    }}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {template.category?.trim() ? (
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700 dark:bg-zinc-800 dark:text-zinc-300">
              {template.category.trim()}
            </span>
          ) : (
            <span className="rounded-full bg-neutral-50 px-2 py-0.5 text-neutral-400 dark:bg-zinc-900 dark:text-zinc-600">
              Uncategorized
            </span>
          )}
          <span className="text-neutral-500 dark:text-zinc-500">
            {template.pageCount} page{template.pageCount === 1 ? "" : "s"}
          </span>
        </div>
        <p className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
          Used {template.usageCount} time
          {template.usageCount === 1 ? "" : "s"}
        </p>
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-500">
          Last used {formatRelativeTime(template.lastUsedAt)}
        </p>
      </div>
    </article>
  );
}

function MenuBtn({
  label,
  onClick,
  href,
  onNavigate,
  primary,
  danger,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  onNavigate?: () => void;
  primary?: boolean;
  danger?: boolean;
}) {
  const cls = danger
    ? "block w-full rounded-lg px-3 py-3 text-left text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 md:py-2"
    : primary
      ? "block w-full rounded-lg px-3 py-3 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40 md:py-2"
      : "block w-full rounded-lg px-3 py-3 text-left text-sm text-neutral-800 hover:bg-neutral-50 dark:text-zinc-200 dark:hover:bg-zinc-800 md:py-2";

  if (href) {
    return (
      <Link href={href} className={cls} onClick={onNavigate}>
        {label}
      </Link>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick}>
      {label}
    </button>
  );
}
