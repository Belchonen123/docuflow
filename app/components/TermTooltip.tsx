"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

type Props = {
  definition: string;
  /** Matched surface text or glossary heading */
  termLabel?: string;
  children: ReactNode;
};

/**
 * Inline glossary chip with dotted underline. Hover/focus opens a plain-language definition popover.
 * Keyboard: Tab to button, Enter/Space to open, Escape to close.
 */
export function TermTooltip({
  definition,
  termLabel = "Legal term",
  children,
}: Props) {
  const panelId = useId();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((v) => !v), []);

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
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        btnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  const onBtnKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  };

  return (
    <span className="relative inline">
      <button
        ref={btnRef}
        type="button"
        className="cursor-help border-b border-dotted border-neutral-500 bg-transparent p-0 font-inherit text-inherit underline-offset-2 hover:border-neutral-700 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={`${termLabel}: glossary`}
        onMouseEnter={() => {
          if (
            typeof window !== "undefined" &&
            window.matchMedia("(hover: hover) and (pointer: fine)").matches
          ) {
            setOpen(true);
          }
        }}
        onMouseLeave={() => {
          if (
            typeof window !== "undefined" &&
            window.matchMedia("(hover: hover) and (pointer: fine)").matches
          ) {
            setOpen(false);
          }
        }}
        onClick={(e) => {
          e.preventDefault();
          toggle();
        }}
        onKeyDown={onBtnKeyDown}
      >
        {children}
      </button>
      {open ? (
        <span
          ref={panelRef}
          id={panelId}
          role="tooltip"
          tabIndex={-1}
          className="absolute left-0 top-[calc(100%+6px)] z-50 min-w-[min(18rem,92vw)] max-w-xs rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs leading-snug text-neutral-800 shadow-lg"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
              btnRef.current?.focus();
            }
          }}
        >
          <span className="sr-only">{termLabel}. </span>
          {definition}
        </span>
      ) : null}
    </span>
  );
}
