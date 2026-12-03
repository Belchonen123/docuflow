"use client";

import { cn } from "@/app/lib/cn";
import {
  clauseSnippetForRewrite,
  type MergedRiskItem,
  mergedRiskItems,
} from "@/app/lib/riskAnalysis";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useMemo } from "react";

function stableReactKey(item: MergedRiskItem, index: number): string {
  return `${index}-${item.clauseTitle.slice(0, 80)}`;
}

function severityOrder(s: MergedRiskItem["severity"]): number {
  switch (s) {
    case "high":
      return 0;
    case "medium":
      return 1;
    default:
      return 2;
  }
}

function pdfPageForRisk(item: MergedRiskItem, pageCount: number): number {
  if (item.location) {
    const p = Math.floor(item.location.page) + 1;
    return Math.min(Math.max(1, p), Math.max(1, pageCount));
  }
  return 1;
}

type Props = {
  documentId: Id<"documents">;
  document: Doc<"documents">;
  reviewedTitles: Set<string>;
  onReviewedTitlesChange: (next: Set<string>) => void;
  onNavigateToRisk: (clauseTitle: string, pdfPage: number) => void;
  onSuggestRewrite: (args: {
    sourceText: string;
    instruction: string;
    clauseTitle: string;
  }) => void;
  className?: string;
};

