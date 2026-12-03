"use client";

import { useMemo, useState } from "react";
import { wrapLegalTermsInPageText } from "@/app/lib/wrapLegalTerms";

type Props = {
  extractedPageTexts?: string[];
  summaryFallback?: string;
};

/** Plain-text preview with glossary tooltips (first occurrence per term per page). */
export function DocumentLegalPreview({
  extractedPageTexts,
  summaryFallback,
}: Props) {
  const [open, setOpen] = useState(false);

  const pages = useMemo(() => {
    if (extractedPageTexts?.length) return extractedPageTexts;
    if (summaryFallback?.trim()) return [summaryFallback.trim()];
    return [];
  }, [extractedPageTexts, summaryFallback]);

  if (pages.length === 0) return null;

  return (
    <section className="mb-6 rounded-xl border border-neutral-200 bg-white">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Document text preview
        <span className="text-neutral-400">{open ? "▾" : "▸"}</span>
      </button>
      {open ? (
        <div className="max-h-48 overflow-y-auto border-t border-neutral-100 px-4 py-3 text-xs leading-relaxed text-neutral-800">
          {pages.map((t, i) => (
            <div key={i} className={i > 0 ? "mt-4 border-t border-neutral-100 pt-4" : ""}>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                Page {i + 1}
              </p>
              <p className="whitespace-pre-wrap">
                {wrapLegalTermsInPageText(t)}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
