import { cn } from "@/app/lib/cn";
import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonVariantsOptions = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
};

export function buttonVariants({
  variant = "primary",
  size = "md",
  className,
}: ButtonVariantsOptions = {}) {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
    variant === "primary" &&
      "bg-neutral-950 text-white shadow-sm hover:bg-neutral-800 active:bg-neutral-900",
    variant === "secondary" &&
      "border border-neutral-300 bg-white text-neutral-800 shadow-sm hover:border-neutral-400 hover:bg-neutral-50 active:bg-neutral-100",
    variant === "ghost" &&
      "text-neutral-700 hover:bg-neutral-100 active:bg-neutral-200",
    variant === "danger" &&
      "bg-red-600 text-white shadow-sm hover:bg-red-700 active:bg-red-800",
    size === "sm" &&
      "min-h-[44px] px-4 py-2.5 text-xs md:min-h-8 md:px-3 md:py-1.5",
    size === "md" &&
      "min-h-[44px] px-4 py-2.5 text-sm md:min-h-10 md:px-3 md:py-2",
    size === "lg" &&
      "min-h-[44px] px-5 py-2.5 text-base md:min-h-11 md:px-5 md:py-2.5",
    className,
  );
}

function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn("h-4 w-4 animate-spin", className)}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

export function Button({
  className,
  variant = "primary",
  size = "md",
  loading,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonVariants({ variant, size, className })}
      disabled={disabled ?? loading}
      aria-busy={loading ? true : undefined}
      {...props}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}
