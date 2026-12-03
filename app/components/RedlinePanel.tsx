"use client";

import { cn } from "@/app/lib/cn";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  useAction,
  useMutation,
  useQuery,
} from "convex/react";
import { useCallback, useEffect, useMemo, useState } from "react";

type RecipientDoc = Doc<"recipients">;

function perspectiveOptions(
  document: Doc<"documents">,
  recipients: RecipientDoc[],
): string[] {
  const emailLocal =
    document.createdBy.split("@")[0]?.replace(/[._-]+/g, " ").trim() ??
    "Document creator";
  const uniq = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (t.length > 0) uniq.add(t);
  };
  add(emailLocal);
  add("The customer");
  add("The document creator");
  for (const r of recipients) add(r.name);
  return [...uniq];
}

function severityRank(s: "low" | "medium" | "high"): number {
  if (s === "high") return 0;
  if (s === "medium") return 1;
  return 2;
}

function cooldownRemainingMs(lastGeneratedAt: number | undefined): number {
  if (lastGeneratedAt === undefined) return 0;
  const elapsed = Date.now() - lastGeneratedAt;
  const rem = 86_400_000 - elapsed;
  return rem > 0 ? rem : 0;
}

function formatDuration(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

type Props = {
  documentId: Id<"documents">;
  document: Doc<"documents">;
  recipients: RecipientDoc[];
  className?: string;
};

export function RedlinePanel({
  documentId,
  document,
  recipients,
  className,
}: Props) {
  const rows = useQuery(api.redlines.listForDocument, {
    documentId,
  });
  const setPerspectiveMut = useMutation(api.redlines.setReviewPerspective);
  const acceptMut = useMutation(api.redlines.acceptRedline);
  const rejectMut = useMutation(api.redlines.rejectRedline);
  const bulkHighMut = useMutation(api.redlines.bulkAcceptHighSeverity);
  const generateAction = useAction(api.aiRedline.generateRedlines);
  const applyAction = useAction(api.aiRedline.applyAcceptedRedlines);

  const opts = useMemo(
    () => perspectiveOptions(document, recipients),
    [document, recipients],
  );

  const [perspectiveDraft, setPerspectiveDraft] = useState(
    document.reviewPerspective ?? opts[0] ?? "The document creator",
  );

  useEffect(() => {
    setPerspectiveDraft(document.reviewPerspective ?? opts[0] ?? "The document creator");
  }, [document.reviewPerspective, document._id, opts]);

  const [genBusy, setGenBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const canEdit = document.status === "draft";

  const pending = useMemo((): Doc<"redlines">[] => {
    if (!rows) return [];
    return rows.filter((r: Doc<"redlines">) => r.status === "pending");
  }, [rows]);

  const acceptedUnapplied = useMemo((): Doc<"redlines">[] => {
    if (!rows) return [];
    return rows.filter(
      (r: Doc<"redlines">) =>
        r.status === "accepted" && r.appliedAt === undefined,
    );
  }, [rows]);

  const grouped = useMemo(() => {
    const sorted = [...pending].sort((a, b) => {
      const d = severityRank(a.severity) - severityRank(b.severity);
      if (d !== 0) return d;
      return a.anchorText.localeCompare(b.anchorText);
    });
    return {
      high: sorted.filter((r) => r.severity === "high"),
      med: sorted.filter((r) => r.severity === "medium"),
      low: sorted.filter((r) => r.severity === "low"),
    };
  }, [pending]);

  const coolMs = cooldownRemainingMs(document.redlinesLastGeneratedAt);
  const coolBlocked = coolMs > 0 && canEdit;

  const persistPerspective = useCallback(async () => {
    try {
      await setPerspectiveMut({
        documentId,
        reviewPerspective: perspectiveDraft.trim() || opts[0] || "The document creator",
      });
    } catch {
      /* toast optional */
    }
  }, [
    documentId,
    opts,
    perspectiveDraft,
    setPerspectiveMut,
  ]);

  const onGenerate = async (force: boolean) => {
    if (!canEdit) return;
    if (coolBlocked && !force) return;
    if (force && !window.confirm("Generate new AI redlines? Pending suggestions will be replaced.")) {
      return;
    }
    setGenBusy(true);
    try {
      await generateAction({
        documentId,
        ...(force ? { forceRegenerate: true } : {}),
      });
    } finally {
      setGenBusy(false);
    }
  };

  const onApply = async () => {
    if (!canEdit || acceptedUnapplied.length === 0) return;
    if (
      !window.confirm(
        `Append a redline summary PDF to this document and lock ${acceptedUnapplied.length} accepted edits as applied?`,
      )
    ) {
      return;
    }
    setApplyBusy(true);
    try {
      await applyAction({ documentId });
    } finally {
      setApplyBusy(false);
    }
  };

  const onAccept = async (id: Id<"redlines">) => {
    setCardBusy(id as string);
    try {
      await acceptMut({ redlineId: id });
    } finally {
      setCardBusy(null);
    }
  };

  const onReject = async (id: Id<"redlines">) => {
    setCardBusy(id as string);
    try {
      await rejectMut({ redlineId: id });
    } finally {
      setCardBusy(null);
    }
  };

  const onBulkHigh = async () => {
    setBulkBusy(true);
    try {
      await bulkHighMut({ documentId });
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-3 border-b border-neutral-200 bg-gradient-to-b from-fuchsia-50/70 to-white px-4 py-3 dark:from-fuchsia-950/25 dark:to-zinc-950",
        className,
      )}
    >
      <div>
        <h3 className="text-sm font-semibold text-fuchsia-950 dark:text-fuchsia-100">
          AI redlines
        </h3>
        <p className="mt-1 text-[11px] text-neutral-600 dark:text-zinc-400">
          Proposed insertions, deletions, and wording changes with rationale. Accept or
          reject each, then apply accepted edits to append a summary PDF to this draft.
        </p>
      </div>

      <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase text-neutral-600 dark:text-zinc-400">
        Review on behalf of
        <div className="flex flex-wrap gap-2">
          <select
            className="max-w-full flex-1 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
            value={
              opts.includes(perspectiveDraft)
                ? perspectiveDraft
                : "__custom__"
            }
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__custom__") return;
              setPerspectiveDraft(v);
              void setPerspectiveMut({
                documentId,
                reviewPerspective: v.trim() || opts[0] || "The document creator",
              });
            }}
            disabled={!canEdit}
          >
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
            {!opts.includes(perspectiveDraft) ? (
              <option value="__custom__">Custom…</option>
            ) : null}
          </select>
        </div>
        <input
          type="text"
          className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
          placeholder="Type a party or perspective label…"
          value={perspectiveDraft}
          onChange={(e) => setPerspectiveDraft(e.target.value)}
          onBlur={() => void persistPerspective()}
          disabled={!canEdit}
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!canEdit || genBusy || coolBlocked}
          onClick={() => void onGenerate(false)}
          className="rounded-lg bg-fuchsia-600 px-3 py-2 text-xs font-semibold text-white hover:bg-fuchsia-700 disabled:opacity-50"
        >
          {genBusy ? "Generating…" : "Generate redlines"}
        </button>
        <button
          type="button"
          disabled={!canEdit || genBusy}
          onClick={() => void onGenerate(true)}
          className="rounded-lg border border-fuchsia-400 px-3 py-2 text-xs font-semibold text-fuchsia-900 hover:bg-fuchsia-50 disabled:opacity-50 dark:border-fuchsia-800 dark:text-fuchsia-100 dark:hover:bg-fuchsia-950/40"
        >
          Regenerate…
        </button>
        {coolBlocked ? (
          <span className="self-center text-[11px] text-neutral-500">
            Next free generation in {formatDuration(coolMs)}
          </span>
        ) : null}
      </div>

      {grouped.high.length > 0 ? (
        <button
          type="button"
          disabled={!canEdit || bulkBusy}
          onClick={() => void onBulkHigh()}
          className="w-full rounded-lg border border-fuchsia-300 bg-white px-3 py-2 text-xs font-semibold text-fuchsia-900 hover:bg-fuchsia-50 disabled:opacity-50 dark:border-fuchsia-900 dark:bg-zinc-900 dark:text-fuchsia-100 dark:hover:bg-zinc-800"
        >
          {bulkBusy ? "Accepting…" : "Accept all high severity"}
        </button>
      ) : null}

      {acceptedUnapplied.length > 0 ? (
        <button
          type="button"
          disabled={!canEdit || applyBusy}
          onClick={() => void onApply()}
          className="w-full rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-neutral-900 dark:hover:bg-white"
        >
          {applyBusy
            ? "Applying…"
            : `Apply ${acceptedUnapplied.length} accepted redline${acceptedUnapplied.length === 1 ? "" : "s"} to PDF`}
        </button>
      ) : null}

      {rows === undefined ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : pending.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-zinc-400">
          No pending redlines. Generate suggestions for this draft (draft documents only).
        </p>
      ) : (
        <div className="flex max-h-[min(65vh,520px)] flex-col gap-4 overflow-y-auto pr-1">
          <RedlineGroup label="High" rows={grouped.high} onAccept={onAccept} onReject={onReject} busyId={cardBusy} />
          <RedlineGroup label="Medium" rows={grouped.med} onAccept={onAccept} onReject={onReject} busyId={cardBusy} />
          <RedlineGroup label="Low" rows={grouped.low} onAccept={onAccept} onReject={onReject} busyId={cardBusy} />
        </div>
      )}
    </div>
  );
}

