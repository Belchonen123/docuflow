"use client";

import { AIChatPanel } from "@/app/components/AIChatPanel";
import { AISuggestionsPanel } from "@/app/components/AISuggestionsPanel";
import { AIRewritePanel } from "@/app/components/AIRewritePanel";
import { AddRecipientModal } from "@/app/components/AddRecipientModal";
import { EditorBottomDrawer } from "@/app/components/EditorBottomDrawer";
import { PDFFieldEditor } from "@/app/components/PDFFieldEditor";
import { RedlinePanel } from "@/app/components/RedlinePanel";
import { RiskPanel } from "@/app/components/RiskPanel";
import { SigningWorkflowStrip } from "@/app/components/SigningWorkflowStrip";
import { RecipientList } from "@/app/components/RecipientList";
import { ReminderScheduleEditor, resolveReminderScheduleForm } from "@/app/components/ReminderScheduleEditor";
import { RoutingRulesEditor } from "@/app/components/RoutingRulesEditor";
import { SaveTemplateModal } from "@/app/components/SaveTemplateModal";
import { useToast } from "@/app/components/ToastProvider";
import { RECIPIENT_PREFILL_STORAGE_KEY } from "@/app/lib/recipientPrefillQueue";
import { FIELD_SHORT_LABEL } from "@/app/lib/fieldSizes";
import {
  loadRiskReviewedTitles,
  persistRiskReviewedTitles,
} from "@/app/lib/riskAnalysis";
import { generateAccessToken } from "@/app/lib/token";
import { FieldClipboardProvider } from "@/app/lib/fieldClipboard";
import { UndoStackProvider, useUndoStack } from "@/app/lib/undoStack";
import { withToast } from "@/app/lib/toast-helpers";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

function statusPillClass(status: string): string {
  switch (status) {
    case "draft":
      return "bg-neutral-200 text-neutral-800";
    case "sent":
      return "bg-blue-100 text-blue-800";
    case "partially_signed":
      return "bg-amber-100 text-amber-900";
    case "completed":
      return "bg-emerald-100 text-emerald-900";
    case "expired":
      return "bg-neutral-300 text-neutral-800";
    case "voided":
      return "bg-red-100 text-red-900";
    default:
      return "bg-neutral-200 text-neutral-800";
  }
}

function canSendDocument(
  recipients: Doc<"recipients">[],
  signatureFields: Doc<"signatureFields">[],
): boolean {
  if (recipients.length === 0) return false;
  if (signatureFields.some((f) => f.recipientId === undefined)) {
    return false;
  }
  const sorted = [...recipients].sort((a, b) => a.order - b.order);
  for (const r of sorted) {
    const ok = signatureFields.some(
      (f) => f.recipientId === r._id && f.required,
    );
    if (!ok) return false;
  }
  return true;
}

/** Human-readable blockers when draft cannot be sent yet (for empty state UX). */
function draftSendBlockers(
  recipients: Doc<"recipients">[],
  signatureFields: Doc<"signatureFields">[],
): string[] {
  const out: string[] = [];
  if (recipients.length === 0) {
    out.push('Add a recipient, or choose "I\'ll fill it out" to self-sign.');
    return out;
  }
  const unassigned = signatureFields.filter((f) => f.recipientId === undefined);
  if (unassigned.length > 0) {
    out.push(
      `Choose who fills out ${unassigned.length === 1 ? "the field" : `${unassigned.length} fields`} still marked "No one yet".`,
    );
  }
  if (false && unassigned.length > 0) {
    out.push(
      `Assign ${unassigned.length === 1 ? "the field" : `${unassigned.length} fields`} still marked “Assign recipient” to a signer.`,
    );
  }
  const sorted = [...recipients].sort((a, b) => a.order - b.order);
  for (const r of sorted) {
    const ok = signatureFields.some(
      (f) => f.recipientId === r._id && f.required,
    );
    if (!ok) {
      out.push(
        `Place at least one required field on the PDF for ${r.name} (use the toolbar, then click the page).`,
      );
    }
  }
  return out;
}

function isValidRecipientEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

const appBase = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
const verificationUrl = appBase ? `${appBase}/verify` : "/verify";

