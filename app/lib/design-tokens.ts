/**
 * Typed design tokens mirrored in `tailwind.config.ts`.
 * Brand primary aligns with Tailwind `blue-600` (#2563eb).
 */

/** Full brand scale (Tailwind blue palette). */
export const brand = {
  50: "#eff6ff",
  100: "#dbeafe",
  200: "#bfdbfe",
  300: "#93c5fd",
  400: "#60a5fa",
  500: "#3b82f6",
  600: "#2563eb",
  700: "#1d4ed8",
  800: "#1e40af",
  900: "#1e3a8a",
  950: "#172554",
} as const;

export type BrandShade = keyof typeof brand;

/** Neutral scale (Tailwind neutral). */
export const neutral = {
  50: "#fafafa",
  100: "#f5f5f5",
  200: "#e5e5e5",
  300: "#d4d4d4",
  400: "#a3a3a3",
  500: "#737373",
  600: "#525252",
  700: "#404040",
  800: "#262626",
  900: "#171717",
  950: "#0a0a0a",
} as const;

/** Semantic accents — pair with fg/bg utilities from Tailwind theme. */
export const semantic = {
  success: {
    DEFAULT: "#10b981",
    foreground: "#064e3b",
    muted: "#ecfdf5",
    border: "#a7f3d0",
  },
  warning: {
    DEFAULT: "#f59e0b",
    foreground: "#78350f",
    muted: "#fffbeb",
    border: "#fcd34d",
  },
  danger: {
    DEFAULT: "#ef4444",
    foreground: "#7f1d1d",
    muted: "#fef2f2",
    border: "#fecaca",
  },
  info: {
    DEFAULT: "#3b82f6",
    foreground: "#1e3a8a",
    muted: "#eff6ff",
    border: "#bfdbfe",
  },
} as const;

/**
 * Spacing scale aligned with Tailwind default spacing (rem × 4px root).
 * Values are CSS lengths for reference outside Tailwind class strings.
 */
export const spacing = {
  0: "0px",
  px: "1px",
  0.5: "0.125rem",
  1: "0.25rem",
  2: "0.5rem",
  3: "0.75rem",
  4: "1rem",
  5: "1.25rem",
  6: "1.5rem",
  8: "2rem",
  10: "2.5rem",
  12: "3rem",
  16: "4rem",
  20: "5rem",
  24: "6rem",
} as const;

/** Shadow definitions registered as `shadow-card`, `shadow-popover`, `shadow-modal`. */
export const shadows = {
  card: "0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.06)",
  popover:
    "0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.06)",
  modal:
    "0 25px 50px -12px rgb(0 0 0 / 0.18), 0 12px 24px -8px rgb(0 0 0 / 0.12)",
} as const;
