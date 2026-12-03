import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";
import { brand, semantic, shadows } from "./app/lib/design-tokens";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        brand,
        semantic: {
          success: semantic.success.DEFAULT,
          "success-fg": semantic.success.foreground,
          "success-muted": semantic.success.muted,
          "success-border": semantic.success.border,
          warning: semantic.warning.DEFAULT,
          "warning-fg": semantic.warning.foreground,
          "warning-muted": semantic.warning.muted,
          "warning-border": semantic.warning.border,
          danger: semantic.danger.DEFAULT,
          "danger-fg": semantic.danger.foreground,
          "danger-muted": semantic.danger.muted,
          "danger-border": semantic.danger.border,
          info: semantic.info.DEFAULT,
          "info-fg": semantic.info.foreground,
          "info-muted": semantic.info.muted,
          "info-border": semantic.info.border,
        },
      },
      boxShadow: {
        card: shadows.card,
        popover: shadows.popover,
        modal: shadows.modal,
      },
      fontFamily: {
        sans: ["var(--font-sans)", ...defaultTheme.fontFamily!.sans!],
      },
    },
  },
  plugins: [],
};

export default config;