function EditorSetupChecklist({
  documentId,
  recipients,
  signatureFields,
  isDraft,
  sendReady,
  sendBusy,
  openRecipientModal,
  openSendModal,
}: {
  documentId: Id<"documents">;
  recipients: Doc<"recipients">[];
  signatureFields: Doc<"signatureFields">[];
  isDraft: boolean;
  sendReady: boolean;
  sendBusy: boolean;
  openRecipientModal: () => void;
  openSendModal: () => void;
}) {
  const toast = useToast();
  const { push: pushUndo } = useUndoStack();
  const bulkUpdateFields = useMutation(api.documents.bulkUpdateFields);
  const sortedRecipients = useMemo(
    () => [...recipients].sort((a, b) => a.order - b.order),
    [recipients],
  );
  const unassignedFields = useMemo(
    () => signatureFields.filter((f) => f.recipientId === undefined),
    [signatureFields],
  );
  const requiredFields = signatureFields.filter((f) => f.required);
  const recipientReadyCount = sortedRecipients.filter((r) =>
    signatureFields.some((f) => f.recipientId === r._id && f.required),
  ).length;
  const completedSteps = [
    recipients.length > 0,
    signatureFields.length > 0,
    signatureFields.length > 0 && unassignedFields.length === 0,
    recipients.length > 0 && recipientReadyCount === recipients.length,
  ].filter(Boolean).length;

  const assignUnassignedTo = useCallback(
    async (recipientId: Id<"recipients">) => {
      if (unassignedFields.length === 0) return;
      const forward = unassignedFields.map((f) => ({
        fieldId: f._id,
        recipientId,
      }));
      const backward = unassignedFields.map((f) => ({
        fieldId: f._id,
        recipientId: null,
      }));
      try {
        await pushUndo({
          label: "Assign unassigned fields",
          do: async () => {
            await bulkUpdateFields({ documentId, updates: forward });
          },
          undo: async () => {
            await bulkUpdateFields({ documentId, updates: backward });
          },
        });
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "Could not assign fields.",
        );
      }
    },
    [bulkUpdateFields, documentId, pushUndo, toast, unassignedFields],
  );

  return (
    <section className="mb-4 rounded-lg border border-neutral-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-400">
            Setup
          </p>
          <h3 className="mt-0.5 text-sm font-semibold text-neutral-950 dark:text-zinc-100">
            {sendReady ? "Ready to send" : `${completedSteps} of 4 ready`}
          </h3>
        </div>
        {isDraft ? (
          <button
            type="button"
            onClick={openSendModal}
            disabled={sendBusy}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-sm transition-all duration-150 disabled:opacity-50 ${
              sendReady
                ? "bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
                : "border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            }`}
          >
            {sendReady ? "Send" : "Review"}
          </button>
        ) : null}
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-zinc-800">
        <div
          className={`h-full rounded-full ${sendReady ? "bg-emerald-500" : "bg-blue-600"}`}
          style={{ width: `${(completedSteps / 4) * 100}%` }}
        />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md bg-neutral-50 p-2 dark:bg-zinc-800/70">
          <dt className="text-neutral-500 dark:text-zinc-400">Recipients</dt>
          <dd className="mt-0.5 font-semibold text-neutral-950 dark:text-zinc-100">
            {recipients.length}
          </dd>
        </div>
        <div className="rounded-md bg-neutral-50 p-2 dark:bg-zinc-800/70">
          <dt className="text-neutral-500 dark:text-zinc-400">Fields</dt>
          <dd className="mt-0.5 font-semibold text-neutral-950 dark:text-zinc-100">
            {signatureFields.length}
          </dd>
        </div>
        <div className="rounded-md bg-neutral-50 p-2 dark:bg-zinc-800/70">
          <dt className="text-neutral-500 dark:text-zinc-400">Required</dt>
          <dd className="mt-0.5 font-semibold text-neutral-950 dark:text-zinc-100">
            {requiredFields.length}
          </dd>
        </div>
        <div
          className={`rounded-md p-2 ${
            unassignedFields.length > 0
              ? "bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
              : "bg-neutral-50 dark:bg-zinc-800/70"
          }`}
        >
          <dt className={unassignedFields.length > 0 ? "text-amber-800 dark:text-amber-200" : "text-neutral-500 dark:text-zinc-400"}>
            Unassigned
          </dt>
          <dd className="mt-0.5 font-semibold">
            {unassignedFields.length}
          </dd>
        </div>
      </dl>

      {isDraft && recipients.length === 0 ? (
        <button
          type="button"
          onClick={openRecipientModal}
          className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-all duration-150 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
        >
          Add recipient
        </button>
      ) : null}

      {isDraft && unassignedFields.length > 0 && sortedRecipients.length > 0 ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 dark:border-amber-900 dark:bg-amber-950/40">
          <p className="text-xs font-semibold text-amber-950 dark:text-amber-100">
            Choose who fills these fields
          </p>
          <p className="mt-1 text-xs text-amber-900 dark:text-amber-100/90">
            {unassignedFields
              .slice(0, 3)
              .map((f) => FIELD_SHORT_LABEL[f.type])
              .join(", ")}
            {unassignedFields.length > 3 ? ` +${unassignedFields.length - 3}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {sortedRecipients.map((r) => (
              <button
                key={r._id}
                type="button"
                onClick={() => void assignUnassignedTo(r._id)}
                className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 dark:border-amber-800 dark:bg-zinc-900 dark:text-amber-100 dark:hover:bg-zinc-800"
              >
                {r.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function EditorRecipientsBody({
  documentId,
  recipients,
  signatureFields,
  selectedRecipientId,
  onSelectRecipient,
  isDraft,
  sendReady,
  sendBlockers,
  sendBusy,
  openRecipientModal,
  openSendModal,
  signingMode,
}: {
  documentId: Id<"documents">;
  recipients: Doc<"recipients">[];
  signatureFields: Doc<"signatureFields">[];
  selectedRecipientId: Id<"recipients"> | null;
  onSelectRecipient: (id: Id<"recipients">) => void;
  isDraft: boolean;
  sendReady: boolean;
  sendBlockers: string[];
  sendBusy: boolean;
  openRecipientModal: () => void;
  openSendModal: () => void;
  signingMode: "sequential" | "parallel";
}) {
  return (
    <>
      <EditorSetupChecklist
        documentId={documentId}
        recipients={recipients}
        signatureFields={signatureFields}
        isDraft={isDraft}
        sendReady={sendReady}
        sendBusy={sendBusy}
        openRecipientModal={openRecipientModal}
        openSendModal={openSendModal}
      />
      {recipients.length === 0 ? (
        <p className="text-sm text-neutral-500 dark:text-zinc-400">
          No recipients yet. Add someone who should sign.
        </p>
      ) : (
        <RecipientList
          documentId={documentId}
          recipients={recipients}
          signatureFields={signatureFields}
          selectedRecipientId={selectedRecipientId}
          onSelectRecipient={onSelectRecipient}
          signingMode={signingMode}
        />
      )}
      {isDraft && sendBlockers.length > 0 ? (
        <div
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40"
          role="status"
        >
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
            Before you can send
          </p>
          <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-amber-950 dark:text-amber-100">
            {sendBlockers.map((line, i) => (
              <li key={`${i}-${line.slice(0, 48)}`}>{line}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={openSendModal}
            disabled={sendBusy}
            className="mt-3 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950 transition-all duration-150 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-zinc-900 dark:text-amber-100 dark:hover:bg-zinc-800"
          >
            Send for signature
          </button>
        </div>
      ) : null}
    </>
  );
}

function EditorPageInner({
  params,
}: {
  params: { documentId: string };
}) {
  const documentId = params.documentId as Id<"documents">;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { clear: clearUndoStack } = useUndoStack();
  const toast = useToast();

  useEffect(() => {
    clearUndoStack();
  }, [documentId, clearUndoStack]);
  const data = useQuery(api.documents.getDocument, { id: documentId });
  const viewer = useQuery(api.viewer.viewer);
  const smsConfigured = useQuery(api.reminders.isSmsConfigured) ?? false;
  const updateDocumentTitle = useMutation(api.documents.updateDocumentTitle);
  const sendDocument = useMutation(api.documents.sendDocument);
  const sendDocumentInPerson = useMutation(api.documents.sendDocumentInPerson);
  const addRecipient = useMutation(api.documents.addRecipient);
  const bulkUpdateFields = useMutation(api.documents.bulkUpdateFields);
  const patchDocumentReminderSchedule = useMutation(
    api.reminders.patchDocumentReminderSchedule,
  );

  const [titleDraft, setTitleDraft] = useState("");
  const [recipientModalOpen, setRecipientModalOpen] = useState(false);
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sendPrereqModalOpen, setSendPrereqModalOpen] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendBusyMode, setSendBusyMode] = useState<null | "email" | "in_person">(
    null,
  );
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateFlowBanner, setTemplateFlowBanner] = useState(false);
  const [recipientsPanelExpanded, setRecipientsPanelExpanded] = useState(true);
  const [editorAiTab, setEditorAiTab] = useState<
    "suggestions" | "risks" | "redlines" | "rewrite" | "chat"
  >("suggestions");
  const [riskReviewedTitles, setRiskReviewedTitles] = useState(() =>
    loadRiskReviewedTitles(documentId as string),
  );
  const [riskJumpRequest, setRiskJumpRequest] = useState<{
    clauseTitle: string;
    pdfPage: number;
  } | null>(null);
  const [rewritePrefill, setRewritePrefill] = useState<{
    sourceText: string;
    instruction: string;
  } | null>(null);
  const [mobileAiRewriteOpen, setMobileAiRewriteOpen] = useState(false);
  const [mobileAiChatOpen, setMobileAiChatOpen] = useState(false);
  const [selectedRecipientId, setSelectedRecipientId] =
    useState<Id<"recipients"> | null>(null);

  const resolvedTitle = data?.document?.title;

  useEffect(() => {
    try {
      const id = sessionStorage.getItem("SHOW_TEMPLATE_SAVE_BANNER_FOR");
      if (id === documentId) {
        setTemplateFlowBanner(true);
      }
    } catch {
      /* ignore */
    }
  }, [documentId]);

  useEffect(() => {
    if (resolvedTitle !== undefined) {
      setTitleDraft(resolvedTitle);
    }
  }, [resolvedTitle]);

  const commitTitle = useCallback(async () => {
    if (!data?.document) return;
    const next = titleDraft.trim();
    if (next.length === 0) {
      setTitleDraft(data.document.title);
      return;
    }
    if (next === data.document.title) {
      return;
    }
    try {
      await updateDocumentTitle({ documentId, title: next });
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not update title.",
      );
      setTitleDraft(data.document.title);
    }
  }, [data?.document, documentId, titleDraft, updateDocumentTitle, toast]);

  useEffect(() => {
    if (!data?.document || data.document.status !== "draft") return;

    const raw = sessionStorage.getItem(RECIPIENT_PREFILL_STORAGE_KEY);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as {
        documentId: string;
        recipients: Array<{ name: string; email: string; phone?: string }>;
      };
      if (parsed.documentId !== documentId) return;

      sessionStorage.removeItem(RECIPIENT_PREFILL_STORAGE_KEY);

      void (async () => {
        for (const r of parsed.recipients) {
          if (!isValidRecipientEmail(r.email)) continue;
          try {
            await addRecipient({
              documentId,
              name: r.name.trim(),
              email: r.email.trim(),
              phone: r.phone?.trim() ? r.phone.trim() : undefined,
              accessToken: generateAccessToken(),
            });
          } catch (e) {
            toast.error(
              e instanceof Error ? e.message : "Could not add recipient.",
            );
          }
        }
      })();
    } catch {
      sessionStorage.removeItem(RECIPIENT_PREFILL_STORAGE_KEY);
    }
  }, [data?.document, documentId, addRecipient, toast]);

  useEffect(() => {
    setRiskReviewedTitles(loadRiskReviewedTitles(documentId as string));
  }, [documentId]);

  useEffect(() => {
    persistRiskReviewedTitles(documentId as string, riskReviewedTitles);
  }, [documentId, riskReviewedTitles]);

  useEffect(() => {
    const p = searchParams.get("panel");
    if (p === "risk") {
      setEditorAiTab("risks");
    }
    if (p === "redlines") {
      setEditorAiTab("redlines");
    }
  }, [searchParams]);

  if (data === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 text-neutral-600">
        Loading document…
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-neutral-50 px-4">
        <p className="text-neutral-700">Document not found.</p>
        <Link
          href="/upload"
          className="text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          Back to upload
        </Link>
      </div>
    );
  }

  const { document, recipients, signatureFields } = data;
  const viewerEmail =
    viewer?.email?.trim() || document.createdBy.trim();
  const selfSignEmail = isValidRecipientEmail(viewerEmail)
    ? viewerEmail
    : "self.signer@local.sign";
  const unassignedFields = signatureFields.filter(
    (field) => field.recipientId === undefined,
  );

  const sendReady =
    document.status === "draft" &&
    canSendDocument(recipients, signatureFields);
  const sendBlockers =
    document.status === "draft"
      ? draftSendBlockers(recipients, signatureFields)
      : [];

  const openSendModal = () => {
    if (document.status !== "draft") return;
    if (!sendReady) {
      setSendPrereqModalOpen(true);
      return;
    }
    setSendModalOpen(true);
  };

  const confirmSend = async () => {
    setSendBusy(true);
    setSendBusyMode("email");
    try {
      await withToast(sendDocument({ documentId }), toast, {
        successMsg: "Document sent",
      });
      clearUndoStack();
      setSendModalOpen(false);
    } catch {
      /* surfaced by withToast */
    } finally {
      setSendBusy(false);
      setSendBusyMode(null);
    }
  };

  const signingMode = document.signingMode ?? "sequential";

  const confirmSendInPerson = async () => {
    setSendBusy(true);
    setSendBusyMode("in_person");
    try {
      const { accessToken } = await withToast(
        sendDocumentInPerson({ documentId }),
        toast,
        { successMsg: "Opening signing page…" },
      );
      clearUndoStack();
      setSendModalOpen(false);
      router.push(`/sign/${encodeURIComponent(accessToken)}`);
    } catch {
      /* surfaced by withToast */
    } finally {
      setSendBusy(false);
      setSendBusyMode(null);
    }
  };

  const openRecipientSetup = () => {
    setSendPrereqModalOpen(false);
    setRecipientModalOpen(true);
  };

  const setupSelfSign = async () => {
    if (document.status !== "draft" || signatureFields.length === 0) return;
    setSendBusy(true);
    setSendBusyMode("in_person");
    try {
      const existingSelf =
        recipients.find(
          (recipient) =>
            recipient.email.trim().toLowerCase() ===
            selfSignEmail.trim().toLowerCase(),
        ) ?? recipients[0];

      const recipientId =
        existingSelf?._id ??
        (await addRecipient({
          documentId,
          name: "Me",
          email: selfSignEmail,
          accessToken: generateAccessToken(),
        }));

      if (unassignedFields.length > 0) {
        await bulkUpdateFields({
          documentId,
          updates: unassignedFields.map((field) => ({
            fieldId: field._id,
            recipientId,
          })),
        });
      }

      const { accessToken } = await withToast(
        sendDocumentInPerson({ documentId }),
        toast,
        { successMsg: "Opening signing page..." },
      );
      clearUndoStack();
      setSendPrereqModalOpen(false);
      setSendModalOpen(false);
      router.push(`/sign/${encodeURIComponent(accessToken)}`);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not prepare self-signing.",
      );
    } finally {
      setSendBusy(false);
      setSendBusyMode(null);
    }
  };

  const signNow = () => {
    if (document.status !== "draft") return;
    if (!sendReady) {
      setSendPrereqModalOpen(true);
      return;
    }
    void confirmSendInPerson();
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-neutral-50 lg:min-h-screen">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-neutral-200 bg-white px-3 py-2.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 lg:hidden">
        <Link
          href="/upload"
          className="shrink-0 text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-500 dark:hover:text-blue-400"
        >
          ← Upload
        </Link>
        <input
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => void commitTitle()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          disabled={document.status !== "draft"}
          className="min-w-0 flex-1 border-b border-transparent bg-transparent text-base font-semibold text-neutral-900 outline-none focus:border-blue-600 disabled:cursor-not-allowed disabled:opacity-70 dark:text-zinc-100"
          aria-label="Document title"
        />
        {document.status === "draft" ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              href={`/editor/${documentId}/edit`}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-800 shadow-sm transition-all duration-150 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
              title="Add text, marks and pictures, reword text, or change pages"
            >
              Edit PDF
            </Link>
            <button
              type="button"
              disabled={sendBusy}
              onClick={signNow}
              className="rounded-lg border border-emerald-600 bg-white px-3 py-2 text-sm font-medium text-emerald-800 shadow-sm transition-all duration-150 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-700 dark:bg-zinc-900 dark:text-emerald-200 dark:hover:bg-emerald-950/40"
              title={
                !sendReady
                  ? "Finish setup to sign now"
                  : "Open the signing page on this device without emailing"
              }
            >
              {sendBusyMode === "in_person" ? "Opening..." : "Sign now"}
            </button>
          <button
            type="button"
            disabled={sendBusy}
            onClick={openSendModal}
            className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
            title={
              !sendReady
                ? "Finish setup to send — tap for details"
                : "Send signing invitations"
            }
          >
            {sendReady ? "Send" : "Send…"}
          </button>
          </div>
        ) : (
          <Link
            href={`/document/${documentId}`}
            className="shrink-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-800 shadow-sm transition-all duration-150 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            Status
          </Link>
        )}
      </header>

      <header className="sticky top-0 z-20 hidden shrink-0 flex-wrap items-center gap-3 border-b border-neutral-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 lg:flex">
        <Link
          href="/upload"
          className="shrink-0 text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-500 dark:hover:text-blue-400"
        >
          ← Upload
        </Link>
        <a
          href={verificationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200"
          title="Share this page so anyone can confirm a signed PDF is authentic"
        >
          Verification URL
        </a>
        <input
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => void commitTitle()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          disabled={document.status !== "draft"}
          className="min-w-0 flex-1 basis-[min(100%,12rem)] border-b border-transparent bg-transparent text-lg font-semibold text-neutral-900 outline-none focus:border-blue-600 disabled:cursor-not-allowed disabled:opacity-70 dark:text-zinc-100"
          aria-label="Document title"
        />
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusPillClass(document.status)}`}
        >
          {document.status.replace("_", " ")}
        </span>
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          {document.status === "draft" ? (
            <Link
              href={`/editor/${documentId}/edit`}
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800 shadow-sm transition-all duration-150 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
              title="Add text, marks and pictures, reword printed text, or rotate, reorder and merge pages"
            >
              Edit PDF
            </Link>
          ) : null}
          {document.status === "draft" &&
          recipients.length > 0 &&
          signatureFields.length > 0 ? (
            <button
              type="button"
              disabled={sendBusy}
              onClick={() => setSaveTemplateOpen(true)}
              className="rounded-lg border border-emerald-600 bg-white px-4 py-2 text-sm font-medium text-emerald-800 shadow-sm transition-all duration-150 hover:bg-emerald-50 dark:border-emerald-700 dark:bg-zinc-900 dark:text-emerald-200 dark:hover:bg-emerald-950/40"
            >
              Save as template
            </button>
          ) : null}
          {document.status === "draft" ? (
            <>
              <button
                type="button"
                disabled={sendBusy}
                onClick={signNow}
                className="rounded-lg border border-emerald-600 bg-white px-4 py-2 text-sm font-medium text-emerald-800 shadow-sm transition-all duration-150 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-700 dark:bg-zinc-900 dark:text-emerald-200 dark:hover:bg-emerald-950/40"
                title={
                  !sendReady
                    ? "Finish setup to sign now"
                    : "Open the first signer on this device without sending email"
                }
              >
                {sendBusyMode === "in_person" ? "Opening..." : "Sign now"}
              </button>
            <button
              type="button"
              disabled={sendBusy}
              onClick={openSendModal}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
              title={
                !sendReady
                  ? "Finish setup to send — click for details"
                  : "Send signing invitations by email"
              }
            >
              {sendReady ? "Send" : "Send for signature"}
            </button>
            </>
          ) : (
            <Link
              href={`/document/${documentId}`}
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800 shadow-sm transition-all duration-150 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              View status
            </Link>
          )}
        </div>
      </header>

      {templateFlowBanner && document.status === "draft" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
          <p>
            Add recipients (if needed), place fields, then save this layout as a
            reusable template.
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem("SHOW_TEMPLATE_SAVE_BANNER_FOR");
              } catch {
                /* ignore */
              }
              setTemplateFlowBanner(false);
            }}
            className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-emerald-900 underline hover:bg-emerald-100 dark:text-emerald-50 dark:hover:bg-emerald-900/50"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside
          className={`hidden min-h-0 shrink-0 flex-col border-r border-neutral-200 bg-white transition-[width] duration-150 dark:border-zinc-800 dark:bg-zinc-900 lg:flex ${
            recipientsPanelExpanded
              ? "w-[min(24rem,100%)] shrink-0"
              : "w-11 shrink-0"
          }`}
        >
          {recipientsPanelExpanded ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-3 py-3 dark:border-zinc-800">
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRecipientsPanelExpanded(false)}
                    className="rounded-lg p-1.5 text-neutral-600 transition-all duration-150 hover:bg-neutral-100 hover:text-neutral-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    aria-expanded={true}
                    aria-controls="editor-recipients-panel"
                    title="Hide recipients panel"
                    aria-label="Hide recipients panel"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="h-5 w-5"
                      aria-hidden
                    >
                      <path
                        fillRule="evenodd"
                        d="M12.79 5.23a.75.75 0 01-.02 1.06L8.832 10l3.938 3.71a.75.75 0 11-1.04 1.08l-4.5-4.25a.75.75 0 010-1.08l4.5-4.25a.75.75 0 011.06.02z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <h2
                    id="recipients-heading"
                    className="truncate text-sm font-semibold text-neutral-900 dark:text-zinc-100"
                  >
                    Recipients
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setRecipientModalOpen(true)}
                  disabled={document.status !== "draft"}
                  className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
                >
                  + Add recipient
                </button>
              </div>
              <div
                id="editor-recipients-panel"
                role="region"
                aria-labelledby="recipients-heading"
                className="flex-1 overflow-y-auto p-4"
              >
                <EditorRecipientsBody
                  documentId={documentId}
                  recipients={recipients}
                  signatureFields={signatureFields}
                  selectedRecipientId={selectedRecipientId}
                  onSelectRecipient={setSelectedRecipientId}
                  isDraft={document.status === "draft"}
                  sendReady={sendReady}
                  sendBlockers={sendBlockers}
                  sendBusy={sendBusy}
                  openRecipientModal={() => setRecipientModalOpen(true)}
                  openSendModal={openSendModal}
                  signingMode={document.signingMode ?? "sequential"}
                />
                <div className="mt-6">
                  <ReminderScheduleEditor
                    value={resolveReminderScheduleForm(document.reminderSchedule)}
                    disabled={document.status !== "draft"}
                    smsConfigured={smsConfigured}
                    onChange={(next) => {
                      void patchDocumentReminderSchedule({
                        documentId,
                        reminderSchedule: next,
                      });
                    }}
                  />
                </div>
                <div className="mt-6">
                  <RoutingRulesEditor
                    variant="document"
                    documentId={documentId}
                    recipients={recipients}
                    signatureFields={signatureFields}
                    disabled={document.status !== "draft"}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col border-b border-neutral-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setRecipientsPanelExpanded(true)}
                className="flex flex-1 flex-col items-center gap-2 py-3 text-neutral-600 transition-all duration-150 hover:bg-neutral-50 hover:text-neutral-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                aria-expanded={false}
                title="Show recipients panel"
                aria-label="Show recipients panel"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-5 w-5 shrink-0"
                  aria-hidden
                >
                  <path
                    fillRule="evenodd"
                    d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                    clipRule="evenodd"
                  />
                </svg>
                <span
                  className="max-h-[50vh] overflow-hidden text-[10px] font-semibold uppercase leading-snug tracking-wide text-neutral-500 [writing-mode:vertical-rl] dark:text-zinc-500"
                  aria-hidden
                >
                  Recipients
                </span>
              </button>
            </div>
          )}
        </aside>

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-neutral-100 lg:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <SigningWorkflowStrip
              documentId={documentId}
              signingMode={document.signingMode ?? "sequential"}
              documentStatus={document.status}
              recipients={recipients}
            />
            <PDFFieldEditor
              documentId={documentId}
              doc={document}
              recipients={recipients}
              signatureFields={signatureFields}
              selectedRecipientId={selectedRecipientId}
              onSelectedRecipientChange={setSelectedRecipientId}
              onMobileAiRewrite={() => setMobileAiRewriteOpen(true)}
              riskReviewedTitles={riskReviewedTitles}
              riskJumpRequest={riskJumpRequest}
              onRiskJumpHandled={() => setRiskJumpRequest(null)}
            />
          </div>

          <aside className="hidden min-h-0 w-[min(22rem,38vw)] shrink-0 flex-col border-l border-neutral-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 lg:flex">
            <div
              className="flex shrink-0 border-b border-neutral-200 dark:border-zinc-800"
              role="tablist"
              aria-label="AI panels"
            >
              <button
                type="button"
                role="tab"
                aria-selected={editorAiTab === "suggestions"}
                className={`min-h-[44px] flex-1 px-3 py-2 text-xs font-semibold ${
                  editorAiTab === "suggestions"
                    ? "border-b-2 border-brand-600 text-brand-800 dark:text-brand-200"
                    : "text-neutral-600 dark:text-zinc-400"
                }`}
                onClick={() => setEditorAiTab("suggestions")}
              >
                Suggestions
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorAiTab === "risks"}
                className={`min-h-[44px] flex-1 px-2 py-2 text-xs font-semibold ${
                  editorAiTab === "risks"
                    ? "border-b-2 border-brand-600 text-brand-800 dark:text-brand-200"
                    : "text-neutral-600 dark:text-zinc-400"
                }`}
                onClick={() => setEditorAiTab("risks")}
              >
                Risks
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorAiTab === "redlines"}
                className={`min-h-[44px] flex-1 px-2 py-2 text-xs font-semibold ${
                  editorAiTab === "redlines"
                    ? "border-b-2 border-brand-600 text-brand-800 dark:text-brand-200"
                    : "text-neutral-600 dark:text-zinc-400"
                }`}
                onClick={() => setEditorAiTab("redlines")}
              >
                Redlines
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorAiTab === "rewrite"}
                className={`min-h-[44px] flex-1 px-2 py-2 text-xs font-semibold ${
                  editorAiTab === "rewrite"
                    ? "border-b-2 border-brand-600 text-brand-800 dark:text-brand-200"
                    : "text-neutral-600 dark:text-zinc-400"
                }`}
                onClick={() => setEditorAiTab("rewrite")}
              >
                Rewrite
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorAiTab === "chat"}
                className={`min-h-[44px] flex-1 px-2 py-2 text-xs font-semibold ${
                  editorAiTab === "chat"
                    ? "border-b-2 border-brand-600 text-brand-800 dark:text-brand-200"
                    : "text-neutral-600 dark:text-zinc-400"
                }`}
                onClick={() => setEditorAiTab("chat")}
              >
                Chat
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {editorAiTab === "suggestions" ? (
                <AISuggestionsPanel
                  documentId={documentId}
                  document={document}
                  recipients={recipients}
                  className="border-b-0"
                />
              ) : editorAiTab === "risks" ? (
                <RiskPanel
                  documentId={documentId}
                  document={document}
                  reviewedTitles={riskReviewedTitles}
                  onReviewedTitlesChange={setRiskReviewedTitles}
                  onNavigateToRisk={(clauseTitle, pdfPage) =>
                    setRiskJumpRequest({ clauseTitle, pdfPage })
                  }
                  onSuggestRewrite={({ sourceText, instruction }) => {
                    setRewritePrefill({ sourceText, instruction });
                    setEditorAiTab("rewrite");
                  }}
                  className="border-b-0"
                />
              ) : editorAiTab === "redlines" ? (
                <RedlinePanel
                  documentId={documentId}
                  document={document}
                  recipients={recipients}
                  className="border-b-0"
                />
              ) : editorAiTab === "rewrite" ? (
                <AIRewritePanel
                  documentId={documentId}
                  document={document}
                  className="border-b-0"
                  rewritePrefill={rewritePrefill}
                  onRewritePrefillConsumed={() => setRewritePrefill(null)}
                />
              ) : (
                <AIChatPanel
                  documentId={documentId}
                  document={document}
                  viewerEmail={viewerEmail}
                  variant="sidebar"
                  onNavigateToClause={(clauseTitle, pdfPage) =>
                    setRiskJumpRequest({ clauseTitle, pdfPage })
                  }
                  className="border-b-0"
                />
              )}
            </div>
          </aside>
        </main>
      </div>

      {mobileAiRewriteOpen ? (
        <div className="fixed inset-0 z-[100] flex flex-col bg-white pb-safe dark:bg-zinc-950 lg:hidden">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <AIRewritePanel
              documentId={documentId}
              document={document}
              className="border-b-0"
              rewritePrefill={rewritePrefill}
              onRewritePrefillConsumed={() => setRewritePrefill(null)}
              onCloseMobile={() => setMobileAiRewriteOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {mobileAiChatOpen ? (
        <AIChatPanel
          documentId={documentId}
          document={document}
          viewerEmail={viewerEmail}
          variant="drawer"
          drawerOpen
          onCloseDrawer={() => setMobileAiChatOpen(false)}
          onNavigateToClause={(clauseTitle, pdfPage) =>
            setRiskJumpRequest({ clauseTitle, pdfPage })
          }
          className="border-b-0"
        />
      ) : null}

      <button
        type="button"
        className="fixed bottom-[calc(96px+env(safe-area-inset-bottom))] left-4 z-30 flex min-h-[44px] items-center gap-2 rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-neutral-800 shadow-lg lg:hidden dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        onClick={() => setMobileAiChatOpen(true)}
        aria-label="Open document chat"
      >
        Ask AI
      </button>

      <EditorBottomDrawer
        recipientsPanel={
          <div className="flex flex-col p-4 pb-6">
            <div className="mb-4 flex justify-end">
              <button
                type="button"
                onClick={() => setRecipientModalOpen(true)}
                disabled={document.status !== "draft"}
                className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
              >
                + Add recipient
              </button>
            </div>
            <EditorRecipientsBody
              documentId={documentId}
              recipients={recipients}
              signatureFields={signatureFields}
              selectedRecipientId={selectedRecipientId}
              onSelectRecipient={setSelectedRecipientId}
              isDraft={document.status === "draft"}
              sendReady={sendReady}
              sendBlockers={sendBlockers}
              sendBusy={sendBusy}
              openRecipientModal={() => setRecipientModalOpen(true)}
              openSendModal={openSendModal}
              signingMode={document.signingMode ?? "sequential"}
            />
          </div>
        }
        aiPanel={
          <>
            <AISuggestionsPanel
              documentId={documentId}
              document={document}
              recipients={recipients}
              className="border-b-0 px-4 py-3"
            />
            <RiskPanel
              documentId={documentId}
              document={document}
              reviewedTitles={riskReviewedTitles}
              onReviewedTitlesChange={setRiskReviewedTitles}
              onNavigateToRisk={(clauseTitle, pdfPage) =>
                setRiskJumpRequest({ clauseTitle, pdfPage })
              }
              onSuggestRewrite={({ sourceText, instruction }) => {
                setRewritePrefill({ sourceText, instruction });
                setEditorAiTab("rewrite");
              }}
              className="border-b-0 px-4 pb-6 pt-0"
            />
            <RedlinePanel
              documentId={documentId}
              document={document}
              recipients={recipients}
              className="border-b-0 px-4 pb-6 pt-0"
            />
          </>
        }
      />

      <SaveTemplateModal
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        documentId={documentId}
        defaultTitle={data.document.title}
      />

      <AddRecipientModal
        documentId={documentId}
        open={recipientModalOpen}
        onClose={() => setRecipientModalOpen(false)}
      />

      {sendPrereqModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 dark:bg-black/60"
          onClick={() => setSendPrereqModalOpen(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="send-prereq-title"
            className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="send-prereq-title"
              className="text-lg font-semibold text-neutral-900 dark:text-zinc-100"
            >
              Finish setup before sending
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
              Add someone to send it out, or set this document up for signing
              yourself on this device.
            </p>
            <ul className="mt-4 list-inside list-disc space-y-2 text-sm text-neutral-800 dark:text-zinc-200">
              {sendBlockers.map((line, i) => (
                <li key={`${i}-${line.slice(0, 48)}`}>{line}</li>
              ))}
            </ul>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={openRecipientSetup}
                className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-900 shadow-sm transition hover:border-neutral-400 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                + Add recipient
              </button>
              <button
                type="button"
                onClick={() => void setupSelfSign()}
                disabled={sendBusy || signatureFields.length === 0}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:text-neutral-600 dark:bg-emerald-500 dark:hover:bg-emerald-600 dark:disabled:bg-zinc-700 dark:disabled:text-zinc-400"
              >
                {sendBusyMode === "in_person"
                  ? "Setting up..."
                  : "I'll fill it out"}
              </button>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setSendPrereqModalOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {sendModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 dark:bg-black/60"
          onClick={() => !sendBusy && setSendModalOpen(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="send-modal-title"
            className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="send-modal-title"
              className="text-lg font-semibold text-neutral-900 dark:text-zinc-100"
            >
              Start signing
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
              This moves the document out of draft.{" "}
              <span className="font-medium text-neutral-800 dark:text-zinc-200">
                Send invitation emails
              </span>{" "}
              notifies signers by email/SMS as today.{" "}
              <span className="font-medium text-neutral-800 dark:text-zinc-200">
                Sign on this device
              </span>{" "}
              opens the first signer&apos;s link here—no messages sent yet.
            </p>
            {signingMode === "parallel" ? (
              <div
                className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
                role="status"
              >
                <p className="font-medium text-amber-900 dark:text-amber-200">
                  Parallel signing
                </p>
                <p className="mt-1 text-amber-950/95 dark:text-amber-100/90">
                  Other signers will not be emailed automatically. Use{" "}
                  <span className="font-medium">Sign on this device</span> only
                  if you will share their links yourself or they will sign
                  another way.
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm text-neutral-600 dark:text-zinc-400">
                <span className="font-medium text-neutral-800 dark:text-zinc-200">
                  Sequential:
                </span>{" "}
                if you sign on this device, the next signer is emailed when you
                finish—no extra steps.
              </p>
            )}
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                disabled={sendBusy}
                onClick={() => void confirmSend()}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
              >
                {sendBusyMode === "email" ? "Sending…" : "Send invitation emails"}
              </button>
              <button
                type="button"
                disabled={sendBusy}
                onClick={() => void confirmSendInPerson()}
                className="w-full rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-blue-800 shadow-sm transition-all duration-150 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:bg-zinc-900 dark:text-blue-200 dark:hover:bg-blue-950/40"
              >
                {sendBusyMode === "in_person"
                  ? "Starting…"
                  : "Sign on this device"}
              </button>
            </div>
            <div className="mt-4 flex justify-end border-t border-neutral-200 pt-4 dark:border-zinc-800">
              <button
                type="button"
                disabled={sendBusy}
                onClick={() => setSendModalOpen(false)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 transition-all duration-150 hover:bg-neutral-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function EditorPage(props: {
  params: { documentId: string };
}) {
  return (
    <UndoStackProvider>
      <FieldClipboardProvider>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-neutral-50 text-neutral-600 dark:bg-zinc-950 dark:text-zinc-400">
              Loading editor…
            </div>
          }
        >
          <EditorPageInner {...props} />
        </Suspense>
      </FieldClipboardProvider>
    </UndoStackProvider>
  );
}
