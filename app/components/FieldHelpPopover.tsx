"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { FIELD_SHORT_LABEL } from "@/app/lib/fieldSizes";
import { fieldHelpCopy } from "@/app/lib/fieldHelpDefaults";

type FieldDoc = Doc<"signatureFields">;

type Props = {
  field: FieldDoc;
  compact?: boolean;
  /** Optional: open ClauseExplainer from signing UI */
  onExplainClause?: (field: FieldDoc) => void;
};

export function FieldHelpPopover({
  field,
  compact,
  onExplainClause,
}: Props) {
  const panelId = useId();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((v) => !v), []);

  const label =
    FIELD_SHORT_LABEL[field.type as keyof typeof FIELD_SHORT_LABEL] ??
    field.type;
  const req = field.required ? "required" : "optional";

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (btnRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      close();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        btnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey as unknown as EventListener);
    return () =>
      document.removeEventListener(
        "keydown",
        onKey as unknown as EventListener,
      );
  }, [open, close]);

  const help = fieldHelpCopy(field);

  const btnCls = compact
    ? "pointer-events-auto flex h-5 min-h-[20px] min-w-[20px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-neutral-300 bg-white px-1 text-[10px] font-bold leading-none text-neutral-700 shadow-sm hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1"
    : "pointer-events-auto inline-flex h-6 min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-neutral-300 bg-white px-1.5 text-[11px] font-bold leading-none text-neutral-700 shadow-sm hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1";

  return (
    <span className="relative inline-flex align-middle">
      <button
        ref={btnRef}
        type="button"
        className={btnCls}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={`What is this field? ${label}, ${req}`}
        title="What is this?"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          toggle();
        }}
        onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            e.stopPropagation();
            e.preventDefault();
            toggle();
          }
        }}
      >
        ?
      </button>
      {open ? (
        <span
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${panelId}-title`}
          tabIndex={-1}
          className={
            compact
              ? "absolute right-0 top-[calc(100%+6px)] z-[80] min-w-[min(18rem,88vw)] max-w-xs rounded-lg border border-neutral-200 bg-white px-3 py-2 text-left text-[11px] leading-snug text-neutral-800 shadow-lg"
              : "absolute left-0 top-[calc(100%+8px)] z-[80] min-w-[min(20rem,92vw)] max-w-sm rounded-lg border border-neutral-200 bg-white px-3 py-3 text-left text-sm leading-relaxed text-neutral-800 shadow-lg"
          }
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
              btnRef.current?.focus();
            }
          }}
        >
          <span id={`${panelId}-title`} className="sr-only">
            Help for {label} ({req})
          </span>
          <p>{help}</p>
          {(field.type === "signature" || field.type === "initial") &&
          onExplainClause ? (
            <button
              type="button"
              className="mt-2 text-xs font-semibold text-blue-700 underline hover:text-blue-800"
              onClick={(e) => {
                e.stopPropagation();
                onExplainClause(field);
                close();
              }}
            >
              Explain this page with AI
            </button>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
