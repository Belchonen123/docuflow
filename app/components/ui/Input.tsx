import { cn } from "@/app/lib/cn";
import type { InputHTMLAttributes, ReactNode } from "react";
import { forwardRef, useId } from "react";

export type InputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "label" | "size"
> & {
  label?: ReactNode;
  helperText?: string;
  error?: string;
  leadingIcon?: ReactNode;
  /** Extra classes for the inner `<input />` */
  inputClassName?: string;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    helperText,
    error,
    leadingIcon,
    id,
    className,
    inputClassName,
    disabled,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? rest.name ?? autoId;

  return (
    <div className={cn("w-full", className)}>
      {label ? (
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-sm font-medium text-neutral-800"
        >
          {label}
        </label>
      ) : null}
      <div className="relative">
        {leadingIcon ? (
          <span
            className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-neutral-500"
            aria-hidden
          >
            {leadingIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            error
              ? `${inputId}-error`
              : helperText
                ? `${inputId}-helper`
                : undefined
          }
          className={cn(
            "w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-neutral-900 shadow-sm outline-none transition-colors placeholder:text-neutral-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-500",
            leadingIcon ? "pl-10" : null,
            error
              ? "border-red-400 focus:border-red-500 focus:ring-red-500/20"
              : "border-neutral-300",
            inputClassName,
          )}
          {...rest}
        />
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="mt-1.5 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${inputId}-helper`} className="mt-1.5 text-xs text-neutral-500">
          {helperText}
        </p>
      ) : null}
    </div>
  );
});
