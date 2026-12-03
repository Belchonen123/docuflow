"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Badge } from "@/app/components/ui/Badge";
import { RECIPIENT_DOT_CLASSES } from "@/app/lib/recipientColors";
import { countHighSeverityRisks } from "@/app/lib/riskAnalysis";
import { formatRelativeTime } from "@/app/lib/time";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export type DashboardRow = {
  document: Doc<"documents">;
  recipients: Doc<"recipients">[];
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function rowHref(doc: Doc<"documents">): string {
  return doc.status === "draft"
    ? `/editor/${doc._id}`
    : `/document/${doc._id}`;
}

function nextAction(doc: Doc<"documents">): { label: string; href: string; tone: "primary" | "neutral" | "success" } {
  if (doc.status === "draft") {
    return {
      label: "Prepare and send",
      href: `/editor/${doc._id}`,
      tone: "primary",
    };
  }
  if (doc.status === "completed") {
    return {
      label: "View completed packet",
      href: `/document/${doc._id}`,
      tone: "success",
    };
  }
  if (doc.status === "sent" || doc.status === "partially_signed") {
    return {
      label: "Track progress",
      href: `/document/${doc._id}`,
      tone: "primary",
    };
  }
  return {
    label: "View details",
    href: `/document/${doc._id}`,
    tone: "neutral",
  };
}

function recipientProgress(recipients: Doc<"recipients">[]): {
  signed: number;
  total: number;
  waitingLabel: string;
} {
  const total = recipients.length;
  const signed = recipients.filter((r) => r.status === "signed").length;
  const waiting = recipients.find((r) =>
    r.status === "notified" || r.status === "viewed" || r.status === "pending",
  );
  return {
    signed,
    total,
    waitingLabel: waiting ? `Waiting on ${waiting.name}` : total > 0 ? "All signers complete" : "No signers yet",
  };
}

export function DocumentRow({
  row,
  creatorEmail,
  pendingRedlineCount,
}: {
  row: DashboardRow;
  creatorEmail: string;
  pendingRedlineCount?: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const doc = row.document;
  const voidDocument = useMutation(api.documents.voidDocument);

  const href = rowHref(doc);
  const highRiskCount =
    doc.status === "draft" ? countHighSeverityRisks(doc.aiAnalysis) : 0;
  const canVoid = doc.status !== "voided" && doc.status !== "completed";
  const showDownload = doc.status === "completed";
  const showEdit = doc.status === "draft";
  const showView = doc.status !== "draft";
  const action = nextAction(doc);
  const progress = recipientProgress(row.recipients);
  const progressPct =
    progress.total > 0 ? Math.round((progress.signed / progress.total) * 100) : 0;

  const onRowClick = () => {
    router.push(href);
  };

  const onVoid = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canVoid) return;
    if (
      !window.confirm(
        `Void "${doc.title}"? People who have not signed yet will be notified by email.`,
      )
    ) {
      return;
    }
    try {
      await voidDocument({
        documentId: doc._id as Id<"documents">,
      });
      toast.success("Document voided");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not void document",
      );
    }
  };

  const onDownload = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const href = `/api/download/${doc._id}?token=${encodeURIComponent(creatorEmail)}`;
    window.open(href, "_blank", "noopener,noreferrer");
  };

  const visible = row.recipients.slice(0, 3);
  const extra = row.recipients.length - visible.length;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onRowClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onRowClick();
        }
      }}
      className="group relative grid cursor-pointer gap-4 border-b border-neutral-100 bg-white px-4 py-4 transition-all last:border-b-0 hover:bg-neutral-50/80 hover:shadow-[inset_3px_0_0_#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(15rem,0.9fr)_auto] lg:items-center lg:gap-6"
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="min-w-0 truncate text-sm font-semibold text-neutral-950 md:text-base">
            {doc.title}
          </p>
          {highRiskCount > 0 ? (
            <Link
              href={`/editor/${doc._id}?panel=risk`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex shrink-0 items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white hover:bg-red-700"
              title={`${highRiskCount} high-severity clause risk${highRiskCount === 1 ? "" : "s"} - open editor`}
            >
              Risk {highRiskCount}
            </Link>
          ) : null}
          {doc.status === "draft" &&
          pendingRedlineCount !== undefined &&
          pendingRedlineCount > 0 ? (
            <Link
              href={`/editor/${doc._id}?panel=redlines`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex shrink-0 items-center rounded-full bg-fuchsia-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white hover:bg-fuchsia-700"
              title={`${pendingRedlineCount} pending AI redline${pendingRedlineCount === 1 ? "" : "s"} - open editor`}
            >
              Redlines {pendingRedlineCount}
            </Link>
          ) : null}
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-neutral-500">
          <span className="max-w-full truncate">{doc.originalFilename}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatRelativeTime(doc._creationTime)}</span>
        </div>
        <p className="mt-2 inline-flex max-w-full rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-700">
          {doc.status === "draft"
            ? row.recipients.length > 0
              ? `${row.recipients.length} signer${row.recipients.length === 1 ? "" : "s"} ready for setup`
              : "Add fields and recipients before sending"
            : progress.waitingLabel}
        </p>
      </div>

      <div className="min-w-0 rounded-lg border border-neutral-200 bg-gradient-to-b from-white to-neutral-50 p-3 shadow-[0_1px_0_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Recipients
            </p>
            <p className="mt-1 text-sm font-semibold text-neutral-900">
              {progress.total === 0
                ? "No one assigned"
                : `${progress.signed}/${progress.total} signed`}
            </p>
          </div>
          <div className="flex -space-x-2">
            {visible.map((r, i) => (
              <span
                key={r._id}
                title={`${r.name} · ${r.status}`}
                className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-[10px] font-semibold text-white ${r.status === "signed" ? "bg-emerald-600" : RECIPIENT_DOT_CLASSES[i % RECIPIENT_DOT_CLASSES.length]}`}
              >
                {r.status === "signed" ? "✓" : initials(r.name)}
              </span>
            ))}
            {extra > 0 ? (
              <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-neutral-200 text-[10px] font-semibold text-neutral-700">
                +{extra}
              </span>
            ) : null}
          </div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-200">
          <div
            className="h-full rounded-full bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.35)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
        <Badge documentStatus={doc.status} className="justify-center self-start sm:self-auto" />

        <Link
          href={action.href}
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex min-h-[44px] w-full items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold shadow-sm transition sm:w-auto sm:px-3 sm:py-2 sm:text-xs ${
            action.tone === "success"
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : action.tone === "primary"
                ? "bg-neutral-950 text-white hover:bg-neutral-800"
                : "border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50"
          }`}
        >
          {action.label}
        </Link>

        <div
          className="flex flex-wrap items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          {showEdit ? (
            <Link
              href={`/editor/${doc._id}`}
              className="inline-flex min-h-[40px] items-center rounded-md px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 sm:min-h-0 sm:px-2 sm:py-1 sm:text-xs"
            >
              Edit
            </Link>
          ) : null}
          {showView ? (
            <Link
              href={`/document/${doc._id}`}
              className="inline-flex min-h-[40px] items-center rounded-md px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 sm:min-h-0 sm:px-2 sm:py-1 sm:text-xs"
            >
              View
            </Link>
          ) : null}
          {showDownload ? (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex min-h-[40px] items-center rounded-md px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 sm:min-h-0 sm:px-2 sm:py-1 sm:text-xs"
            >
              Download
            </button>
          ) : null}
          {canVoid ? (
            <button
              type="button"
              onClick={onVoid}
              className="inline-flex min-h-[40px] items-center rounded-md px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 sm:min-h-0 sm:px-2 sm:py-1 sm:text-xs"
            >
              Void
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
