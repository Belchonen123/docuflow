"use client";

import type { DashboardRow } from "./DocumentRow";
import { DocumentRow } from "./DocumentRow";
import Link from "next/link";

export function DocumentList({
  rows,
  creatorEmail,
  pendingRedlineCounts,
}: {
  rows: DashboardRow[];
  creatorEmail: string;
  pendingRedlineCounts?: Record<string, number>;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 bg-white px-6 py-14 text-center shadow-card">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-neutral-100 text-neutral-500">
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M7 3h7l4 4v14H7V3Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M14 3v5h5M9 12h6M9 16h4"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <h2 className="mt-4 text-base font-semibold text-neutral-950">
          No documents found
        </h2>
        <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-neutral-600">
          Try a different filter or upload a PDF to start a new signing packet.
        </p>
        <Link
          href="/upload"
          className="mt-5 inline-flex min-h-[40px] items-center justify-center rounded-lg bg-neutral-950 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
        >
          Upload PDF
        </Link>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-card">
      {rows.map((row) => (
        <DocumentRow
          key={row.document._id}
          row={row}
          creatorEmail={creatorEmail}
          pendingRedlineCount={
            pendingRedlineCounts?.[String(row.document._id)]
          }
        />
      ))}
    </div>
  );
}
