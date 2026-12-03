"use client";

import { cn } from "@/app/lib/cn";
import { useToast } from "@/app/components/ToastProvider";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useQuery } from "convex/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type AnalysisDoc = NonNullable<Doc<"documents">["aiAnalysis"]>;

type ActionPreset =
  | "rewrite_formal"
  | "rewrite_plain"
  | "rewrite_shorter"
  | "summarize"
  | "explain_simply"
  | "custom";

const ACTION_LABELS: Record<Exclude<ActionPreset, "custom">, string> = {
  rewrite_formal: "Rewrite (formal)",
  rewrite_plain: "Rewrite (plain language)",
  rewrite_shorter: "Make shorter",
  summarize: "Summarize",
  explain_simply: "Explain simply",
};

function estimateTokens(s: string): number {
  return Math.max(1, Math.ceil(s.length / 4));
}

function resolveSnippetFromAnalysis(
  term: string,
  analysis: AnalysisDoc | undefined,
  fullText: string,
): string {
  const loc = analysis?.clauseLocations?.find(
    (c) => c.term.trim().toLowerCase() === term.trim().toLowerCase(),
  );
  if (loc?.excerpt?.trim()) return loc.excerpt.trim();
  const lower = fullText.toLowerCase();
  const needle = term.trim().toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx < 0) return "";
  const paraBreak = "\n\n";
  let start = fullText.lastIndexOf(paraBreak, idx);
  if (start < 0) start = 0;
  else start += paraBreak.length;
  let end = fullText.indexOf(paraBreak, idx + needle.length);
  if (end < 0) end = fullText.length;
  return fullText.slice(start, end).trim();
}

type HistoryEntry = {
  id: string;
  at: number;
  instructionKey: string;
  original: string;
  result: string;
};