export function RiskPanel({
  documentId,
  document,
  reviewedTitles,
  onReviewedTitlesChange,
  onNavigateToRisk,
  onSuggestRewrite,
  className,
}: Props) {
  const dismissMut = useMutation(api.documents.dismissRiskClause);

  const pageCount = document.pageCount ?? 1;
  const dismissed = document.dismissedRiskClauses ?? [];

  const rows = useMemo(() => {
    const merged = mergedRiskItems(document.aiAnalysis).filter(
      (r) => !dismissed.includes(r.clauseTitle.trim()),
    );
    const sorted = [...merged].sort((a, b) => {
      const d = severityOrder(a.severity) - severityOrder(b.severity);
      if (d !== 0) return d;
      return a.clauseTitle.localeCompare(b.clauseTitle);
    });
    return sorted.map((item, index) => ({
      item,
      index,
      key: stableReactKey(item, index),
    }));
  }, [document.aiAnalysis, dismissed]);

  const canEdit = document.status === "draft";

  const markReviewed = (title: string) => {
    const t = title.trim();
    if (!t) return;
    const next = new Set(reviewedTitles);
    next.add(t);
    onReviewedTitlesChange(next);
  };

  const dismiss = async (clauseTitle: string) => {
    try {
      await dismissMut({
        documentId,
        clauseTitle: clauseTitle.trim(),
      });
    } catch {
      /* surfaced by Convex */
    }
  };

  const grouped = useMemo(() => {
    return {
      high: rows.filter((r) => r.item.severity === "high"),
      med: rows.filter((r) => r.item.severity === "medium"),
      low: rows.filter((r) => r.item.severity === "low"),
    };
  }, [rows]);

  const extracted = document.extractedFullText ?? "";

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-3 border-b border-neutral-200 bg-gradient-to-b from-rose-50/60 to-white px-4 py-3 dark:from-rose-950/25 dark:to-zinc-950",
        className,
      )}
    >
      <div>
        <h3 className="text-sm font-semibold text-rose-950 dark:text-rose-100">
          Contract risks
        </h3>
        <p className="mt-1 text-[11px] text-neutral-600 dark:text-zinc-400">
          Flagged clauses may favor one side, omit protections, or carry unusual
          obligations. Review severity and suggested fixes; overlays appear on
          the PDF when coordinates are available.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-zinc-400">
          No clause risks recorded yet. Analysis runs after upload when text is
          extracted.
        </p>
      ) : (
        <div className="flex max-h-[min(70vh,560px)] flex-col gap-4 overflow-y-auto pr-1">
          {grouped.high.length > 0 ? (
            <RiskGroup
              label="High"
              accent="border-red-200 bg-red-50/80 dark:border-red-900 dark:bg-red-950/30"
              rows={grouped.high}
              reviewedTitles={reviewedTitles}
              canEdit={canEdit}
              extracted={extracted}
              pageCount={pageCount}
              onNavigate={onNavigateToRisk}
              onReviewed={markReviewed}
              onDismiss={dismiss}
              onRewrite={onSuggestRewrite}
            />
          ) : null}
          {grouped.med.length > 0 ? (
            <RiskGroup
              label="Medium"
              accent="border-amber-200 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/25"
              rows={grouped.med}
              reviewedTitles={reviewedTitles}
              canEdit={canEdit}
              extracted={extracted}
              pageCount={pageCount}
              onNavigate={onNavigateToRisk}
              onReviewed={markReviewed}
              onDismiss={dismiss}
              onRewrite={onSuggestRewrite}
            />
          ) : null}
          {grouped.low.length > 0 ? (
            <RiskGroup
              label="Low"
              accent="border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/25"
              rows={grouped.low}
              reviewedTitles={reviewedTitles}
              canEdit={canEdit}
              extracted={extracted}
              pageCount={pageCount}
              onNavigate={onNavigateToRisk}
              onReviewed={markReviewed}
              onDismiss={dismiss}
              onRewrite={onSuggestRewrite}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function RiskGroup({
  label,
  accent,
  rows,
  reviewedTitles,
  canEdit,
  extracted,
  pageCount,
  onNavigate,
  onReviewed,
  onDismiss,
  onRewrite,
}: {
  label: string;
  accent: string;
      rows: Array<{ item: MergedRiskItem; index: number; key: string }>;
  reviewedTitles: Set<string>;
  canEdit: boolean;
  extracted: string;
  pageCount: number;
  onNavigate: (clauseTitle: string, pdfPage: number) => void;
  onReviewed: (title: string) => void;
  onDismiss: (title: string) => void | Promise<void>;
  onRewrite: (args: {
    sourceText: string;
    instruction: string;
    clauseTitle: string;
  }) => void;
}) {
  return (
    <section>
      <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
        {label}
      </p>
      <ul className="flex flex-col gap-2">
        {rows.map(({ item, key }) => {
          const reviewed = reviewedTitles.has(item.clauseTitle.trim());
          const pdfPage = pdfPageForRisk(item, pageCount);

          return (
            <li key={key}>
              <div
                className={cn(
                  "rounded-xl border p-3 transition-colors hover:bg-white/90 dark:hover:bg-zinc-900/80",
                  accent,
                  reviewed ? "opacity-70" : "",
                )}
              >
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => onNavigate(item.clauseTitle.trim(), pdfPage)}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
                      {item.clauseTitle}
                    </p>
                    {reviewed ? (
                      <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-neutral-700 dark:bg-zinc-700 dark:text-zinc-200">
                        Reviewed
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-neutral-700 dark:text-zinc-300">
                    {item.description}
                  </p>
                  {item.mitigation ? (
                    <p className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
                      <span className="font-medium text-neutral-800 dark:text-zinc-200">
                        Mitigation:{" "}
                      </span>
                      {item.mitigation}
                    </p>
                  ) : null}
                </button>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      const sourceText = clauseSnippetForRewrite(
                        item.clauseTitle,
                        item.description,
                        extracted,
                      );
                      onRewrite({
                        sourceText,
                        instruction:
                          "Rewrite this clause to be fairer and more balanced between the parties. Preserve intent while reducing one-sided burdens.",
                        clauseTitle: item.clauseTitle,
                      });
                    }}
                    className="rounded-lg bg-brand-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    Suggest rewrite
                  </button>
                  <button
                    type="button"
                    disabled={reviewed}
                    onClick={() => onReviewed(item.clauseTitle.trim())}
                    className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Mark as reviewed
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => void onDismiss(item.clauseTitle.trim())}
                    className="rounded-lg border border-neutral-200 px-2.5 py-1.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
