"use client";

import dynamic from "next/dynamic";

/** Loads PDF.js only in the browser; use this from routes to avoid pdfjs in the server bundle. */
export const PDFViewer = dynamic(
  () => import("./PDFViewer").then((m) => m.PDFViewer),
  {
    ssr: false,
    loading: () => (
      <div
        className="rounded-lg border border-zinc-200 bg-zinc-50 p-8 text-center text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
        role="status"
        aria-live="polite"
      >
        Loading PDF viewer…
      </div>
    ),
  },
);
