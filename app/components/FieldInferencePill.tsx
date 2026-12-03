"use client";

import { cn } from "@/app/lib/cn";
import type { Id } from "@/convex/_generated/dataModel";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

const SPARKLE_ICON = (
  <span className="text-sm leading-none" aria-hidden>
    ✨
  </span>
);

export type FieldInferencePillProps = {
  fieldId: Id<"signatureFields">;
  suggestedLabel: string;
  onApply: () => void;
  onDismiss: () => void;
};

export function FieldInferencePill({
  fieldId,
  suggestedLabel,
  onApply,
  onDismiss,
}: FieldInferencePillProps) {
  const [mobile, setMobile] = useState(false);
  const [fixedPos, setFixedPos] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    const q = window.matchMedia("(max-width: 639px)");
    const sync = () => setMobile(q.matches);
    sync();
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => dismissRef.current(), 8000);
    return () => window.clearTimeout(t);
  }, [fieldId]);

  const updateAnchor = useCallback(() => {
    const el = document.querySelector(
      `[data-field-id="${fieldId as string}"]`,
    ) as HTMLElement | null;
    if (!el) {
      setFixedPos(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const top = r.bottom + 8;
    setFixedPos({
      left: cx,
      top,
      width: Math.min(320, Math.max(220, r.width)),
    });
  }, [fieldId]);

  useLayoutEffect(() => {
    updateAnchor();
    window.addEventListener("scroll", updateAnchor, true);
    window.addEventListener("resize", updateAnchor);
    return () => {
      window.removeEventListener("scroll", updateAnchor, true);
      window.removeEventListener("resize", updateAnchor);
    };
  }, [fieldId, updateAnchor]);

  const inner = (
    <div
      className={cn(
        "toast-enter flex max-w-[min(320px,calc(100vw-2rem))] flex-wrap items-center gap-2 rounded-xl border border-brand-700/20 bg-brand-600 px-3 py-2 text-xs font-medium text-white shadow-lg ring-1 ring-white/10",
        mobile ? "w-full" : "w-[min(320px,calc(100vw-2rem))]",
      )}
      role="status"
    >
      <span className="inline-flex items-center gap-1.5">
        {SPARKLE_ICON}
        <span className="font-semibold">AI suggests:</span>
        <span className="opacity-95">{suggestedLabel}</span>
      </span>
      <span className="ml-auto flex shrink-0 gap-2">
        <button
          type="button"
          className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25"
          onClick={() => onApply()}
        >
          Apply
        </button>
        <button
          type="button"
          className="rounded-md px-2 py-1 font-semibold text-white/90 hover:bg-white/10"
          onClick={() => onDismiss()}
        >
          Dismiss
        </button>
      </span>
    </div>
  );

  const pillBody =
    mobile ? (
      <div className="pointer-events-auto fixed bottom-4 left-4 right-4 z-[200] pb-safe">
        {inner}
      </div>
    ) : fixedPos ? (
      <div
        className="pointer-events-none fixed z-[200]"
        style={{
          left: fixedPos.left,
          top: fixedPos.top,
          transform: "translateX(-50%)",
        }}
      >
        <div className="pointer-events-auto" style={{ width: fixedPos.width }}>
          {inner}
        </div>
      </div>
    ) : null;

  if (typeof document === "undefined") return null;
  if (!pillBody) return null;
  return createPortal(pillBody, document.body);
}
