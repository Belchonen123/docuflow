"use client";

import type { Doc } from "@/convex/_generated/dataModel";
import {
  computeSigningProgressMetrics,
  scrollToSigningFieldPage,
  type SigningProgressInput,
} from "@/app/lib/signingProgressUtils";

type FieldDoc = Doc<"signatureFields">;

type Props = {
  variant: "desktop" | "mobile-guided";
  sortedFields: FieldDoc[];
  progressInput: Omit<SigningProgressInput, "fieldsOrdered">;
  guidedStepDisplay?: number;
  className?: string;
};

export function SigningProgress({
  variant,
  sortedFields,
  progressInput,
  guidedStepDisplay,
  className,
}: Props) {
  const metrics = computeSigningProgressMetrics({
    ...progressInput,
    fieldsOrdered: sortedFields,
  });
  const { percent, requiredAllDone, filledByFieldId } = metrics;

  if (sortedFields.length === 0) return null;

  if (variant === "mobile-guided") {
    const step = guidedStepDisplay ?? 1;
    const n = sortedFields.length;
    return (
      <div
        className={`border-b border-neutral-200 bg-neutral-50/95 px-4 py-2 text-center text-xs font-medium text-neutral-700 ${className ?? ""}`}
        role="status"
        aria-live="polite"
      >
        Field {Math.min(step, n)} of {n} · {percent}%
      </div>
    );
  }

  const barColor = requiredAllDone ? "bg-emerald-500" : "bg-blue-600";

  return (
    <div
      className={`pointer-events-auto border-b border-neutral-200 bg-white/95 backdrop-blur ${className ?? ""}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={`Signing progress ${percent} percent`}
    >
      <div className="flex h-1.5 w-full overflow-hidden bg-neutral-100">
        <div
          className={`h-full transition-all duration-300 ease-out ${barColor}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="flex items-center gap-2 px-3 py-1.5">
        <span className="shrink-0 text-[11px] tabular-nums text-neutral-600">
          {percent}%
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5">
          {sortedFields.map((f) => {
            const filled = filledByFieldId[f._id];
            const opt = !f.required;
            return (
              <button
                key={f._id}
                type="button"
                title={`Go to page ${f.page}`}
                aria-label={`Field ${f.type}${f.required ? ", required" : ", optional"}${filled ? ", completed" : ", incomplete"}`}
                className={`shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                  opt ? "h-2 w-2 opacity-90" : "h-2.5 w-2.5"
                } ${
                  filled
                    ? requiredAllDone
                      ? "bg-emerald-500"
                      : "bg-blue-600"
                    : "bg-neutral-300"
                }`}
                onMouseEnter={() => scrollToSigningFieldPage(f)}
                onFocus={() => scrollToSigningFieldPage(f)}
                onClick={() => scrollToSigningFieldPage(f)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