function loadHistory(documentId: string): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(`aiRewriteHistory:${documentId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistoryEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

function saveHistory(documentId: string, entries: HistoryEntry[]) {
  try {
    localStorage.setItem(
      `aiRewriteHistory:${documentId}`,
      JSON.stringify(entries.slice(0, 10)),
    );
  } catch {
    /* ignore */
  }
}

type Props = {
  documentId: Id<"documents">;
  document: Doc<"documents">;
  className?: string;
  /** Mobile fullscreen host calls this to dismiss overlay */
  onCloseMobile?: () => void;
  /** One-shot prefill from Risk panel / external flows */
  rewritePrefill?: { sourceText: string; instruction: string } | null;
  onRewritePrefillConsumed?: () => void;
};

export function AIRewritePanel({
  documentId,
  document,
  className,
  onCloseMobile,
  rewritePrefill,
  onRewritePrefillConsumed,
}: Props) {
  const toast = useToast();
  const quota = useQuery(api.documents.getRewriteQuota, {
    documentId,
  });
  const rewriteAction = useAction(api.aiRewrite.rewriteText);
  const appendAddendum = useAction(api.appendAddendum.appendAddendumPage);

  const analysis = document.aiAnalysis;
  const keyTerms = analysis?.keyTerms ?? [];

  const [sourceMode, setSourceMode] = useState<"term" | "custom">("custom");
  const [selectedTerm, setSelectedTerm] = useState("");
  const [customSource, setCustomSource] = useState("");

  const [actionPreset, setActionPreset] = useState<ActionPreset>(
    "rewrite_plain",
  );
  const [customInstruction, setCustomInstruction] = useState("");

  const [originalDisplayed, setOriginalDisplayed] = useState("");
  const [resultText, setResultText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const genRef = useRef(0);

  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    loadHistory(documentId as string),
  );

  useEffect(() => {
    setHistory(loadHistory(documentId as string));
  }, [documentId]);

  useEffect(() => {
    if (!rewritePrefill?.sourceText?.trim()) return;
    setSourceMode("custom");
    setCustomSource(rewritePrefill.sourceText.trim());
    setActionPreset("custom");
    setCustomInstruction(
      rewritePrefill.instruction.trim().length > 0
        ? rewritePrefill.instruction.trim()
        : "Rewrite this clause to be fairer and more balanced between the parties.",
    );
    onRewritePrefillConsumed?.();
  }, [rewritePrefill, onRewritePrefillConsumed]);

  const fullExtracted = document.extractedFullText ?? "";

  const resolvedSnippet = useMemo(() => {
    if (sourceMode !== "term" || !selectedTerm.trim()) return "";
    return resolveSnippetFromAnalysis(
      selectedTerm,
      analysis,
      fullExtracted,
    );
  }, [analysis, fullExtracted, selectedTerm, sourceMode]);

  const instructionForRun = useMemo(() => {
    if (actionPreset === "custom") return customInstruction.trim();
    return actionPreset;
  }, [actionPreset, customInstruction]);

  const runDisabled =
    busy ||
    !instructionForRun.trim() ||
    quota === undefined ||
    quota === null ||
    quota.remaining <= 0 ||
    document.status !== "draft";

  const run = useCallback(async () => {
    if (!instructionForRun.trim()) return;
    if (quota === null || quota === undefined || quota.remaining <= 0) return;
    if (document.status !== "draft") return;

    const id = ++genRef.current;
    setBusy(true);
    setError(null);
    setResultText("");
    try {
      let textPayload: string | undefined;
      let clauseFinderTerm: string | undefined;

      if (sourceMode === "custom") {
        textPayload = customSource.trim();
        if (textPayload.length < 3) {
          throw new Error("Enter source text or switch to a clause from analysis.");
        }
      } else {
        const snip = resolvedSnippet.trim();
        if (snip.length >= 20) {
          textPayload = snip;
        } else {
          const t = selectedTerm.trim();
          if (t.length < 2) {
            throw new Error("Pick a clause name from the list.");
          }
          clauseFinderTerm = t;
        }
      }

      const out = await rewriteAction({
        documentId,
        text: textPayload,
        clauseFinderTerm,
        instruction: instructionForRun,
      });

      if (id !== genRef.current) return;

      if (out.quotaExceeded) {
        setError("Daily AI budget reached (50/day combined rewrites + chat). Resets tomorrow.");
        return;
      }

      setResultText(out.result);
      const shownOriginal =
        sourceMode === "custom"
          ? customSource.trim()
          : resolvedSnippet.trim().length >= 20
            ? resolvedSnippet.trim()
            : `[Locate: ${selectedTerm}]`;
      setOriginalDisplayed(shownOriginal);

      const entry: HistoryEntry = {
        id:
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}`,
        at: Date.now(),
        instructionKey: instructionForRun,
        original: shownOriginal,
        result: out.result,
      };
      setHistory((prev) => {
        const next = [entry, ...prev].slice(0, 10);
        saveHistory(documentId as string, next);
        return next;
      });
    } catch (e) {
      if (id !== genRef.current) return;
      setError(e instanceof Error ? e.message : "Rewrite failed");
    } finally {
      if (id === genRef.current) setBusy(false);
    }
  }, [
    customSource,
    document.status,
    documentId,
    instructionForRun,
    quota,
    resolvedSnippet,
    rewriteAction,
    selectedTerm,
    sourceMode,
  ]);

  const cancelGeneration = useCallback(() => {
    genRef.current += 1;
    setBusy(false);
  }, []);

  const copyResult = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(resultText);
    } catch {
      /* ignore */
    }
  }, [resultText]);

  const replaceCustom = useCallback(() => {
    if (sourceMode !== "custom") return;
    setCustomSource(resultText);
  }, [resultText, sourceMode]);

  const insertAddendum = useCallback(async () => {
    if (!resultText.trim()) return;
    try {
      await appendAddendum({
        documentId,
        title: "Addendum — AI rewrite",
        body: resultText,
      });
      toast.success("Addendum page appended to the PDF.");
      onCloseMobile?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add addendum page");
    }
  }, [appendAddendum, documentId, onCloseMobile, resultText, toast]);

  const tokenHint = estimateTokens(originalDisplayed) + estimateTokens(resultText);

  const quotaLabel =
    quota === undefined || quota === null
      ? "…"
      : `${quota.count}/${quota.limit} AI ops today (rewrites + chat)`;

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-3 border-b border-neutral-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-zinc-950",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
            AI clause rewrite
          </h3>
          <p className="text-[11px] text-neutral-500 dark:text-zinc-500">
            {quotaLabel}
            {quota && quota.remaining === 0 ? (
              <span className="ml-1 font-medium text-amber-800 dark:text-amber-200">
                — Reset tomorrow (UTC).
              </span>
            ) : null}
          </p>
        </div>
        {onCloseMobile ? (
          <button
            type="button"
            className="rounded-md px-2 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            onClick={() => {
              cancelGeneration();
              onCloseMobile();
            }}
          >
            Close
          </button>
        ) : null}
      </div>

      <label className="block text-[11px] font-semibold uppercase text-neutral-600 dark:text-zinc-400">
        Source
      </label>
      <select
        className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        value={sourceMode === "custom" ? "__custom" : selectedTerm || "__custom"}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "__custom") {
            setSourceMode("custom");
          } else {
            setSourceMode("term");
            setSelectedTerm(v);
          }
        }}
      >
        <option value="__custom">Custom selection</option>
        {keyTerms.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>

      {sourceMode === "custom" ? (
        <textarea
          value={customSource}
          onChange={(e) => setCustomSource(e.target.value)}
          placeholder="Paste or type the clause / paragraph to transform…"
          rows={5}
          className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
      ) : (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-2 text-xs text-neutral-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          {resolvedSnippet.trim()
            ? resolvedSnippet.slice(0, 1200) +
              (resolvedSnippet.length > 1200 ? "…" : "")
            : "No local excerpt found — Run will send the full extracted document and ask the model to locate this clause."}
        </div>
      )}

      <label className="block text-[11px] font-semibold uppercase text-neutral-600 dark:text-zinc-400">
        Action
      </label>
      <select
        className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        value={actionPreset}
        onChange={(e) => setActionPreset(e.target.value as ActionPreset)}
      >
        {(Object.keys(ACTION_LABELS) as (keyof typeof ACTION_LABELS)[]).map(
          (k) => (
            <option key={k} value={k}>
              {ACTION_LABELS[k]}
            </option>
          ),
        )}
        <option value="custom">Custom instruction…</option>
      </select>

      {actionPreset === "custom" ? (
        <textarea
          value={customInstruction}
          onChange={(e) => setCustomInstruction(e.target.value)}
          placeholder='e.g. "Translate to Spanish", "make less aggressive"'
          rows={3}
          className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={runDisabled}
          onClick={() => void run()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
        >
          {busy ? "Generating…" : "Run"}
        </button>
        {busy ? (
          <button
            type="button"
            onClick={cancelGeneration}
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600"
          >
            Cancel
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="text-xs font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}

      {(originalDisplayed || resultText) && !busy ? (
        <div className="grid min-h-[160px] gap-2 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase text-neutral-500">
              Original
            </p>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              {originalDisplayed || "—"}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase text-neutral-500">
              Result
              <span className="ml-2 font-normal text-neutral-400">
                ~{tokenHint} tokens (est.)
              </span>
            </p>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-brand-200 bg-brand-50/50 px-2 py-2 text-xs dark:border-brand-900 dark:bg-brand-950/30">
              {resultText || "—"}
            </div>
          </div>
        </div>
      ) : busy ? (
        <div className="flex items-center gap-2 py-6 text-sm text-neutral-600 dark:text-zinc-400">
          <span
            className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-brand-400 border-t-brand-700"
            aria-hidden
          />
          Generating…
        </div>
      ) : null}

      {resultText ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void copyResult()}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-semibold dark:border-zinc-600"
          >
            Copy result
          </button>
          <button
            type="button"
            onClick={() => void insertAddendum()}
            disabled={document.status !== "draft"}
            className="rounded-md border border-brand-600 bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            Insert as addendum page
          </button>
          <button
            type="button"
            onClick={replaceCustom}
            disabled={sourceMode !== "custom"}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 dark:border-zinc-600"
          >
            Replace selection
          </button>
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="border-t border-neutral-200 pt-2 dark:border-zinc-800">
          <p className="mb-1 text-[10px] font-semibold uppercase text-neutral-500">
            Recent runs
          </p>
          <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px]">
            {history.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  className="w-full truncate rounded px-1 py-0.5 text-left hover:bg-neutral-100 dark:hover:bg-zinc-800"
                  onClick={() => {
                    setOriginalDisplayed(h.original);
                    setResultText(h.result);
                  }}
                >
                  {new Date(h.at).toLocaleString()} — {h.instructionKey.slice(0, 40)}
                  …
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
