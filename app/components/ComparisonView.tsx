"use client";

import { cn } from "@/app/lib/cn";
import type { ComparisonItem } from "@/app/lib/comparisonTypes";
import { buildComparisonReportPdf } from "@/app/lib/comparisonReportPdf";
import { diffWords, type WordDiffSegment } from "@/app/lib/wordDiff";
import { useMemo, useState } from "react";

export type { ComparisonItem } from "@/app/lib/comparisonTypes";

type ChangeFilter = Record<ComparisonItem["changeType"], boolean>;
type SeverityFilter = Record<ComparisonItem["severity"], boolean>;

function computeStats(items: ComparisonItem[]) {
  let added = 0;
  let removed = 0;
  let modified = 0;
  let cosmetic = 0;
  let high = 0;
  let medium = 0;
  let low = 0;
  for (const it of items) {
    if (it.changeType === "added") added++;
    else if (it.changeType === "removed") removed++;
    else if (it.changeType === "modified") modified++;
    else cosmetic++;
    if (it.severity === "high") high++;
    else if (it.severity === "medium") medium++;
    else low++;
  }
  return { added, removed, modified, cosmetic, high, medium, low };
}

function changePillClass(t: ComparisonItem["changeType"]): string {
  switch (t) {
    case "added":
      return "bg-emerald-100 text-emerald-900 ring-emerald-600/20";
    case "removed":
      return "bg-red-100 text-red-900 ring-red-600/20";
    case "modified":
      return "bg-amber-100 text-amber-950 ring-amber-600/25";
    default:
      return "bg-neutral-200 text-neutral-800 ring-neutral-400/30";
  }
}

function severityPillClass(s: ComparisonItem["severity"]): string {
  switch (s) {
    case "high":
      return "bg-red-600 text-white";
    case "medium":
      return "bg-amber-500 text-amber-950";
    default:
      return "bg-blue-600 text-white";
  }
}

/** Left: unchanged + deletions (strikethrough). Right: unchanged + insertions (underline). */
function ModifiedSideBySideDiff({
  summaryA,
  summaryB,
  titleA,
  titleB,
}: {
  summaryA: string;
  summaryB: string;
  titleA: string;
  titleB: string;
}) {
  const segs = useMemo(
    () => diffWords(summaryA, summaryB),
    [summaryA, summaryB],
  );
  const left = (
    <span className="leading-relaxed">
      {segs.map((s: WordDiffSegment, i: number) => {
        if (s.type === "ins") return null;
        if (s.type === "del") {
          return (
            <span
              key={i}
              className="text-red-800 line-through decoration-red-600 dark:text-red-300"
            >
              {s.text}{" "}
            </span>
          );
        }
        return (
          <span key={i} className="text-neutral-800 dark:text-zinc-200">
            {s.text}{" "}
          </span>
        );
      })}
    </span>
  );
  const right = (
    <span className="leading-relaxed">
      {segs.map((s: WordDiffSegment, i: number) => {
        if (s.type === "del") return null;
        if (s.type === "ins") {
          return (
            <span
              key={i}
              className="text-emerald-900 underline decoration-emerald-600 decoration-2 underline-offset-2 dark:text-emerald-200"
            >
              {s.text}{" "}
            </span>
          );
        }
        return (
          <span key={i} className="text-neutral-800 dark:text-zinc-200">
            {s.text}{" "}
          </span>
        );
      })}
    </span>
  );
  return (
    <>
      <ColumnBlock label={`Version A · ${titleA}`} className="col-a">
        {left}
      </ColumnBlock>
      <ColumnBlock label={`Version B · ${titleB}`} className="col-b">
        {right}
      </ColumnBlock>
    </>
  );
}

function ColumnBlock({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-neutral-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900/60",
        className,
      )}
    >
      <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-neutral-500 dark:text-zinc-400">
        {label}
      </p>
      <div className="text-sm text-neutral-900 dark:text-zinc-100">{children}</div>
    </div>
  );
}

type Props = {
  titleA: string;
  titleB: string;
  truncatedA: boolean;
  truncatedB: boolean;
  items: ComparisonItem[];
  onSave?: () => Promise<void> | void;
  saveBusy?: boolean;
};

