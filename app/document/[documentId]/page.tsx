"use client";

import { useToast } from "@/app/components/ToastProvider";
import { AuditTrail } from "@/app/components/AuditTrail";
import { DocumentLegalPreview } from "@/app/components/DocumentLegalPreview";
import { PDFViewer } from "@/app/components/PDFViewer";
import { RecipientProgress } from "@/app/components/RecipientProgress";
import { Badge } from "@/app/components/ui/Badge";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useAction } from "convex/react";

function formatByteHint(n: number | undefined): string {
  if (n == null || !Number.isFinite(n)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatShortDate(ms: number | undefined): string {
  if (ms == null) return "Not set";
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusAccent(status: string): string {
  if (status === "completed") return "bg-emerald-500";
  if (status === "sent" || status === "partially_signed") return "bg-blue-500";
  if (status === "expired" || status === "voided") return "bg-red-500";
  return "bg-neutral-500";
}

function severityTone(severity: string | undefined): string {
  if (severity === "high") return "border-red-200 bg-red-50 text-red-950";
  if (severity === "medium") return "border-amber-200 bg-amber-50 text-amber-950";
  return "border-neutral-200 bg-neutral-50 text-neutral-800";
}

type FieldDoc = Doc<"signatureFields">;

function hasCompletedValue(field: FieldDoc): boolean {
  const value = field.value?.trim() ?? "";
  if (field.type === "checkbox") return value === "true" || value === "false";
  if (field.type === "date" && field.autoFillToday === true && field.signedAt) {
    return true;
  }
  return value.length > 0 || field.signedAt != null;
}

function dateValue(field: FieldDoc): string {
  const value = field.value?.trim();
  if (value) return value;
  if (field.signedAt) return new Date(field.signedAt).toLocaleDateString();
  return "";
}

function renderCompletedFieldValue(field: FieldDoc) {
  const value = field.value?.trim() ?? "";
  if (field.type === "signature" || field.type === "initial") {
    if (value.startsWith("data:image/")) {
      return (
        <span
          role="img"
          aria-label={field.type === "initial" ? "Signed initials" : "Signature"}
          className="block h-full w-full bg-contain bg-center bg-no-repeat"
          style={{ backgroundImage: `url("${value}")` }}
        />
      );
    }
    return (
      <span className="flex h-full items-center justify-center font-serif text-[clamp(10px,2.2vw,24px)] italic text-neutral-950">
        {value || "Signed"}
      </span>
    );
  }
  if (field.type === "date") {
    return (
      <span className="flex h-full items-center justify-center text-[clamp(8px,1.4vw,14px)] font-semibold text-neutral-950">
        {dateValue(field)}
      </span>
    );
  }
  if (field.type === "checkbox") {
    return (
      <span className="flex h-full items-center justify-center text-[clamp(10px,2vw,18px)] font-bold text-neutral-950">
        {value === "false" ? "" : "X"}
      </span>
    );
  }
  return (
    <span className="flex h-full items-center px-1 text-[clamp(8px,1.2vw,13px)] font-semibold text-neutral-950">
      {value}
    </span>
  );
}

function CompletedFieldsOverlay({
  pageNumber,
  fields,
}: {
  pageNumber: number;
  fields: FieldDoc[];
}) {
  const pageFields = fields.filter(
    (field) => field.page === pageNumber && hasCompletedValue(field),
  );
  if (pageFields.length === 0) return null;
  return (
    <>
      {pageFields.map((field) => (
        <div
          key={field._id}
          className="absolute rounded-[3px] bg-white/75 p-[2px] shadow-[0_0_0_1px_rgba(16,185,129,0.35),0_2px_8px_rgba(15,23,42,0.18)]"
          style={{
            left: `${field.x}%`,
            top: `${field.y}%`,
            width: `${field.width}%`,
            height: `${field.height}%`,
          }}
          aria-label={`${field.type} completed`}
        >
          {renderCompletedFieldValue(field)}
        </div>
      ))}
    </>
  );
}

export default function DocumentViewPage() {
  const toast = useToast();
  const params = useParams();
  const documentId = params.documentId as string;
  const viewer = useQuery(api.viewer.viewer);

  const data = useQuery(api.documents.getDocument, {
    id: documentId as Id<"documents">,
  });

  const viewerEmail = viewer?.email?.trim() ?? "";

  const auditEvents = useQuery(
    api.documents.listAuditLog,
    viewer?.email &&
      data?.document?.createdBy.trim().toLowerCase() ===
        viewer.email.trim().toLowerCase()
      ? { documentId: documentId as Id<"documents"> }
      : "skip",
  );

  const voidDocument = useMutation(api.documents.voidDocument);
  const resendSigningInvitation = useMutation(
    api.documents.resendSigningInvitation,
  );
  const sendManualReminder = useAction(api.reminders.sendManualReminder);
  const setDocumentReminderScheduleEnabled = useMutation(
    api.reminders.setDocumentReminderScheduleEnabled,
  );
  const setRecipientRemindersStopped = useMutation(
    api.reminders.setRecipientRemindersStopped,
  );

  const regenerateCertificate = useMutation(api.documents.regenerateCertificate);

  const [voidBusy, setVoidBusy] = useState(false);
  const [certBusy, setCertBusy] = useState(false);
  const [resendBusyId, setResendBusyId] = useState<Id<"recipients"> | null>(
    null,
  );
  const [reminderBusyId, setReminderBusyId] = useState<Id<"recipients"> | null>(
    null,
  );
  const [reminderStopBusyId, setReminderStopBusyId] =
    useState<Id<"recipients"> | null>(null);
  const [docReminderToggleBusy, setDocReminderToggleBusy] = useState(false);

  const authorized = useMemo(() => {
    if (!data?.document || !viewerEmail) return false;
    return (
      data.document.createdBy.trim().toLowerCase() ===
      viewerEmail.toLowerCase()
    );
  }, [data, viewerEmail]);

  const originalPdfUrl = useQuery(
    api.documents.getDocumentPdfUrl,
    viewerEmail && data?.document && authorized
      ? { documentId: documentId as Id<"documents"> }
      : "skip",
  );

  const recipientNameById = useMemo(() => {
    const m = new Map<string, string>();
    if (!data?.recipients) return m;
    for (const r of data.recipients) {
      m.set(r._id, r.name);
    }
    return m;
  }, [data?.recipients]);

  const downloadBase =
    viewerEmail && documentId && authorized
      ? `/api/download/${documentId}?token=${encodeURIComponent(viewerEmail)}`
      : null;

  const downloadHrefCombined = downloadBase;
  const downloadHrefSigned =
    downloadBase !== null ? `${downloadBase}&signedOnly=1` : null;
  const downloadHrefCertificate =
    downloadBase !== null ? `${downloadBase}&certificate=1` : null;

  const onVoid = async () => {
    if (!data?.document || !viewerEmail || !authorized) return;
    if (
      !window.confirm(
        `Void "${data.document.title}"? Pending signers will be notified by email.`,
      )
    ) {
      return;
    }
    setVoidBusy(true);
    try {
      await voidDocument({
        documentId: data.document._id,
      });
      toast.success("Document voided");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not void document",
      );
    } finally {
      setVoidBusy(false);
    }
  };

  const onResendPending = async (recipientId: Id<"recipients">) => {
    if (!viewerEmail || !documentId || !authorized) return;
    setResendBusyId(recipientId);
    try {
      await resendSigningInvitation({
        documentId: documentId as Id<"documents">,
        recipientId,
      });
      toast.success("Invitation resent");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not resend");
    } finally {
      setResendBusyId(null);
    }
  };

  const onSendReminder = async (recipientId: Id<"recipients">) => {
    if (!viewerEmail || !documentId || !authorized) return;
    setReminderBusyId(recipientId);
    try {
      await sendManualReminder({
        documentId: documentId as Id<"documents">,
        recipientId,
      });
      toast.success("Reminder sent");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not send reminder",
      );
    } finally {
      setReminderBusyId(null);
    }
  };

  const onToggleRecipientRemindersStopped = async (
    recipientId: Id<"recipients">,
    stopped: boolean,
  ) => {
    if (!viewerEmail || !documentId || !authorized) return;
    setReminderStopBusyId(recipientId);
    try {
      await setRecipientRemindersStopped({
        documentId: documentId as Id<"documents">,
        recipientId,
        stopped,
      });
      toast.success(stopped ? "Reminders stopped for this signer" : "Reminders resumed for this signer");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update reminders");
    } finally {
      setReminderStopBusyId(null);
    }
  };

  const onToggleDocReminders = async () => {
    if (!viewerEmail || !documentId || !authorized || !data?.document) return;
    const rs = data.document.reminderSchedule;
    const enabled = rs?.enabled !== false;
    setDocReminderToggleBusy(true);
    try {
      await setDocumentReminderScheduleEnabled({
        documentId: documentId as Id<"documents">,
        enabled: !enabled,
      });
      toast.success(!enabled ? "Automatic reminders turned on" : "Automatic reminders paused");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update reminders");
    } finally {
      setDocReminderToggleBusy(false);
    }
  };

  if (viewer === undefined) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-neutral-500">
        Loading…
      </div>
    );
  }

  if (data === undefined) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-neutral-500">
        Loading…
      </div>
    );
  }

  if (!data?.document) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-neutral-700">Document not found.</p>
        <Link
          href="/"
          className="mt-4 inline-block text-blue-600 hover:underline"
        >
          Back to documents
        </Link>
      </div>
    );
  }

  if (!viewerEmail || !authorized) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-neutral-700">
          Only the document creator can view status and downloads here. This
          envelope was created under a different workspace id.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Go to home
        </Link>
      </div>
    );
  }

  const doc = data.document;
  const canVoid = doc.status === "sent" || doc.status === "partially_signed";
  const showDownload = doc.status === "completed" && downloadBase;
  const previewPdfUrl =
    doc.status === "completed" && downloadHrefSigned
      ? `${downloadHrefSigned}&preview=1&v=${encodeURIComponent(
          `${doc.signedStorageId ?? ""}:${doc.signedDocumentHash ?? ""}`,
        )}`
      : originalPdfUrl;
  const recipients = data.recipients;
  const fields = data.signatureFields;
  const signedCount = recipients.filter(
    (r) => r.status === "signed" || r.status === "skipped",
  ).length;
  const viewedCount = recipients.filter(
    (r) => r.status === "viewed" || r.status === "signed",
  ).length;
  const progressPercent =
    recipients.length === 0
      ? 0
      : Math.round((signedCount / recipients.length) * 100);
  const currentRecipient =
    recipients.find((r) =>
      r.status === "viewed" ||
      r.status === "notified" ||
      r.status === "pending"
    ) ?? recipients[0];
  const nextStep =
    doc.status === "completed"
      ? "Download the final PDF or verify the certificate."
      : doc.status === "voided"
        ? "This envelope is voided."
        : doc.status === "expired"
          ? "This envelope expired."
          : currentRecipient
            ? `${currentRecipient.name} is next to complete this document.`
            : "Open the editor to add recipients and fields.";
  const requiredFieldCount = fields.filter((f) => f.required).length;
  const completedFieldCount = fields.filter((f) => {
    const value = f.value?.trim() ?? "";
    if (f.type === "checkbox") return value === "true" || value === "false";
    if (f.type === "date" && f.autoFillToday === true && f.signedAt) return true;
    return value.length > 0 || f.signedAt != null;
  }).length;
  const riskItems = doc.aiAnalysis?.riskItems ?? [];
  const highRiskCount = riskItems.filter((r) => r.severity === "high").length;
  const mediumRiskCount = riskItems.filter((r) => r.severity === "medium").length;
  const healthLabel =
    highRiskCount > 0
      ? `${highRiskCount} high risk`
      : mediumRiskCount > 0
        ? `${mediumRiskCount} review item${mediumRiskCount === 1 ? "" : "s"}`
        : doc.aiAnalysis
          ? "Review clear"
          : "AI review pending";
  const activityCount = auditEvents?.length ?? 0;
  const workflowMode =
    doc.signingMode === "parallel" ? "Parallel routing" : "Sequential routing";

  const onRegenerateCertificate = async () => {
    if (!documentId || !authorized) return;
    if (
      !window.confirm(
        "Regenerate the Certificate of Completion PDF? This increments the certificate version.",
      )
    ) {
      return;
    }
    setCertBusy(true);
    try {
      await regenerateCertificate({
        documentId: documentId as Id<"documents">,
      });
      toast.success("Certificate regeneration scheduled");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not schedule regeneration",
      );
    } finally {
      setCertBusy(false);
    }
  };

  if (doc.status === "draft") {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-neutral-700">
          This document is still a draft. Open it in the editor to continue.
        </p>
        <Link
          href={`/editor/${doc._id}`}
          className="mt-6 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Open editor
        </Link>
      </div>
    );
  }

  const created = new Date(doc._creationTime).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white/90 px-3 py-3 shadow-sm backdrop-blur">
        <Link
          href="/"
          className="inline-flex min-h-[40px] items-center rounded-md border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Back to documents
        </Link>
        <div className="min-w-0 flex-1 text-center max-sm:hidden">
          <p className="truncate text-sm font-semibold text-neutral-900">
            {doc.title}
          </p>
          <p className="text-xs text-neutral-500">
            {workflowMode} · {progressPercent}% complete
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Link
            href={`/editor/${doc._id}`}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-md border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 sm:flex-none"
          >
            Edit setup
          </Link>
          {showDownload ? (
            <a
              href={downloadHrefCombined ?? "#"}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-md bg-neutral-950 px-4 text-sm font-semibold text-white shadow-sm hover:bg-neutral-800 sm:flex-none"
            >
              Download final
            </a>
          ) : null}
        </div>
      </div>

      <header className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-200 bg-[linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] p-4 sm:p-6 lg:p-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Deal room
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold text-neutral-800">
                <span className={`h-2 w-2 rounded-full ${statusAccent(doc.status)}`} />
                {formatStatusLabel(doc.status)}
              </span>
              <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold text-neutral-600">
                {healthLabel}
              </span>
            </div>
            <h1 className="mt-4 max-w-4xl break-words text-2xl font-semibold tracking-tight text-neutral-950 sm:text-4xl">
              {doc.title}
            </h1>
            <p className="mt-2 truncate text-sm text-neutral-500">
              {doc.originalFilename}
            </p>
          </div>
        </div>
        <div className="grid gap-0 divide-y divide-neutral-200 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {[
            ["Completion", `${progressPercent}%`, nextStep],
            ["Signers", `${signedCount}/${recipients.length}`, `${viewedCount} viewed`],
            ["Fields", `${completedFieldCount}/${fields.length}`, `${requiredFieldCount} required`],
            ["Activity", `${activityCount}`, "events recorded"],
          ].map(([label, value, hint]) => (
            <div key={label} className="p-4 sm:p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {label}
              </p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                {value}
              </p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-neutral-500">
                {hint}
              </p>
            </div>
          ))}
        </div>
        <div className="border-t border-neutral-200 bg-white px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Next best action
              </p>
              <p className="mt-1 text-sm font-semibold text-neutral-900">
                {nextStep}
              </p>
            </div>
            <div className="w-full max-w-md sm:w-72">
              <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${progressPercent}%` }}
              />
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <main className="min-w-0">
          <section className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm">
            <div className="border-b border-neutral-200 px-4 py-4 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-neutral-950">
                  Document preview
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  {doc.status === "completed"
                    ? "Signed PDF with the current completion state."
                    : "Live document view while this envelope is in progress."}
                </p>
              </div>
              <Badge documentStatus={doc.status} />
            </div>
            {previewPdfUrl === undefined ? (
              <div className="m-4 rounded-lg border border-neutral-200 bg-neutral-50 py-16 text-center text-sm text-neutral-500">
                Loading preview...
              </div>
            ) : previewPdfUrl ? (
              <div className="max-h-[78vh] overflow-auto bg-neutral-100 p-2 sm:p-4">
                <PDFViewer
                  fileUrl={previewPdfUrl}
                  pageCountHint={doc.pageCount}
                  renderPageOverlay={(pageNumber) => (
                    <CompletedFieldsOverlay
                      pageNumber={pageNumber}
                      fields={fields}
                    />
                  )}
                />
              </div>
            ) : (
              <div className="m-4 rounded-lg border border-neutral-200 bg-neutral-50 py-16 text-center text-sm text-neutral-500">
                Preview is not available for this document.
              </div>
            )}
          </section>
        </main>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="rounded-lg border border-neutral-200 bg-neutral-950 p-4 text-white">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/55">
                Executive signal
              </p>
              <p className="mt-2 text-lg font-semibold">{healthLabel}</p>
              <p className="mt-1 text-sm leading-6 text-white/65">
                {doc.aiAnalysis
                  ? doc.aiAnalysis.summary
                  : "AI review will appear here when document text is available."}
              </p>
            </div>
            {riskItems.length > 0 ? (
              <div className="mt-3 space-y-2">
                {riskItems.slice(0, 3).map((risk, index) => (
                  <div
                    key={`${risk.clauseTitle}-${index}`}
                    className={`rounded-lg border px-3 py-2 text-xs ${severityTone(risk.severity)}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate font-semibold">
                        {risk.clauseTitle}
                      </p>
                      <span className="shrink-0 capitalize">{risk.severity}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 leading-5 opacity-80">
                      {risk.description}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                  Workflow
                </h2>
                <p className="mt-1 text-sm text-neutral-700">
                  {doc.signingMode === "parallel"
                    ? "Parallel signing"
                    : "Sequential signing"}
                </p>
              </div>
              <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-700">
                {viewedCount} viewed
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-md bg-blue-50 p-3 text-blue-950">
                <p className="text-lg font-semibold">{recipients.length}</p>
                <p>Recipients</p>
              </div>
              <div className="rounded-md bg-emerald-50 p-3 text-emerald-950">
                <p className="text-lg font-semibold">{signedCount}</p>
                <p>Signed</p>
              </div>
              <div className="rounded-md bg-amber-50 p-3 text-amber-950">
                <p className="text-lg font-semibold">{requiredFieldCount}</p>
                <p>Required</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md border border-neutral-200 p-3">
                <p className="text-neutral-500">Created</p>
                <p className="mt-1 font-semibold text-neutral-900">
                  {formatShortDate(doc._creationTime)}
                </p>
              </div>
              <div className="rounded-md border border-neutral-200 p-3">
                <p className="text-neutral-500">Expires</p>
                <p className="mt-1 font-semibold text-neutral-900">
                  {formatShortDate(doc.expiresAt)}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
            <RecipientProgress
              recipients={recipients}
              signingMode={doc.signingMode ?? "sequential"}
              onResendPending={
                doc.status === "sent" || doc.status === "partially_signed"
                  ? onResendPending
                  : undefined
              }
              resendBusyId={resendBusyId}
              onSendReminder={
                doc.status === "sent" || doc.status === "partially_signed"
                  ? onSendReminder
                  : undefined
              }
              reminderBusyId={reminderBusyId}
              onToggleRecipientRemindersStopped={
                doc.status === "sent" || doc.status === "partially_signed"
                  ? onToggleRecipientRemindersStopped
                  : undefined
              }
              recipientReminderStopBusyId={reminderStopBusyId}
            />
          </section>

          <DocumentLegalPreview
            extractedPageTexts={doc.extractedPageTexts}
            summaryFallback={doc.aiAnalysis?.summary}
          />

          <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Files and controls
            </h2>
            <div className="mt-4 flex flex-col gap-2">
        {showDownload ? (
          <>
            <a
              href={downloadHrefCombined ?? "#"}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              Download combined PDF
              {doc.combinedPdfByteLength != null
                ? ` (${formatByteHint(doc.combinedPdfByteLength)})`
                : doc.combinedStorageId
                  ? ""
                  : ` (${formatByteHint(doc.signedPdfByteLength) || "signed only"})`}
            </a>
            <a
              href={downloadHrefSigned ?? "#"}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-900 shadow-sm hover:bg-neutral-50"
            >
              Download signed PDF only
              {doc.signedPdfByteLength != null
                ? ` (${formatByteHint(doc.signedPdfByteLength)})`
                : ""}
            </a>
            <a
              href={downloadHrefCertificate ?? "#"}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold shadow-sm hover:bg-neutral-50 ${
                doc.certificateStorageId
                  ? "text-neutral-900"
                  : "pointer-events-none opacity-40 text-neutral-500"
              }`}
              aria-disabled={!doc.certificateStorageId}
            >
              Download certificate
              {doc.certificatePdfByteLength != null
                ? ` (${formatByteHint(doc.certificatePdfByteLength)})`
                : doc.certificateStorageId
                  ? ""
                  : " (generating…)"}
            </a>
          </>
        ) : null}
        {doc.status === "completed" && authorized ? (
          <div className="rounded-lg bg-neutral-50 p-3 text-xs text-neutral-600">
            <span>
              Certificate v{doc.certificateVersion ?? "—"}
              {doc.certificateGeneratedAt != null
                ? ` · Generated ${new Date(doc.certificateGeneratedAt).toLocaleString()}`
                : ""}
            </span>
            <button
              type="button"
              disabled={certBusy}
              onClick={() => void onRegenerateCertificate()}
              className="mt-2 w-full rounded-md border border-neutral-300 bg-white px-2 py-2 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
            >
              {certBusy ? "Scheduling…" : "Regenerate certificate"}
            </button>
          </div>
        ) : null}
        {canVoid ? (
          <button
            type="button"
            disabled={voidBusy}
            onClick={() => void onVoid()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:opacity-60"
          >
            {voidBusy ? "Voiding…" : "Void Document"}
          </button>
        ) : null}
        {doc.status === "sent" || doc.status === "partially_signed" ? (
          <button
            type="button"
            disabled={docReminderToggleBusy}
            onClick={() => void onToggleDocReminders()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 disabled:opacity-60"
          >
            {docReminderToggleBusy
              ? "Updating…"
              : doc.reminderSchedule?.enabled === false
                ? "Resume automatic reminders"
                : "Stop all reminders"}
          </button>
        ) : null}
            </div>
          </section>
        </aside>
      </div>

      {viewerEmail && auditEvents === undefined ? (
        <p className="mt-10 text-sm text-neutral-500">Loading activity…</p>
      ) : (
        <AuditTrail
          events={auditEvents ?? []}
          recipientNameById={recipientNameById}
          creatorLabel="Creator"
        />
      )}
    </div>
  );
}
