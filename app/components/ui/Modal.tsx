"use client";

import { cn } from "@/app/lib/cn";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Must match the `id` of the modal heading for `aria-labelledby`. */
  titleId: string;
  /** Extra classes on the outer fixed wrapper (centering / padding). */
  className?: string;
  overlayClassName?: string;
  /** Classes on the dialog panel (rounded box). */
  panelClassName?: string;
  closeOnOverlayClick?: boolean;
};

export function Modal({
  open,
  onClose,
  children,
  titleId,
  className,
  overlayClassName,
  panelClassName,
  closeOnOverlayClick = true,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const panel = panelRef.current;

    const nodes = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const prevFocus = document.activeElement as HTMLElement | null;

    queueMicrotask(() => first?.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || nodes.length === 0) return;
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    panel.addEventListener("keydown", onKeyDown);
    return () => {
      panel.removeEventListener("keydown", onKeyDown);
      if (prevFocus?.focus) prevFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  const content = (
    <div
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6",
        className,
      )}
      role="presentation"
    >
      <button
        type="button"
        className={cn("fixed inset-0 z-0 bg-black/45", overlayClassName)}
        aria-hidden
        tabIndex={-1}
        onClick={closeOnOverlayClick ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex max-h-[90vh] w-full flex-col overflow-y-auto rounded-xl border border-neutral-200 bg-white shadow-modal outline-none",
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
