"use client";

import { useToast } from "@/app/components/ToastProvider";
import { cn } from "@/app/lib/cn";
import { DEFAULT_FIELD_SIZE_PCT } from "@/app/lib/fieldSizes";
import type { SignatureFieldType } from "@/app/lib/fieldSizes";
import { useUndoStack } from "@/app/lib/undoStack";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  mergedRiskItems,
} from "@/app/lib/riskAnalysis";

type RecipientDoc = Doc<"recipients">;

function mapAiFieldType(t: string): SignatureFieldType {
  const x = t.toLowerCase();
  if (x === "initial") return "initial";
  if (x === "date") return "date";
  if (x === "text") return "text";
  if (x === "checkbox") return "checkbox";
  return "signature";
}

function aiPageToPdfPage(aiZeroIndexed: number, pageCount: number): number {
  const n = Math.floor(aiZeroIndexed) + 1;
  return Math.min(Math.max(1, n), Math.max(1, pageCount));
}

function confidenceHue(conf: number): string {
  if (conf < 0.5) return "bg-red-500";
  if (conf < 0.85) return "bg-amber-500";
  return "bg-emerald-500";
}

type Props = {
  documentId: Id<"documents">;
  document: Doc<"documents">;
  recipients: RecipientDoc[];
  className?: string;
};

