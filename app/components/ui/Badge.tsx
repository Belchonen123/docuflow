import type { Doc } from "@/convex/_generated/dataModel";
import { cn } from "@/app/lib/cn";
import type { ReactNode } from "react";

export type DocumentStatus = Doc<"documents">["status"];

const DOCUMENT_LABEL: Record<DocumentStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_signed: "Partial",
  completed: "Completed",
  expired: "Expired",
  voided: "Voided",
};

const DOCUMENT_CLASS: Record<DocumentStatus, string> = {
  draft:
    "bg-zinc-100 text-zinc-800 ring-1 ring-inset ring-zinc-300",
  sent: "bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-200",
  partially_signed:
    "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200",
  completed:
    "bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-200",
  expired:
    "bg-zinc-100 text-zinc-500 opacity-75 ring-1 ring-inset ring-zinc-200",
  voided: "bg-red-50 text-red-800 ring-1 ring-inset ring-red-200",
};

const VARIANT_CLASS = {
  neutral:
    "bg-neutral-100 text-neutral-800 ring-1 ring-inset ring-neutral-200",
  brand:
    "bg-brand-50 text-brand-900 ring-1 ring-inset ring-brand-200",
  success:
    "bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-200",
  warning:
    "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200",
  danger: "bg-red-50 text-red-800 ring-1 ring-inset ring-red-200",
  info: "bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-200",
} as const;

export type BadgeVariant = keyof typeof VARIANT_CLASS;

export type BadgeProps = {
  children?: ReactNode;
  className?: string;
  /** Document workflow status — preset palette from the prior StatusBadge. */
  documentStatus?: DocumentStatus;
  /** Generic semantic badge when not using `documentStatus`. */
  variant?: BadgeVariant;
};

export function Badge({
  documentStatus,
  variant = "neutral",
  children,
  className,
}: BadgeProps) {
  const styles = documentStatus
    ? DOCUMENT_CLASS[documentStatus]
    : VARIANT_CLASS[variant];
  const content =
    children ??
    (documentStatus ? DOCUMENT_LABEL[documentStatus] : null);

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize",
        styles,
        className,
      )}
    >
      {content}
    </span>
  );
}