function RedlineGroup({
  label,
  rows,
  onAccept,
  onReject,
  busyId,
}: {
  label: string;
  rows: Doc<"redlines">[];
  onAccept: (id: Id<"redlines">) => void;
  onReject: (id: Id<"redlines">) => void;
  busyId: string | null;
}) {
  if (rows.length === 0) return null;
  return (
    <section>
      <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
        {label}
      </p>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li
            key={r._id}
            className="rounded-xl border border-fuchsia-200 bg-white/90 p-3 dark:border-fuchsia-900/60 dark:bg-zinc-900/80"
          >
            <p className="text-[10px] font-bold uppercase text-fuchsia-700 dark:text-fuchsia-300">
              {r.type} · {r.severity}
            </p>
            <p className="mt-1 text-sm font-medium text-neutral-900 dark:text-zinc-100">
              {r.anchorText}
            </p>
            {r.originalText ? (
              <p className="mt-1 text-xs text-red-800 line-through dark:text-red-300">
                {r.originalText.slice(0, 600)}
                {r.originalText.length > 600 ? "…" : ""}
              </p>
            ) : null}
            {r.proposedText ? (
              <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-200">
                {r.proposedText.slice(0, 600)}
                {r.proposedText.length > 600 ? "…" : ""}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
              {r.reasoning}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => onAccept(r._id)}
                className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Accept
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => onReject(r._id)}
                className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
