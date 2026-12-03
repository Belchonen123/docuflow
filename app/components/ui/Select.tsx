import { cn } from "@/app/lib/cn";
import type { SelectHTMLAttributes } from "react";
import { forwardRef, useId } from "react";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  helperText?: string;
  error?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      label,
      helperText,
      error,
      id,
      className,
      disabled,
      children,
      ...rest
    },
    ref,
  ) {
    const autoId = useId();
    const selectId = id ?? rest.name ?? autoId;

    return (
      <div className={cn("w-full", className)}>
        {label ? (
          <label
            htmlFor={selectId}
            className="mb-1.5 block text-sm font-medium text-neutral-800"
          >
            {label}
          </label>
        ) : null}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={
              error
                ? `${selectId}-error`
                : helperText
                  ? `${selectId}-helper`
                  : undefined
            }
            className={cn(
              "w-full appearance-none rounded-lg border bg-white py-2 pl-3 pr-10 text-sm text-neutral-900 shadow-sm outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60",
              error
                ? "border-red-400 focus:border-red-500 focus:ring-red-500/20"
                : "border-neutral-300",
            )}
            {...rest}
          >
            {children}
          </select>
          <span
            className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-neutral-500"
            aria-hidden
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </div>
        {error ? (
          <p
            id={`${selectId}-error`}
            className="mt-1.5 text-sm text-red-600"
            role="alert"
          >
            {error}
          </p>
        ) : helperText ? (
          <p id={`${selectId}-helper`} className="mt-1.5 text-xs text-neutral-500">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
