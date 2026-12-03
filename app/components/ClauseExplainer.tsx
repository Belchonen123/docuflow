"use client";

import { useToast } from "@/app/components/ToastProvider";
import { extractSinglePageTextFromPdfUrl } from "@/app/lib/pdfText";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAction } from "convex/react";
import { useEffect, useRef, useState } from "react";

type Props = {
  onClose: () => void;
  token: string;
  documentId: Id<"documents">;
  pdfUrl: string;
  pageNumber: number;
  fieldLabel: string;
};

function ExplanationSkeleton() {
  return (
    <div className="flex flex-col gap-3 pt-1" aria-busy="true">
      <div className="h-3 w-full animate-pulse rounded-full bg-amber-100/90" />
      <div className="h-3 w-[94%] animate-pulse rounded-full bg-amber-100/80" />
      <div className="h-3 w-[88%] animate-pulse rounded-full bg-amber-100/70" />
      <div className="h-3 w-full animate-pulse rounded-full bg-amber-100/80" />
      <div className="h-3 w-[72%] animate-pulse rounded-full bg-amber-100/60" />
    </div>
  );
}

export function ClauseExplainer({
  onClose,
  token,
  documentId,
  pdfUrl,
  pageNumber,
  fieldLabel,
}: Props) {
  const toast = useToast();
  const explainClause = useAction(api.aiExplain.explainClause);
  const [phase, setPhase] = useState<"idle" | "loading" | "typing" | "done">(
    "loading",
  );
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const [fullText, setFullText] = useState("");
  const [displayed, setDisplayed] = useState("");
  const loadGen = useRef(0);

  useEffect(() => {
    const gen = ++loadGen.current;
    setPhase("loading");
    setFetchErr(null);
    setFullText("");
    setDisplayed("");

    void (async () => {
      let pageText = "";
      try {
        pageText = await extractSinglePageTextFromPdfUrl(pdfUrl, pageNumber);
      } catch {
        if (gen !== loadGen.current) return;
        setFetchErr(
          "We couldn't read the text from this page. Scroll up to review the PDF — you're still in control.",
        );
        setPhase("done");
        return;
      }

      if (gen !== loadGen.current) return;

      const trimmed = pageText.trim();
      if (trimmed.length < 20) {
        setFetchErr(
          "This page doesn't have much readable text (it might be mostly handwriting or images). Take your time reading it above.",
        );
        setPhase("done");
        return;
      }

      try {
        const { explanation } = await explainClause({
          token,
          documentId,
          pageText,
          fieldLabel,
        });
        if (gen !== loadGen.current) return;
        const cut = explanation.trim();
        if (!cut) {
          setFetchErr(
            "We couldn't summarize this page just now. The PDF above is still the source of truth.",
          );
          setPhase("done");
          return;
        }
        setFullText(cut);
        setPhase("typing");
      } catch (e) {
        if (gen !== loadGen.current) return;
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something interrupted us. Please try again.",
        );
        setPhase("done");
      }
    })();

    return () => {
      loadGen.current += 1;
    };
  }, [
    pdfUrl,
    pageNumber,
    token,
    documentId,
    fieldLabel,
    explainClause,
    toast,
  ]);

  useEffect(() => {
    if (phase !== "typing" || !fullText) return;

    setDisplayed("");
    let i = 0;
    let last = performance.now();
    const charsPerSecond = 520;
    let cancelled = false;
    let rafId = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      i = Math.min(
        fullText.length,
        i + Math.max(1, Math.round(charsPerSecond * dt)),
      );
      setDisplayed(fullText.slice(0, i));
      if (i < fullText.length) {
        rafId = requestAnimationFrame(tick);
      } else {
        setPhase("done");
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [phase, fullText]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-amber-100/80 bg-gradient-to-b from-amber-50/95 to-white p-6 shadow-[0_25px_60px_-12px_rgba(120,83,45,0.25)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clause-explainer-title"
        aria-describedby="clause-explainer-body"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-amber-800/80">
              Plain English
            </p>
            <h2
              id="clause-explainer-title"
              className="mt-1 text-lg font-semibold text-neutral-900"
            >
              Here&apos;s what this part means
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-neutral-600">
              Take a breath — we&apos;ll walk through the wording around{" "}
              <span className="font-medium text-neutral-800">{fieldLabel}</span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full px-2 py-1 text-sm font-medium text-neutral-500 hover:bg-amber-100/80 hover:text-neutral-800"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div id="clause-explainer-body" className="min-h-[120px]">
          {phase === "loading" ? <ExplanationSkeleton /> : null}

          {fetchErr ? (
            <p className="text-sm leading-relaxed text-neutral-700">{fetchErr}</p>
          ) : null}

          {(phase === "typing" || phase === "done") && displayed ? (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">
              {displayed}
              {phase === "typing" ? (
                <span className="ml-0.5 inline-block h-4 w-px animate-pulse bg-amber-400 align-middle" />
              ) : null}
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end border-t border-amber-100/90 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2"
          >
            Got it, thanks
          </button>
        </div>
      </div>
    </div>
  );
}