export function AISuggestionsPanel({
  documentId,
  document,
  recipients,
  className,
}: Props) {
  const toast = useToast();
  const addField = useMutation(api.documents.addField);
  const removeField = useMutation(api.documents.removeField);
  const scheduleAiReanalyze = useMutation(api.documents.scheduleAiReanalyze);
  const rejectAiAutoAppliedField = useMutation(
    api.documents.rejectAiAutoAppliedField,
  );
  const { push: pushUndo } = useUndoStack();
  const [busyIndex, setBusyIndex] = useState<number | "all" | null>(null);
  const [rejectBusy, setRejectBusy] = useState<number | null>(null);
  const [reanalyzeBusy, setReanalyzeBusy] = useState(false);
  const [applied, setApplied] = useState<Set<number>>(() => new Set());
  const appliedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    appliedRef.current = applied;
  }, [applied]);

  const sortedRecipients = useMemo(
    () => [...recipients].sort((a, b) => a.order - b.order),
    [recipients],
  );

  const firstRecipientId = sortedRecipients[0]?._id ?? null;
  const pageCount = document.pageCount ?? 1;

  const analysis = document.aiAnalysis;
  const mergedRiskRows = useMemo(
    () => mergedRiskItems(analysis),
    [analysis],
  );
  const highSeverityRiskCount = useMemo(
    () => mergedRiskRows.filter((r) => r.severity === "high").length,
    [mergedRiskRows],
  );
  const canEdit = document.status === "draft";
  const pending = document.aiAnalysisPending === true;

  const addFieldAtIndex = useCallback(
    async (index: number): Promise<Id<"signatureFields"> | null> => {
      if (!analysis || !firstRecipientId) return null;
      const s = analysis.suggestedFields[index];
      if (!s) return null;

      const type = mapAiFieldType(s.type);
      const defaults = DEFAULT_FIELD_SIZE_PCT[type];
      const w =
        Number.isFinite(s.width) && s.width > 0 ? s.width : defaults.width;
      const h =
        Number.isFinite(s.height) && s.height > 0 ? s.height : defaults.height;

      const page = aiPageToPdfPage(s.page, pageCount);

      return await addField({
        documentId,
        recipientId: firstRecipientId,
        type,
        page,
        x: s.x,
        y: s.y,
        width: w,
        height: h,
        required: true,
      });
    },
    [analysis, addField, documentId, firstRecipientId, pageCount],
  );

  const applyOne = useCallback(
    async (index: number) => {
      if (!canEdit || appliedRef.current.has(index)) return;
      setBusyIndex(index);
      try {
        let createdId: Id<"signatureFields"> | null = null;
        await pushUndo({
          label: "Add AI field",
          do: async () => {
            createdId = await addFieldAtIndex(index);
            if (!createdId) {
              throw new Error("Could not add field");
            }
            appliedRef.current.add(index);
            setApplied(new Set(appliedRef.current));
          },
          undo: async () => {
            if (createdId) {
              await removeField({ fieldId: createdId });
            }
            appliedRef.current.delete(index);
            setApplied(new Set(appliedRef.current));
          },
        });
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      } finally {
        setBusyIndex(null);
      }
    },
    [addFieldAtIndex, canEdit, pushUndo, removeField, toast],
  );

  const applyAllManual = useCallback(async () => {
    if (!analysis || !firstRecipientId || !canEdit) return;
    const indices = analysis.suggestedFields
      .map((s, i) =>
        !s.autoAppliedFieldId && !appliedRef.current.has(i) ? i : null,
      )
      .filter((x): x is number => x !== null);
    if (indices.length === 0) return;

    setBusyIndex("all");
    try {
      const createdIds: Id<"signatureFields">[] = [];
      const indicesAdded: number[] = [];
      await pushUndo({
        label: "Add AI suggestions",
        do: async () => {
          for (const i of indices) {
            const id = await addFieldAtIndex(i);
            if (id) {
              createdIds.push(id);
              indicesAdded.push(i);
              appliedRef.current.add(i);
            }
          }
          setApplied(new Set(appliedRef.current));
        },
        undo: async () => {
          for (const id of [...createdIds].reverse()) {
            await removeField({ fieldId: id });
          }
          for (const i of indicesAdded) {
            appliedRef.current.delete(i);
          }
          setApplied(new Set(appliedRef.current));
        },
      });
    } catch (e) {
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Something went wrong",
      );
    } finally {
      setBusyIndex(null);
    }
  }, [
    analysis,
    addFieldAtIndex,
    canEdit,
    firstRecipientId,
    pushUndo,
    removeField,
    toast,
  ]);

  const rejectAuto = useCallback(
    async (suggestionIndex: number) => {
      setRejectBusy(suggestionIndex);
      try {
        await rejectAiAutoAppliedField({
          documentId,
          suggestionIndex,
        });
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "Could not remove suggestion",
        );
      } finally {
        setRejectBusy(null);
      }
    },
    [documentId, rejectAiAutoAppliedField, toast],
  );

  const onReanalyze = useCallback(async () => {
    setReanalyzeBusy(true);
    try {
      await scheduleAiReanalyze({
        documentId,
      });
      toast.success("Re-analysis started — results appear shortly.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not start re-analysis",
      );
    } finally {
      setReanalyzeBusy(false);
    }
  }, [documentId, scheduleAiReanalyze, toast]);

  if (!canEdit) {
    return null;
  }

  const suggested = analysis?.suggestedFields ?? [];
  const autoPlaced = suggested
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => Boolean(s.autoAppliedFieldId));
  const manualSuggestions = suggested
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !s.autoAppliedFieldId);

  return (
    <div
      className={cn(
        "shrink-0 border-b border-neutral-200 bg-gradient-to-b from-violet-50/80 to-white px-4 py-3 dark:from-violet-950/40 dark:to-zinc-950",
        className,
      )}
    >
      {pending ? (
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-white/90 px-3 py-1 text-xs font-medium text-violet-900 shadow-sm dark:border-violet-900 dark:bg-zinc-900 dark:text-violet-100">
          <span
            className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-violet-300 border-t-violet-700"
            aria-hidden
          />
          AI is reviewing your document…
        </div>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-violet-950 dark:text-violet-100">
            ✨ AI Suggestions
          </h3>
          {!analysis ? (
            <p className="mt-1 text-xs text-neutral-600 dark:text-zinc-400">
              Analysis runs after upload when text can be extracted. If the AI
              provider is not configured, the app still uses a local review
              fallback so suggestions and risks do not dead-end.
            </p>
          ) : (
            <>
              <p className="mt-1 text-xs font-medium uppercase tracking-wide text-violet-700 dark:text-violet-300">
                {analysis.documentType}
              </p>
              <p className="mt-2 max-w-prose text-sm text-neutral-700 dark:text-zinc-300">
                {analysis.summary}
              </p>
              {analysis.keyTerms.length > 0 ||
              mergedRiskRows.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-600 dark:text-zinc-400">
                  {analysis.keyTerms.length > 0 ? (
                    <span>
                      <span className="font-medium text-neutral-800 dark:text-zinc-200">
                        Key terms:{" "}
                      </span>
                      {analysis.keyTerms.join("; ")}
                    </span>
                  ) : null}
                  {mergedRiskRows.length > 0 ? (
                    <span>
                      <span className="font-medium text-amber-800 dark:text-amber-200">
                        Risks flagged:{" "}
                      </span>
                      {highSeverityRiskCount > 0
                        ? `${highSeverityRiskCount} high-severity; `
                        : ""}
                      {mergedRiskRows
                        .slice(0, 3)
                        .map((r) => r.clauseTitle)
                        .join("; ")}
                      {mergedRiskRows.length > 3 ? "…" : ""}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={reanalyzeBusy || pending || document.status !== "draft"}
            onClick={() => void onReanalyze()}
            className="shrink-0 rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-xs font-semibold text-violet-900 hover:bg-violet-50 disabled:opacity-50 dark:border-violet-800 dark:bg-zinc-900 dark:text-violet-100 dark:hover:bg-zinc-800"
          >
            {reanalyzeBusy ? "Starting…" : "Re-analyze with AI"}
          </button>
          {analysis && manualSuggestions.length > 0 && firstRecipientId ? (
            <button
              type="button"
              disabled={busyIndex !== null}
              onClick={() => void applyAllManual()}
              className="shrink-0 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              {busyIndex === "all" ? "Applying…" : "Apply remaining"}
            </button>
          ) : null}
        </div>
      </div>

      {!firstRecipientId ? (
        <p className="mt-3 text-xs text-amber-800 dark:text-amber-200">
          Add at least one recipient — auto-placed fields stay unassigned until
          you assign them on the PDF or add signers.
        </p>
      ) : null}

      {analysis && autoPlaced.length > 0 ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
            Auto-placed (review)
          </p>
          <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto">
            {autoPlaced.map(({ s, i }) => {
              const conf =
                typeof s.confidence === "number" ? s.confidence : 0.5;
              return (
                <li
                  key={`auto-${i}-${s.label}`}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-neutral-200 bg-white/90 px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900/80"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-neutral-900 dark:text-zinc-100">
                      {s.label}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 max-w-[140px] flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-zinc-700">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            confidenceHue(conf),
                          )}
                          style={{ width: `${Math.round(conf * 100)}%` }}
                        />
                      </div>
                      <span className="tabular-nums text-[10px] text-neutral-500">
                        {Math.round(conf * 100)}%
                      </span>
                    </div>
                    <p className="mt-1 text-neutral-600 dark:text-zinc-400">
                      {s.type} · page {aiPageToPdfPage(s.page, pageCount)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={rejectBusy !== null || busyIndex !== null}
                    onClick={() => void rejectAuto(i)}
                    className="shrink-0 rounded-md border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-200 dark:hover:bg-red-950/50"
                  >
                    {rejectBusy === i ? "…" : "Reject"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {analysis && manualSuggestions.length > 0 ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
            Suggestions
          </p>
          <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto">
            {manualSuggestions.map(({ s, i }) => {
              const conf =
                typeof s.confidence === "number" ? s.confidence : 0.5;
              return (
                <li
                  key={`${s.label}-${i}`}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-violet-100 bg-white/90 px-3 py-2 text-xs dark:border-violet-900 dark:bg-zinc-900/70"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-neutral-900 dark:text-zinc-100">
                      {s.label}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 max-w-[140px] flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-zinc-700">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            confidenceHue(conf),
                          )}
                          style={{ width: `${Math.round(conf * 100)}%` }}
                        />
                      </div>
                      <span className="tabular-nums text-[10px] text-neutral-500">
                        {Math.round(conf * 100)}%
                      </span>
                    </div>
                    <p className="mt-1 text-neutral-600 dark:text-zinc-400">
                      {s.type} · page {aiPageToPdfPage(s.page, pageCount)} ·{" "}
                      {s.reasoning.slice(0, 120)}
                      {s.reasoning.length > 120 ? "…" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !firstRecipientId ||
                      busyIndex !== null ||
                      applied.has(i)
                    }
                    onClick={() => void applyOne(i)}
                    className="shrink-0 rounded-md border border-violet-200 px-2 py-1 font-medium text-violet-800 hover:bg-violet-50 disabled:opacity-50 dark:border-violet-800 dark:text-violet-200 dark:hover:bg-violet-950/40"
                  >
                    {applied.has(i)
                      ? "Added"
                      : busyIndex === i
                        ? "…"
                        : "Apply"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
