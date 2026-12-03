"use client";

import { cn } from "@/app/lib/cn";
import type { SignatureFieldType } from "@/app/lib/fieldSizes";

/** Palette entries — extend here when new field types are added. */
export const FIELD_PALETTE_ITEMS: {
  type: SignatureFieldType;
  label: string;
}[] = [
  { type: "signature", label: "Signature" },
  { type: "initial", label: "Initial" },
  { type: "date", label: "Date" },
  { type: "text", label: "Text" },
  { type: "checkbox", label: "Checkbox" },
  { type: "radio", label: "Radio" },
  { type: "dropdown", label: "Dropdown" },
  { type: "attachment", label: "Attachment" },
  { type: "formula", label: "Formula" },
  { type: "payment", label: "Payment" },
];

function FieldIcon({ type }: { type: SignatureFieldType }) {
  const cls = "h-5 w-5 shrink-0 text-current";
  switch (type) {
    case "signature":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L7.5 21H3v-4.5L14.732 3.732z" />
        </svg>
      );
    case "initial":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
        </svg>
      );
    case "date":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      );
    case "text":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h16" />
        </svg>
      );
    case "checkbox":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case "radio":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <circle cx="12" cy="12" r="8" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="4" fill="currentColor" />
        </svg>
      );
    case "dropdown":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 8h16M4 16h10M4 12h16" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M18 13l-3 3-3-3" />
        </svg>
      );
    case "attachment":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
        </svg>
      );
    case "formula":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 7h6l-2 10M9 17h6M7 4h10" />
        </svg>
      );
    case "payment":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    default:
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
  }
}

export type FieldPaletteProps = {
  selectedType: SignatureFieldType;
  /** Chip tap / quick tap without drag — selects type for tap-to-place on canvas. */
  onSelectType: (t: SignatureFieldType) => void;
  /** Pointer down on a chip — parent attaches global listeners for drag vs tap. */
  onChipPointerDown: (t: SignatureFieldType, e: React.PointerEvent) => void;
  disabled?: boolean;
  layout: "vertical" | "horizontal";
  className?: string;
};

export function FieldPalette({
  selectedType,
  onSelectType,
  onChipPointerDown,
  disabled,
  layout,
  className,
}: FieldPaletteProps) {
  const vertical = layout === "vertical";

  return (
    <div
      role="listbox"
      aria-label="Field types"
      className={cn(
        vertical
          ? "flex flex-col gap-2"
          : "-mx-1 flex gap-2 overflow-x-auto px-1 pb-1",
        className,
      )}
    >
      {FIELD_PALETTE_ITEMS.map(({ type, label }) => {
        const active = selectedType === type;
        return (
          <button
            key={type}
            type="button"
            role="option"
            aria-selected={active}
            disabled={disabled}
            title={label}
            tabIndex={0}
            onPointerDown={(e) => {
              if (disabled) return;
              if (e.button !== 0) return;
              onChipPointerDown(type, e);
            }}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectType(type);
              }
            }}
            className={cn(
              "flex shrink-0 cursor-grab items-center gap-2 rounded-xl border bg-white text-left transition-colors select-none touch-manipulation active:cursor-grabbing",
              vertical
                ? "min-h-[44px] w-full px-3 py-2.5 lg:min-w-[10rem]"
                : "min-h-[44px] min-w-[46px] flex-col justify-center px-2 py-1.5 sm:flex-row sm:min-w-0 sm:px-3 sm:py-2",
              active
                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                : "border-neutral-200 text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50",
              disabled && "cursor-not-allowed opacity-50",
            )}
          >
            <FieldIcon type={type} />
            <span
              className={cn(
                "text-[11px] font-semibold leading-tight sm:text-xs",
                vertical ? "" : "max-w-[4rem] text-center sm:max-w-none",
              )}
            >
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
