"use client";

import { cn } from "@/app/lib/cn";
import type { RiskSeverity } from "@/app/lib/riskAnalysis";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export type RiskOverlayBox = {
  id: string;
  severity: RiskSeverity;
  description: string;
  mitigation?: string;
  clauseTitle: string;
  location: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

function severityClasses(severity: RiskSeverity): string {
  switch (severity) {
    case "high":
      return "border-red-500 border-dashed bg-red-500/15 text-red-950 dark:text-red-50";
    case "medium":
      return "border-amber-500 border-solid bg-amber-500/15 text-amber-950 dark:text-amber-50";
    default:
      return "border-blue-500 border-dotted bg-blue-500/10 text-blue-950 dark:text-blue-50";
  }
}

type Props = {
  /** PDF page number (1-indexed), matching FieldOverlay. */
  pageNumber: number;
  boxes: RiskOverlayBox[];
  /** Highlights briefly when risk navigation focuses this id. */
  pulseRiskId?: string | null;
};

export function RiskOverlay({
  pageNumber,
  boxes,
  pulseRiskId,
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

  const filtered = boxes.filter((b) => {
    const aiPage = Math.max(0, Math.floor(b.location.page));
    return aiPage === pageNumber - 1;
  });

  if (filtered.length === 0) return null;

  return (
    <>
      {filtered.map((b) => {
        const popOpen =
          openMobileId === b.id ? true : undefined /* hover drives desktop */;
        const pulse = pulseRiskId === b.id;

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
              aria-label={`Risk: ${b.clauseTitle}`}
              className={cn(
                "relative h-full w-full rounded-sm outline-none transition-[box-shadow,filter]",
                severityClasses(b.severity),
                pulse ? "animate-pulse ring-2 ring-offset-2 ring-offset-white/80" : "",
              )}
              style={{
                pointerEvents: "auto",
              }}
              onClick={() => onToggleTap(b.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggleTap(b.id);
                }
              }}
            />
            <div
              role="tooltip"
              className={cn(
                "pointer-events-none absolute left-1/2 z-[20] min-w-[min(18rem,calc(100vw-2rem))] max-w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-neutral-200 bg-white p-2.5 text-left text-xs shadow-lg ring-1 ring-black/5 dark:border-zinc-700 dark:bg-zinc-900 dark:ring-white/10",
                "top-full mt-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100",
                popOpen ? "pointer-events-auto opacity-100" : "",
              )}
            >
              <p className="font-semibold text-neutral-900 dark:text-zinc-100">
                {b.clauseTitle}
              </p>
              <p className="mt-1 text-neutral-700 dark:text-zinc-300">
                {b.description}
              </p>
              {b.mitigation ? (
                <p className="mt-2 border-t border-neutral-100 pt-2 text-neutral-600 dark:border-zinc-700 dark:text-zinc-400">
                  <span className="font-medium text-neutral-800 dark:text-zinc-200">
                    Suggested fix:{" "}
                  </span>
                  {b.mitigation}
                </p>
              ) : null}
            </div>
          </div>
        );
      })}
    </>
  );
}
