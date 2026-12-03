"use client";

import { cn } from "@/app/lib/cn";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export type RedlineOverlayItem = {
  id: string;
  type: "insert" | "delete" | "modify";
  severity: "low" | "medium" | "high";
  anchorText: string;
  originalText?: string;
  proposedText?: string;
  reasoning: string;
  location: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

function badgeChar(type: "insert" | "delete" | "modify"): string {
  switch (type) {
    case "insert":
      return "+";
    case "delete":
      return "−";
    default:
      return "≠";
  }
}

type Props = {
  pageNumber: number;
  items: RedlineOverlayItem[];
};

export function RedlineOverlay({
  pageNumber,
  items,
}: Props): JSX.Element | null {
  const [openMobileId, setOpenMobileId] = useState<string | null>(null);
  const hideTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hideTapTimer.current) clearTimeout(hideTapTimer.current);
    };
  }, []);

  const onToggleTap = useCallback((id: string) => {
    setOpenMobileId((prev) => (prev === id ? null : id));
    if (hideTapTimer.current) clearTimeout(hideTapTimer.current);
    hideTapTimer.current = setTimeout(() => setOpenMobileId(null), 4500);
  }, []);

  const filtered = items.filter((b) => {
    const aiPage = Math.max(0, Math.floor(b.location.page));
    return aiPage === pageNumber - 1;
  });

  if (filtered.length === 0) return null;

  return (
    <>
      {filtered.map((b) => {
        const popOpen = openMobileId === b.id;

        return (
          <div
            key={b.id}
            className="group absolute box-border"
            style={{
              left: `${b.location.x}%`,
              top: `${b.location.y}%`,
              width: `${b.location.width}%`,
              height: `${b.location.height}%`,
            }}
          >
            <button
              type="button"
              aria-label={`Redline ${b.type}: ${b.anchorText.slice(0, 80)}`}
              className="relative h-full w-full rounded-sm border-2 border-dashed border-fuchsia-500 bg-fuchsia-500/10 outline-none dark:border-fuchsia-400"
              style={{ pointerEvents: "auto" }}
              onClick={() => onToggleTap(b.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggleTap(b.id);
                }
              }}
            >
              <span
                className="absolute -left-1 -top-2 flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-fuchsia-600 px-1 text-xs font-bold text-white shadow dark:bg-fuchsia-500"
                aria-hidden
              >
                {badgeChar(b.type)}
              </span>
            </button>
            <div
              role="tooltip"
              className={cn(
                "pointer-events-none absolute left-1/2 z-[25] min-w-[min(20rem,calc(100vw-2rem))] max-w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-neutral-200 bg-white p-3 text-left text-xs shadow-xl ring-1 ring-black/5 dark:border-zinc-700 dark:bg-zinc-900 dark:ring-white/10",
                "top-full mt-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100",
                popOpen ? "pointer-events-auto opacity-100" : "",
              )}
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-fuchsia-700 dark:text-fuchsia-300">
                {b.type} · {b.severity}
              </p>
              <p className="mt-1 font-medium text-neutral-900 dark:text-zinc-100">
                Anchor: {b.anchorText}
              </p>
              <DiffBlock
                type={b.type}
                originalText={b.originalText}
                proposedText={b.proposedText}
              />
              <p className="mt-2 border-t border-neutral-100 pt-2 text-neutral-700 dark:border-zinc-700 dark:text-zinc-300">
                {b.reasoning}
              </p>
            </div>
          </div>
        );
      })}
    </>
  );
}

function DiffBlock({
  type,
  originalText,
  proposedText,
}: {
  type: "insert" | "delete" | "modify";
  originalText?: string;
  proposedText?: string;
}) {
  if (type === "insert") {
    return (
      <div className="mt-2 rounded bg-emerald-50 p-2 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100">
        <span className="font-semibold">Insert: </span>
        {proposedText ?? "—"}
      </div>
    );
  }
  if (type === "delete") {
    return (
      <div className="mt-2 rounded bg-red-50 p-2 text-red-900 line-through dark:bg-red-950/40 dark:text-red-100">
        <span className="font-semibold">Remove: </span>
        {originalText ?? "—"}
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      {originalText ? (
        <div className="rounded bg-red-50 p-2 text-red-900 line-through decoration-red-600 dark:bg-red-950/35 dark:text-red-100">
          <span className="font-semibold">Original: </span>
          {originalText}
        </div>
      ) : null}
      {proposedText ? (
        <div className="rounded bg-emerald-50 p-2 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100">
          <span className="font-semibold">Proposed: </span>
          {proposedText}
        </div>
      ) : null}
    </div>
  );
}

/** Map Convex redline docs to overlay boxes (pending only). */
export function redlinesToOverlayItems(
  rows: Doc<"redlines">[],
): RedlineOverlayItem[] {
  return rows
    .filter((r) => r.status === "pending")
    .map((r) => ({
      id: r._id as string,
      type: r.type,
      severity: r.severity,
      anchorText: r.anchorText,
      originalText: r.originalText,
      proposedText: r.proposedText,
      reasoning: r.reasoning,
      location: r.location,
    }));
}