export function ComparisonView({
  titleA,
  titleB,
  truncatedA,
  truncatedB,
  items,
  onSave,
  saveBusy,
}: Props) {
  const stats = useMemo(() => computeStats(items), [items]);

  const [cf, setCf] = useState<ChangeFilter>({
    added: true,
    removed: true,
    modified: true,
    cosmetic: true,
  });
  const [sf, setSf] = useState<SeverityFilter>({
    low: true,
    medium: true,
    high: true,
  });

  const filtered = useMemo(
    () =>
      items.filter(
        (it) => cf[it.changeType] === true && sf[it.severity] === true,
      ),
    [items, cf, sf],
  );

  const [mobileOrder, setMobileOrder] = useState<"aFirst" | "bFirst">(
    "aFirst",
  );
  const [exportBusy, setExportBusy] = useState(false);

  const toggleCf = (k: keyof ChangeFilter) =>
    setCf((prev) => ({ ...prev, [k]: !prev[k] }));

  const toggleSf = (k: keyof SeverityFilter) =>
    setSf((prev) => ({ ...prev, [k]: !prev[k] }));

  const renderPairBody = (it: ComparisonItem) => {
    const na = "(not in A)";
    const nb = "(not in B)";
    const sa = it.summaryA ?? (it.changeType === "added" ? na : "—");
    const sb = it.summaryB ?? (it.changeType === "removed" ? nb : "—");

    if (it.changeType === "modified") {
      return (
        <ModifiedSideBySideDiff
          titleA={titleA}
          titleB={titleB}
          summaryA={it.summaryA ?? ""}
          summaryB={it.summaryB ?? ""}
        />
      );
    }

    return (
      <>
        <ColumnBlock label={`Version A · ${titleA}`} className="col-a">
          <p className="whitespace-pre-wrap">{sa}</p>
        </ColumnBlock>
        <ColumnBlock label={`Version B · ${titleB}`} className="col-b">
          <p className="whitespace-pre-wrap">{sb}</p>
        </ColumnBlock>
      </>
    );
  };

  const columnsWrapperClass =
    mobileOrder === "bFirst"
      ? "flex flex-col gap-3 lg:grid lg:grid-cols-2 [&>.col-a]:order-2 [&>.col-b]:order-1 lg:[&>.col-a]:order-none lg:[&>.col-b]:order-none"
      : "grid gap-3 lg:grid-cols-2";

  return (
    <div className="flex flex-col gap-6">
      {(truncatedA || truncatedB) && (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
          role="status"
        >
          Comparing first 80,000 characters of each document
          {truncatedA ? " (Version A truncated)" : ""}
          {truncatedB ? " (Version B truncated)" : ""}.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        <span className="font-semibold text-neutral-800 dark:text-zinc-100">
          {stats.added} added
        </span>
        <span className="text-neutral-300 dark:text-zinc-600">·</span>
        <span className="font-semibold text-neutral-800 dark:text-zinc-100">
          {stats.removed} removed
        </span>
        <span className="text-neutral-300 dark:text-zinc-600">·</span>
        <span className="font-semibold text-neutral-800 dark:text-zinc-100">
          {stats.modified} modified
        </span>
        <span className="text-neutral-300 dark:text-zinc-600">·</span>
        <span className="font-semibold text-neutral-800 dark:text-zinc-100">
          {stats.cosmetic} cosmetic
        </span>
        <span className="ml-auto flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-red-600 px-2 py-0.5 font-bold text-white">
            High {stats.high}
          </span>
          <span className="rounded-full bg-amber-500 px-2 py-0.5 font-bold text-amber-950">
            Med {stats.medium}
          </span>
          <span className="rounded-full bg-blue-600 px-2 py-0.5 font-bold text-white">
            Low {stats.low}
          </span>
        </span>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <span className="text-xs font-semibold uppercase text-neutral-500 dark:text-zinc-400">
          Change type
        </span>
        <div className="flex flex-wrap gap-2">
          {(
            [
              "added",
              "removed",
              "modified",
              "cosmetic",
            ] as ComparisonItem["changeType"][]
          ).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => toggleCf(k)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold ring-1 transition-colors",
                cf[k]
                  ? changePillClass(k)
                  : "bg-neutral-100 text-neutral-400 ring-transparent line-through dark:bg-zinc-800",
              )}
            >
              {k}
            </button>
          ))}
        </div>
        <span className="text-xs font-semibold uppercase text-neutral-500 dark:text-zinc-400 lg:ml-4">
          Severity
        </span>
        <div className="flex flex-wrap gap-2">
          {(["high", "medium", "low"] as ComparisonItem["severity"][]).map(
            (k) => (
              <button
                key={k}
                type="button"
                onClick={() => toggleSf(k)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-bold uppercase",
                  sf[k]
                    ? severityPillClass(k)
                    : "bg-neutral-200 text-neutral-400 line-through dark:bg-zinc-800 dark:text-zinc-500",
                )}
              >
                {k}
              </button>
            ),
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOrder("aFirst")}
          className={cn(
            "rounded-lg px-3 py-2 text-xs font-semibold ring-1 ring-neutral-300 dark:ring-zinc-600",
            mobileOrder === "aFirst"
              ? "bg-blue-600 text-white ring-blue-600"
              : "bg-white dark:bg-zinc-900",
          )}
        >
          Show Version A first
        </button>
        <button
          type="button"
          onClick={() => setMobileOrder("bFirst")}
          className={cn(
            "rounded-lg px-3 py-2 text-xs font-semibold ring-1 ring-neutral-300 dark:ring-zinc-600",
            mobileOrder === "bFirst"
              ? "bg-blue-600 text-white ring-blue-600"
              : "bg-white dark:bg-zinc-900",
          )}
        >
          Show Version B first
        </button>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-neutral-200 pb-6 dark:border-zinc-800">
        <button
          type="button"
          disabled={exportBusy || filtered.length === 0}
          onClick={() => {
            setExportBusy(true);
            void (async () => {
              try {
                const stats = computeStats(filtered);
                const bytes = await buildComparisonReportPdf({
                  titleA,
                  titleB,
                  items: filtered,
                  stats,
                });
                const blob = new Blob([new Uint8Array(bytes)], {
                  type: "application/pdf",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `comparison-${titleA.slice(0, 40)}-vs-${titleB.slice(0, 40)}.pdf`
                  .replace(/[^\w.-]+/g, "_")
                  .slice(0, 180);
                a.click();
                URL.revokeObjectURL(url);
              } finally {
                setExportBusy(false);
              }
            })();
          }}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-neutral-900 dark:hover:bg-white"
        >
          {exportBusy ? "Exporting…" : "Export comparison report"}
        </button>
        {onSave ? (
          <button
            type="button"
            disabled={saveBusy === true || items.length === 0}
            onClick={() => void onSave()}
            className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {saveBusy ? "Saving…" : "Save comparison"}
          </button>
        ) : null}
      </div>

      <ul className="flex flex-col gap-6">
        {filtered.map((it, idx) => (
          <li
            key={`${it.clauseTitle}-${idx}`}
            className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-950/40"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ring-1",
                  changePillClass(it.changeType),
                )}
              >
                {it.changeType}
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase",
                  severityPillClass(it.severity),
                )}
              >
                {it.severity}
              </span>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-zinc-100">
                {it.clauseTitle}
              </h3>
            </div>

            <div className={columnsWrapperClass}>{renderPairBody(it)}</div>

            <p className="mt-3 text-sm text-neutral-700 dark:text-zinc-300">
              <span className="font-semibold text-neutral-900 dark:text-zinc-100">
                Change:{" "}
              </span>
              {it.changeDescription}
            </p>
            <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
              <span className="font-semibold text-neutral-800 dark:text-zinc-200">
                Recommendation:{" "}
              </span>
              {it.recommendation}
            </p>
          </li>
        ))}
      </ul>

      {filtered.length === 0 ? (
        <p className="text-center text-sm text-neutral-500 dark:text-zinc-400">
          No items match the current filters.
        </p>
      ) : null}
    </div>
  );
}
