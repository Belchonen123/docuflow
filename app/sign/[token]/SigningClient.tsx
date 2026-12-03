"use client";

import { ClauseExplainer } from "@/app/components/ClauseExplainer";
import { AIChatPanel } from "@/app/components/AIChatPanel";
import { DocumentLegalPreview } from "@/app/components/DocumentLegalPreview";
import { FieldHelpPopover } from "@/app/components/FieldHelpPopover";
import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import { SignatureInput } from "@/app/components/SignatureInput";
import { SigningPdfCrop } from "@/app/components/SigningPdfCrop";
import { SigningProgress } from "@/app/components/SigningProgress";
import { SignerHelpDrawer } from "@/app/components/SignerHelpDrawer";
import { VerifyIdentity } from "@/app/sign/[token]/VerifyIdentity";
import { Modal } from "@/app/components/ui/Modal";
import { useToast } from "@/app/components/ToastProvider";
import { FIELD_SHORT_LABEL } from "@/app/lib/fieldSizes";
import { validateFieldValue } from "@/app/lib/validation";
import { evaluateCondition } from "@/app/lib/conditions";
import {
  evaluateFormula,
  formatFormulaNumber,
  validateFormulaSyntax,
} from "@/convex/lib/formulaEvaluator";
import {
  RECIPIENT_RING_CLASSES,
  colorIndexForRecipient,
} from "@/app/lib/recipientColors";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useConvex, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type FieldDoc = Doc<"signatureFields">;

function draftStorageKey(token: string): string {
  return `signing-draft:${token}`;
}

function pendingSubmitKey(token: string): string {
  return `signing-pending-submit:${token}`;
}

function todayLocalYYYYMMDD(): string {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function isoDateToMMDDYYYY(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso.trim();
  return `${m[2]}/${m[3]}/${m[1]}`;
}

function formatSigningStamp(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function uploadSigningFile(
  uploadUrl: string,
  file: File,
): Promise<{ storageId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", uploadUrl);
    xhr.responseType = "json";
    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream",
    );
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const body = xhr.response as { storageId?: string };
        if (!body?.storageId) {
          reject(new Error("Missing storage id"));
          return;
        }
        resolve({ storageId: body.storageId });
        return;
      }
      reject(new Error(`Upload failed (${xhr.status})`));
    });
    xhr.addEventListener("error", () =>
      reject(new Error("Network error during upload")),
    );
    xhr.send(file);
  });
}

function formulaComputedText(
  field: FieldDoc,
  values: Record<string, string>,
  docFields: FieldDoc[],
): string {
  const lookup = (id: string) =>
    values[id] ?? docFields.find((x) => x._id === id)?.value;
  const r = evaluateFormula(field.formula ?? "", lookup);
  return r.ok ? formatFormulaNumber(r.value) : "";
}

function attachmentHasFile(field: FieldDoc, raw: string | undefined): boolean {
  if (field.attachmentStorageId) return true;
  try {
    const j = JSON.parse(raw ?? "{}") as { storageId?: string };
    return Boolean(j?.storageId);
  } catch {
    return false;
  }
}

function attachmentDisplayName(
  field: FieldDoc,
  raw: string | undefined,
): string {
  if (field.attachmentFilename) return field.attachmentFilename;
  try {
    const j = JSON.parse(raw ?? "{}") as { filename?: string };
    return j.filename ?? "";
  } catch {
    return "";
  }
}

function attachmentAcceptAttr(field: FieldDoc): string | undefined {
  const a = field.attachmentMimeAccept?.trim();
  if (!a || a === "*" || a === "*/*") return undefined;
  return a;
}

function radioGroupIdentity(field: FieldDoc): string {
  return field.type === "radio"
    ? field.groupKey ?? `__solo_${field._id}`
    : "";
}

function fieldFailsSigning(field: FieldDoc, raw: string | undefined): boolean {
  if (field.type !== "text" && field.type !== "date") return false;
  const rule = field.validation?.rule;
  if (!rule || rule === "none") return false;
  const r = validateFieldValue(raw ?? "", field.validation, field.type);
  return !r.ok;
}

function signingValidationMessage(
  field: FieldDoc,
  raw: string | undefined,
): string | undefined {
  if (field.type !== "text" && field.type !== "date") return undefined;
  const rule = field.validation?.rule;
  if (!rule || rule === "none") return undefined;
  const r = validateFieldValue(raw ?? "", field.validation, field.type);
  return r.ok ? undefined : r.error;
}

function isFieldComplete(
  field: FieldDoc,
  raw: string | undefined,
  values: Record<string, string>,
  docFields: FieldDoc[],
): boolean {
  if (!field.required) {
    return true;
  }
  if (field.type === "date" && field.autoFillToday === true) {
    return true;
  }
  const v = raw ?? "";
  const t = v.trim();
  if (field.type === "checkbox") {
    return t === "true" || t === "false";
  }
  if (field.type === "attachment") {
    return attachmentHasFile(field, raw);
  }
  if (field.type === "formula") {
    return formulaComputedText(field, values, docFields).length > 0;
  }
  return t.length > 0;
}

/** Progress strip: required fields use completion rules; optional fields count when answered. */
function progressFieldFilled(
  field: FieldDoc,
  raw: string | undefined,
  values: Record<string, string>,
  docFields: FieldDoc[],
): boolean {
  if (field.required) {
    return isFieldComplete(field, raw, values, docFields);
  }
  return fieldHasValue(field, raw, values, docFields);
}

function fieldHasValue(
  field: FieldDoc,
  raw: string | undefined,
  values: Record<string, string>,
  docFields: FieldDoc[],
): boolean {
  if (field.type === "date" && field.autoFillToday === true) {
    return true;
  }
  const v = raw ?? "";
  const t = v.trim();
  if (field.type === "checkbox") {
    return t === "true";
  }
  if (field.type === "signature" || field.type === "initial") {
    return t.startsWith("data:image");
  }
  if (field.type === "attachment") {
    return attachmentHasFile(field, raw);
  }
  if (field.type === "formula") {
    return formulaComputedText(field, values, docFields).length > 0;
  }
  if (field.type === "payment") {
    return t.length > 0;
  }
  return t.length > 0;
}

function sortSigningFields(fields: FieldDoc[]): FieldDoc[] {
  return [...fields].sort(
    (a, b) =>
      a.page - b.page ||
      a.y - b.y ||
      a.x - b.x ||
      String(a._id).localeCompare(String(b._id)),
  );
}

function guidedHeading(field: FieldDoc): string {
  switch (field.type) {
    case "signature":
      return "Sign here";
    case "initial":
      return "Initial here";
    case "date":
      return field.autoFillToday === true ? "Date" : "Date";
    case "text":
      return "Text";
    case "checkbox":
      return "Confirm";
    case "radio":
      return "Choose one";
    case "dropdown":
      return "Select";
    case "attachment":
      return "Attach file";
    case "formula":
      return "Calculated";
    case "payment":
      return "Payment";
    default:
      return "Field";
  }
}

function formatFieldValuePreview(
  field: FieldDoc,
  raw: string | undefined,
  values: Record<string, string>,
  docFields: FieldDoc[],
): {
  label: string;
  thumbSrc?: string;
} {
  if (field.type === "signature" || field.type === "initial") {
    const v = raw ?? "";
    if (v.startsWith("data:image")) {
      return { label: field.type === "initial" ? "Initial" : "Signature", thumbSrc: v };
    }
    return { label: "—" };
  }
  if (field.type === "checkbox") {
    return { label: (raw ?? "false") === "true" ? "Checked" : "Unchecked" };
  }
  if (field.type === "date" && field.autoFillToday === true) {
    return { label: "Auto-filled on submit" };
  }
  if (field.type === "formula") {
    return {
      label: formulaComputedText(field, values, docFields) || "—",
    };
  }
  if (field.type === "attachment") {
    let fname = field.attachmentFilename ?? "";
    if (!fname && raw) {
      try {
        const j = JSON.parse(raw) as { filename?: string };
        fname = j.filename ?? "";
      } catch {
        fname = "";
      }
    }
    return { label: fname ? fname : "—" };
  }
  if (field.type === "payment") {
    const pay = field.payment;
    const amt =
      pay !== undefined ? (pay.amountCents / 100).toFixed(2) : "?";
    const cur = pay?.currency ?? "";
    return { label: `Payment ${cur} ${amt}` };
  }
  return { label: raw?.trim() ? raw.trim() : "—" };
}

const ERROR_COPY = {
  invalid_token: "This signing link is invalid.",
  already_signed: "You've already signed this document.",
  expired: "This document has expired.",
  voided: "This document has been canceled.",
  declined: "You declined this document.",
  skipped: "Signing was skipped for you on this document.",
} as const;

type SigningQueryError = keyof typeof ERROR_COPY;

function SigningTerminalState({
  code,
  documentId,
}: {
  code: SigningQueryError;
  documentId?: Id<"documents">;
}) {
  const isDone = code === "already_signed";
  const isDeclined = code === "declined";
  const title = isDone
    ? "You're all set"
    : isDeclined
      ? "This document was declined"
      : ERROR_COPY[code] ?? ERROR_COPY.invalid_token;
  const body = isDone
    ? "No more action is needed from you. The sender can continue the document workflow."
    : isDeclined
      ? "This signing link is closed because this recipient declined to sign."
      : "This link cannot be used for signing right now.";

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-neutral-50 px-4 py-10">
      <section className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full text-xl font-semibold ${
            isDone
              ? "bg-emerald-100 text-emerald-700"
              : "bg-neutral-100 text-neutral-700"
          }`}
          aria-hidden="true"
        >
          {isDone ? "✓" : "!"}
        </div>
        <h1 className="mt-4 text-2xl font-semibold text-neutral-950">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-6 text-neutral-600">{body}</p>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Link
            href="/"
            className="rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Go home
          </Link>
          {isDone && documentId ? (
            <Link
              href={`/document/${encodeURIComponent(String(documentId))}`}
              className="rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-900 hover:bg-blue-100"
            >
              View document
            </Link>
          ) : (
            <Link
              href="/verify"
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              Verify document
            </Link>
          )}
        </div>
        {isDone ? (
          <p className="mt-4 text-xs text-neutral-500">
            You can also close this tab.
          </p>
        ) : null}
      </section>
    </main>
  );
}

function useMediaQueryLg(): boolean {
  const [lg, setLg] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setLg(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return lg;
}

function useNavigatorOnline(): boolean {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  useEffect(() => {
    const sync = () =>
      setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  return online;
}

export function SigningClient({ token }: { token: string }) {
  const router = useRouter();
  const toast = useToast();
  const convex = useConvex();
  const data = useQuery(api.documents.getDocumentByToken, { token });
  const currentDocumentId =
    data && !("error" in data) ? data.document._id : undefined;
  /** Connectivity probe + periodic ping for resilience while signing. */
  useQuery(api.documents.signingSessionPing, { token });

  useEffect(() => {
    const id = window.setInterval(() => {
      void convex.query(api.documents.signingSessionPing, { token }).catch(
        () => {
          /* ignore — offline UX uses navigator.onLine */
        },
      );
    }, 12000);
    return () => window.clearInterval(id);
  }, [convex, token]);

  const recordView = useMutation(api.documents.recordView);
  const submitSignature = useMutation(api.documents.submitSignature);
  const saveSignatureMut = useMutation(api.savedSignatures.saveSignature);
  const declineSigning = useMutation(api.documents.declineSigning);
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const submitAttachmentForField = useMutation(
    api.documents.submitAttachmentForField,
  );

  const recordedRef = useRef(false);
  useEffect(() => {
    if (!data || "error" in data) return;
    if (recordedRef.current) return;
    recordedRef.current = true;
    void recordView({
      token,
      userAgent:
        typeof navigator !== "undefined" ? navigator.userAgent : "",
    }).catch((e) =>
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Something went wrong",
      ),
    );
  }, [data, token, recordView, toast]);

  const [values, setValues] = useState<Record<string, string>>({});
  const [sigFieldId, setSigFieldId] = useState<Id<"signatureFields"> | null>(
    null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [explainField, setExplainField] = useState<FieldDoc | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [mobilePhase, setMobilePhase] = useState<"guided" | "review">("guided");
  const [guidedIndex, setGuidedIndex] = useState(0);

  const [exitWarnOpen, setExitWarnOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [declineBusy, setDeclineBusy] = useState(false);

  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const [resumeBanner, setResumeBanner] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitFailCount, setSubmitFailCount] = useState(0);

  const [signingChatOpen, setSigningChatOpen] = useState(false);
  const [pulseChatPage, setPulseChatPage] = useState<number | null>(null);

  const [saveSigModalOpen, setSaveSigModalOpen] = useState(false);
  const [saveSigBusy, setSaveSigBusy] = useState(false);

  const confirmedNameRef = useRef<string | undefined>(undefined);
  const pendingSaveSigRef = useRef<{
    dataUrl: string;
    mode: "draw" | "type" | "upload";
    fontFamily?: string;
    fieldType: "signature" | "initial";
  } | null>(null);

  const [saveSigPayload, setSaveSigPayload] = useState<{
    dataUrl: string;
    mode: "draw" | "type" | "upload";
    fontFamily?: string;
    fieldType: "signature" | "initial";
  } | null>(null);

  const isDesktop = useMediaQueryLg();
  const online = useNavigatorOnline();

  const handleChatNavigate = useCallback(
    (_clauseTitle: string, pdfPage: number) => {
      if (!data || "error" in data) return;
      const pc = Math.max(1, data.document.pageCount ?? 1);
      const page = Math.min(Math.max(1, Math.floor(pdfPage)), pc);
      const dom = (
        typeof globalThis !== "undefined" && "document" in globalThis
          ? (globalThis as unknown as { document: Document }).document
          : undefined
      ) as Document | undefined;
      const el = dom?.getElementById(`pdf-page-${page}`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
      setPulseChatPage(page);
    },
    [data],
  );

  useEffect(() => {
    if (pulseChatPage === null) return;
    const dom = (
      typeof globalThis !== "undefined" && "document" in globalThis
        ? (globalThis as unknown as { document: Document }).document
        : undefined
    ) as Document | undefined;
    const el = dom?.getElementById(`pdf-page-${pulseChatPage}`);
    if (!el) return;
    el.classList.add("ring-4", "ring-brand-400", "rounded-sm");
    const t = window.setTimeout(() => {
      el.classList.remove("ring-4", "ring-brand-400", "rounded-sm");
      setPulseChatPage(null);
    }, 2200);
    return () => window.clearTimeout(t);
  }, [pulseChatPage]);

  useEffect(() => {
    if (!data || "error" in data) return;
    setValues((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const f of data.fields) {
        if (next[f._id] !== undefined) continue;
        if (f.type === "date") {
          if (f.autoFillToday === true) {
            continue;
          }
          next[f._id] = todayLocalYYYYMMDD();
          changed = true;
        } else if (f.type === "checkbox") {
          next[f._id] = "false";
          changed = true;
        } else if (f.type === "radio" || f.type === "dropdown") {
          next[f._id] = "";
          changed = true;
        } else if (f.type === "payment") {
          next[f._id] = "pending";
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [data]);

  const fields = useMemo((): FieldDoc[] => {
    if (!data || "error" in data) return [];
    return data.fields;
  }, [data]);

  const documentFields = useMemo((): FieldDoc[] => {
    if (!data || "error" in data) return [];
    const { fields: recipientFields, documentFields: allDocFields } = data;
    return allDocFields ?? recipientFields;
  }, [data]);

  const visibleFields = useMemo(() => {
    return fields.filter((f) =>
      evaluateCondition(f.condition, documentFields, values),
    );
  }, [fields, documentFields, values]);

  const sortedFields = useMemo(
    () => sortSigningFields(visibleFields),
    [visibleFields],
  );

  const recipientIdsSorted = useMemo(() => {
    if (!data || "error" in data) return [];
    return [data.recipient._id];
  }, [data]);

  const ringClass = useMemo(() => {
    if (!data || "error" in data) return RECIPIENT_RING_CLASSES[0];
    const ci = colorIndexForRecipient(
      [{ _id: data.recipient._id }],
      data.recipient._id,
    );
    return RECIPIENT_RING_CLASSES[ci] ?? RECIPIENT_RING_CLASSES[0];
  }, [data]);

  useEffect(() => {
    if (!data || "error" in data || sortedFields.length === 0) return;
    try {
      const raw = localStorage.getItem(draftStorageKey(token));
      if (!raw) return;
      const parsed = JSON.parse(raw) as { values?: Record<string, string> };
      if (!parsed.values || typeof parsed.values !== "object") return;
      let restored = false;
      setValues((prev) => {
        const next = { ...prev };
        for (const f of sortedFields) {
          const v = parsed.values![f._id];
          if (typeof v === "string") {
            next[f._id] = v;
            if (v.trim().length > 0) restored = true;
          }
        }
        return next;
      });
      if (restored) setResumeBanner(true);
    } catch {
      /* ignore */
    }
  }, [data, token, sortedFields]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(
          draftStorageKey(token),
          JSON.stringify({ values, savedAt: Date.now() }),
        );
      } catch {
        /* quota */
      }
    }, 400);
    return () => window.clearTimeout(id);
  }, [values, token]);

  const requiredFields = useMemo(
    () => visibleFields.filter((f) => f.required),
    [visibleFields],
  );

  const canSubmit = useMemo(() => {
    const requiredOk =
      requiredFields.length === 0
        ? true
        : requiredFields.every((f) =>
            isFieldComplete(f, values[f._id], values, documentFields),
          );
    const validationOk = !visibleFields.some((f) =>
      fieldFailsSigning(f, values[f._id]),
    );
    return requiredOk && validationOk;
  }, [documentFields, requiredFields, values, visibleFields]);

  const signingProgressFilled = useCallback(
    (field: FieldDoc) =>
      progressFieldFilled(field, values[field._id], values, documentFields),
    [values, documentFields],
  );

  const requiredFieldsComplete = useMemo(
    () =>
      requiredFields.length === 0
        ? true
        : requiredFields.every((f) =>
            isFieldComplete(f, values[f._id], values, documentFields),
          ),
    [requiredFields, values, documentFields],
  );

  const buildPayload = useCallback(() => {
    if (!data || "error" in data) return null;
    const signedAtMs = Date.now();
    const { fields: recipientFields, documentFields: allDocFields } = data;
    const docFs = allDocFields ?? recipientFields;
    const vf = recipientFields.filter((f: FieldDoc) =>
      evaluateCondition(f.condition, docFs, values),
    );
    return vf.map((f: FieldDoc) => {
      if (f.type === "date" && f.autoFillToday === true) {
        return {
          fieldId: f._id,
          value: formatSigningStamp(signedAtMs),
        };
      }
      if (f.type === "formula") {
        const lookup = (id: string) =>
          values[id] ?? docFs.find((x: FieldDoc) => x._id === id)?.value;
        const r = evaluateFormula(f.formula ?? "", lookup);
        const str = r.ok ? formatFormulaNumber(r.value) : "";
        return { fieldId: f._id, value: str };
      }
      return {
        fieldId: f._id,
        value: values[f._id] ?? (f.type === "checkbox" ? "false" : ""),
      };
    });
  }, [data, values]);

  const runSubmit = useCallback(async () => {
    if (!data || "error" in data) return;
    const fieldValues = buildPayload();
    if (!fieldValues) return;
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitSignature({
        token,
        fieldValues,
        userAgent: ua,
        confirmedName: confirmedNameRef.current?.trim() || undefined,
      });
      try {
        localStorage.removeItem(draftStorageKey(token));
        sessionStorage.removeItem(pendingSubmitKey(token));
      } catch {
        /* ignore */
      }
      confirmedNameRef.current = undefined;
      setSubmitFailCount(0);
      const capture = pendingSaveSigRef.current;
      pendingSaveSigRef.current = null;
      if (capture) {
        setSaveSigPayload(capture);
        setSaveSigModalOpen(true);
      } else {
        router.push(
          currentDocumentId
            ? `/sign/${encodeURIComponent(token)}/complete?documentId=${encodeURIComponent(String(currentDocumentId))}`
            : `/sign/${encodeURIComponent(token)}/complete`,
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const netFail =
        typeof navigator !== "undefined" &&
        (!navigator.onLine ||
          msg.toLowerCase().includes("fetch") ||
          msg.toLowerCase().includes("network"));
      if (netFail) {
        try {
          sessionStorage.setItem(
            pendingSubmitKey(token),
            JSON.stringify({
              fieldValues,
              userAgent: ua,
              confirmedName: confirmedNameRef.current?.trim() || undefined,
            }),
          );
        } catch {
          /* ignore */
        }
        toast.error("Working offline — your progress is saved. We'll retry when you're back online.");
      } else if (msg.includes("missing_required")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError("Please complete all required fields.");
      } else if (msg.includes("validation_failed")) {
        const cut = msg.indexOf(":");
        setSubmitFailCount((c) => c + 1);
        setSubmitError(
          cut >= 0 ? msg.slice(cut + 1).trim() : "Invalid field value.",
        );
      } else if (msg.includes("verification_locked")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError(
          "Signing is locked after failed verification. Contact the document sender.",
        );
      } else if (msg.includes("verification_required")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError("Complete identity verification before submitting.");
      } else if (msg.includes("expired")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError(ERROR_COPY.expired);
      } else if (msg.includes("voided")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError(ERROR_COPY.voided);
      } else if (msg.includes("invalid_token")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError(ERROR_COPY.invalid_token);
      } else if (msg.includes("invalid_status")) {
        setSubmitFailCount((c) => c + 1);
        setSubmitError("This session is no longer valid. Refresh the page.");
      } else {
        setSubmitFailCount((c) => c + 1);
        setSubmitError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  }, [buildPayload, currentDocumentId, data, router, submitSignature, token, toast]);

  useEffect(() => {
    const flush = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem(pendingSubmitKey(token));
      } catch {
        return;
      }
      if (!raw) return;
      let parsed: {
        fieldValues: { fieldId: Id<"signatureFields">; value: string }[];
        userAgent: string;
        confirmedName?: string;
      };
      try {
        parsed = JSON.parse(raw) as typeof parsed;
      } catch {
        return;
      }
      if (!parsed.fieldValues?.length) return;
      try {
        await submitSignature({
          token,
          fieldValues: parsed.fieldValues,
          userAgent:
            parsed.userAgent ||
            (typeof navigator !== "undefined" ? navigator.userAgent : ""),
          confirmedName: parsed.confirmedName?.trim() || undefined,
        });
        sessionStorage.removeItem(pendingSubmitKey(token));
        try {
          localStorage.removeItem(draftStorageKey(token));
        } catch {
          /* ignore */
        }
        if (currentDocumentId) {
          router.push(
            `/sign/${encodeURIComponent(token)}/complete?documentId=${encodeURIComponent(String(currentDocumentId))}`,
          );
        } else {
          router.push(`/sign/${encodeURIComponent(token)}/complete`);
        }
      } catch {
        /* keep queued */
      }
    };
    window.addEventListener("online", flush);
    const interval = window.setInterval(flush, 20000);
    void flush();
    return () => {
      window.removeEventListener("online", flush);
      window.clearInterval(interval);
    };
  }, [currentDocumentId, router, submitSignature, token]);

  const handleConfirmDecline = useCallback(async () => {
    const t = declineReason.trim();
    if (t.length < 10) {
      toast.error("Please enter at least 10 characters.");
      return;
    }
    setDeclineBusy(true);
    try {
      await declineSigning({ token, reason: t });
      try {
        localStorage.removeItem(draftStorageKey(token));
        sessionStorage.removeItem(pendingSubmitKey(token));
      } catch {
        /* ignore */
      }
      router.push(`/sign/${encodeURIComponent(token)}/declined`);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not decline. Try again.",
      );
    } finally {
      setDeclineBusy(false);
      setDeclineOpen(false);
    }
  }, [declineReason, declineSigning, router, token, toast]);

  const navigateSigningComplete = useCallback(
    (documentId?: Id<"documents">) => {
      router.push(
        documentId
          ? `/sign/${encodeURIComponent(token)}/complete?documentId=${encodeURIComponent(String(documentId))}`
          : `/sign/${encodeURIComponent(token)}/complete`,
      );
    },
    [router, token],
  );

  const dismissSaveSigModal = useCallback(() => {
    setSaveSigModalOpen(false);
    setSaveSigPayload(null);
    if (currentDocumentId) {
      navigateSigningComplete(currentDocumentId);
    } else {
      navigateSigningComplete();
    }
  }, [currentDocumentId, navigateSigningComplete]);

  const confirmSaveSigModal = useCallback(async () => {
    if (!saveSigPayload) {
      dismissSaveSigModal();
      return;
    }
    setSaveSigBusy(true);
    try {
      await saveSignatureMut({
        token,
        dataUrl: saveSigPayload.dataUrl,
        mode: saveSigPayload.mode,
        fontFamily: saveSigPayload.fontFamily,
        fieldType: saveSigPayload.fieldType,
      });
      toast.success("Saved for next time.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaveSigBusy(false);
      setSaveSigModalOpen(false);
      setSaveSigPayload(null);
      if (currentDocumentId) {
        navigateSigningComplete(currentDocumentId);
      } else {
        navigateSigningComplete();
      }
    }
  }, [
    dismissSaveSigModal,
    navigateSigningComplete,
    currentDocumentId,
    saveSigPayload,
    saveSignatureMut,
    toast,
    token,
  ]);

  if (data === undefined) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center text-neutral-600">
        Loading…
      </div>
    );
  }

  if ("error" in data) {
    const code = data.error as SigningQueryError;
    return (
      <SigningTerminalState
        code={code}
        documentId={data.documentId as Id<"documents"> | undefined}
      />
    );
  }

  const { recipient, document, pdfUrl, identityVerification } = data;

  if (
    identityVerification &&
    (identityVerification.locked || identityVerification.needsVerification)
  ) {
    return (
      <VerifyIdentity
        token={token}
        documentTitle={document.title}
        creatorEmail={document.createdBy}
        identityVerification={identityVerification}
      />
    );
  }

  if (!pdfUrl) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center text-red-700">
        Could not load the PDF for this document.
      </div>
    );
  }

  const sigField =
    sigFieldId !== null
      ? fields.find((f) => f._id === sigFieldId)
      : undefined;

  const currentGuidedField = sortedFields[guidedIndex] ?? sortedFields[0];
  const guidedStepNum =
    mobilePhase === "guided"
      ? Math.min(guidedIndex + 1, Math.max(1, sortedFields.length))
      : sortedFields.length;
  const lastGuidedStep =
    mobilePhase === "guided" &&
    sortedFields.length > 0 &&
    guidedIndex >= sortedFields.length - 1;

  const stepCanAdvance =
    !currentGuidedField ||
    (isFieldComplete(
      currentGuidedField,
      values[currentGuidedField._id],
      values,
      documentFields,
    ) &&
      !fieldFailsSigning(currentGuidedField, values[currentGuidedField._id]));

  const overflowMenu = (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-lg px-2 py-2 text-xl font-bold text-neutral-600 hover:bg-neutral-100 [&::-webkit-details-marker]:hidden">
        ⋮
      </summary>
      <div className="absolute right-0 z-50 mt-1 min-w-[12rem] rounded-lg border border-neutral-200 bg-white py-1 text-sm shadow-lg">
        <button
          type="button"
          className="block w-full px-4 py-3 text-left text-red-700 hover:bg-red-50"
          onClick={() => {
            setDeclineOpen(true);
          }}
        >
          Decline to sign
        </button>
      </div>
    </details>
  );

  const offlineBannerStrip =
    !online ? (
      <div
        className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-950"
        role="status"
      >
        Working offline — your progress is saved on this device.
      </div>
    ) : null;

  const resumeBannerStrip =
    resumeBanner ? (
      <div
        className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-center text-xs font-medium text-emerald-950"
        role="status"
      >
        We saved your progress — picking up where you left off.
      </div>
    ) : null;

  if (isDesktop) {
    return (
      <div
        className={`relative mx-auto max-w-4xl px-4 pb-40 ${sortedFields.length > 0 ? "pt-28 sm:pt-32" : "pt-8"}`}
      >
        <div className="fixed left-0 right-0 top-0 z-[92] flex flex-col bg-white/98 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-white/90">
          {offlineBannerStrip}
          {resumeBannerStrip}
          <SigningProgress
            variant="desktop"
            sortedFields={sortedFields}
            progressInput={{ isFilled: signingProgressFilled }}
          />
        </div>

        <header className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 pb-6">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold text-neutral-900">
              {document.title}
            </h1>
            <p className="mt-2 text-neutral-600">
              Signing as{" "}
              <span className="font-medium text-neutral-800">
                {recipient.name}
              </span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="rounded-lg px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
              onClick={() => setHelpDrawerOpen(true)}
            >
              Need help?
            </button>
            {overflowMenu}
          </div>
        </header>

        <DocumentLegalPreview
          extractedPageTexts={document.extractedPageTexts}
          summaryFallback={document.aiAnalysis?.summary}
        />

        <PDFViewer
          fileUrl={pdfUrl}
          renderPageOverlay={(pageNumber) => (
            <SigningFieldLayer
              fields={visibleFields.filter((f) => f.page === pageNumber)}
              documentFields={documentFields}
              values={values}
              setValues={setValues}
              onOpenSignature={(fieldId) => setSigFieldId(fieldId)}
              onExplainField={(field) => setExplainField(field)}
              token={token}
              generateUploadUrl={generateUploadUrl}
              submitAttachmentForField={submitAttachmentForField}
            />
          )}
        />

        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-neutral-200 bg-white/95 px-4 py-4 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur supports-[backdrop-filter]:bg-white/80">
          <div className="mx-auto flex max-w-4xl flex-col gap-3">
            {submitError ? (
              <div
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900"
                role="alert"
              >
                <p>{submitError}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-md bg-red-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                    onClick={() => void runSubmit()}
                  >
                    Try again
                  </button>
                  {submitFailCount >= 2 ? (
                    <a
                      className="rounded-md px-2 py-1.5 text-xs font-semibold text-red-950 underline"
                      href={`mailto:${encodeURIComponent(document.createdBy)}?subject=${encodeURIComponent(`Signing issue — ${document.title}`)}`}
                    >
                      Contact the sender
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                disabled={!canSubmit || submitting}
                onClick={() => setConfirmOpen(true)}
                className={`rounded-lg px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 ${
                  requiredFieldsComplete && !submitting
                    ? "animate-pulse bg-emerald-600 hover:bg-emerald-700"
                    : "bg-blue-600"
                }`}
              >
                {submitting ? "Submitting…" : "Submit"}
              </button>
            </div>
          </div>
        </div>

        <SignerHelpDrawer
          open={helpDrawerOpen}
          onClose={() => setHelpDrawerOpen(false)}
          creatorEmail={document.createdBy}
        />

        {explainField ? (
          <ClauseExplainer
            key={explainField._id}
            onClose={() => setExplainField(null)}
            token={token}
            documentId={document._id}
            pdfUrl={pdfUrl}
            pageNumber={explainField.page}
            fieldLabel={`${recipient.name} — ${
              FIELD_SHORT_LABEL[
                explainField.type as keyof typeof FIELD_SHORT_LABEL
              ]
            }`}
          />
        ) : null}

        {signingChatOpen ? (
          <AIChatPanel
            documentId={document._id}
            document={document}
            viewerEmail={recipient.email}
            signingRecipientId={recipient._id}
            signingToken={token}
            variant="drawer"
            drawerOpen
            onCloseDrawer={() => setSigningChatOpen(false)}
            onNavigateToClause={handleChatNavigate}
          />
        ) : null}

        <button
          type="button"
          className="fixed bottom-[calc(140px+env(safe-area-inset-bottom))] right-6 z-[115] flex min-h-[44px] items-center gap-2 rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-neutral-800 shadow-lg hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          onClick={() => setSigningChatOpen(true)}
          aria-label="Open document chat"
        >
          Ask
        </button>

        <SignatureInput
          open={sigFieldId !== null}
          onClose={() => setSigFieldId(null)}
          onComplete={(result) => {
            if (sigFieldId) {
              setValues((prev) => ({
                ...prev,
                [sigFieldId]: result.dataUrl,
              }));
            }
            confirmedNameRef.current = result.confirmedName;
            if (!result.fromSavedLibrary) {
              pendingSaveSigRef.current = {
                dataUrl: result.dataUrl,
                mode: result.mode,
                fontFamily: result.fontFamily,
                fieldType:
                  sigField?.type === "initial" ? "initial" : "signature",
              };
            } else {
              pendingSaveSigRef.current = null;
            }
            setSigFieldId(null);
          }}
          recipientEmail={recipient.email}
          signingToken={token}
          fieldMode={
            sigField?.type === "initial" ? "initial" : "signature"
          }
          typedPlaceholder={recipient.name}
          title={
            sigField?.type === "initial"
              ? "Your initials"
              : "Your signature"
          }
        />

        <Modal
          open={confirmOpen}
          onClose={() => !submitting && setConfirmOpen(false)}
          titleId="confirm-sign-title"
          panelClassName="max-w-md p-6"
        >
          <h2
            id="confirm-sign-title"
            className="text-lg font-semibold text-neutral-900"
          >
            Confirm signature
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-neutral-600">
            By clicking Sign, you agree this is your legal signature.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              disabled={submitting}
              onClick={() => void runSubmit()}
            >
              {submitting ? "Signing…" : "Sign"}
            </button>
          </div>
        </Modal>

        <Modal
          open={declineOpen}
          onClose={() => !declineBusy && setDeclineOpen(false)}
          titleId="decline-title"
          panelClassName="max-w-md p-6"
        >
          <h2 id="decline-title" className="text-lg font-semibold text-neutral-900">
            Decline to sign
          </h2>
          <p className="mt-2 text-sm text-neutral-600">
            Please explain briefly why you&apos;re declining (minimum 10
            characters).
          </p>
          <textarea
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            rows={4}
            className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 outline-none ring-blue-500 focus:ring-2"
            placeholder="Reason…"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
              disabled={declineBusy}
              onClick={() => setDeclineOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              disabled={declineBusy || declineReason.trim().length < 10}
              onClick={() => void handleConfirmDecline()}
            >
              {declineBusy ? "Submitting…" : "Decline"}
            </button>
          </div>
        </Modal>

        <Modal
          open={saveSigModalOpen}
          onClose={() => !saveSigBusy && dismissSaveSigModal()}
          titleId="save-sig-prompt-title"
          panelClassName="max-w-md p-6"
        >
          <h2
            id="save-sig-prompt-title"
            className="text-lg font-semibold text-neutral-900"
          >
            Save this signature for next time?
          </h2>
          <p className="mt-2 text-sm text-neutral-600">
            Tap below to save it for future documents signed with this email.
          </p>
          <div className="mt-6 flex justify-end">
            <button
              type="button"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              disabled={saveSigBusy}
              onClick={() => void confirmSaveSigModal()}
            >
              {saveSigBusy ? "Saving…" : "Save for next time"}
            </button>
          </div>
        </Modal>
      </div>
    );
  }

  /* ——— Mobile guided flow ——— */
  return (
    <div className="flex min-h-[100dvh] flex-col bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="sticky top-0 z-40 flex flex-col bg-white shadow-sm">
        {offlineBannerStrip}
        {resumeBannerStrip}
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-200 px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-full text-xl text-neutral-600 hover:bg-neutral-100"
            aria-label="Exit signing"
            onClick={() => setExitWarnOpen(true)}
          >
            ✕
          </button>
          <div className="min-w-0 flex-1 text-center">
            {mobilePhase === "guided" && sortedFields.length > 0 ? null : (
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Review
              </p>
            )}
            <p className="truncate text-sm font-semibold text-neutral-900">
              {document.title}
            </p>
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg px-2 py-2 text-xs font-semibold text-blue-700"
            onClick={() => setHelpDrawerOpen(true)}
          >
            Help
          </button>
          {overflowMenu}
        </div>
        {mobilePhase === "guided" && sortedFields.length > 0 ? (
          <SigningProgress
            variant="mobile-guided"
            sortedFields={sortedFields}
            progressInput={{ isFilled: signingProgressFilled }}
            guidedStepDisplay={guidedStepNum}
          />
        ) : null}
      </div>

      {mobilePhase === "guided" && sortedFields.length > 0 && currentGuidedField ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3">
            <SigningPdfCrop
              pdfUrl={pdfUrl}
              pageNumber={currentGuidedField.page}
              field={{
                x: currentGuidedField.x,
                y: currentGuidedField.y,
                width: currentGuidedField.width,
                height: currentGuidedField.height,
              }}
              ringClassName={ringClass}
            />
            <div className="mt-6 space-y-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    <span className="sr-only">
                      {guidedHeading(currentGuidedField)},{" "}
                      {currentGuidedField.required ? "required" : "optional"}
                    </span>
                    <span aria-hidden="true">
                      {guidedHeading(currentGuidedField)}
                      {currentGuidedField.required ? (
                        <span className="text-red-600"> *</span>
                      ) : (
                        <span className="text-neutral-400"> (optional)</span>
                      )}
                    </span>
                  </p>
                  <FieldHelpPopover
                    field={currentGuidedField}
                    onExplainClause={(f) => setExplainField(f)}
                  />
                </div>
                <GuidedFieldControls
                  field={currentGuidedField}
                  recipientName={recipient.name}
                  documentFields={documentFields}
                  values={values}
                  setValues={setValues}
                  onOpenSignature={(id) => setSigFieldId(id)}
                  token={token}
                  generateUploadUrl={generateUploadUrl}
                  submitAttachmentForField={submitAttachmentForField}
                />
              </div>
            </div>
          </div>

          <div className="sticky bottom-0 z-30 flex shrink-0 gap-3 border-t border-neutral-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={guidedIndex <= 0}
              className="min-h-[48px] flex-1 rounded-xl border border-neutral-300 bg-white py-3 text-sm font-semibold text-neutral-800 disabled:opacity-40"
              onClick={() =>
                setGuidedIndex((i) => Math.max(0, i - 1))
              }
            >
              Back
            </button>
            <button
              type="button"
              disabled={!stepCanAdvance}
              className="min-h-[48px] flex-[1.2] rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                if (lastGuidedStep) {
                  setMobilePhase("review");
                } else {
                  setGuidedIndex((i) =>
                    Math.min(sortedFields.length - 1, i + 1),
                  );
                }
              }}
            >
              {lastGuidedStep ? "Review & Sign" : "Next"}
            </button>
          </div>
        </>
      ) : mobilePhase === "review" ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-28 pt-4">
            <h2 className="text-lg font-semibold text-neutral-900">
              Review your responses
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Tap any row to edit before submitting.
            </p>
            <ul className="mt-4 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {sortedFields.map((f, idx) => {
                const preview = formatFieldValuePreview(
                  f,
                  values[f._id],
                  values,
                  documentFields,
                );
                return (
                  <li key={f._id}>
                    <button
                      type="button"
                      className="flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-neutral-50 touch-manipulation"
                      onClick={() => {
                        setGuidedIndex(idx);
                        setMobilePhase("guided");
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                          {guidedHeading(f)}
                        </p>
                        <p className="mt-1 break-words text-sm text-neutral-900">
                          {preview.thumbSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element -- preview data URL
                            <img
                              src={preview.thumbSrc}
                              alt=""
                              className="max-h-14 max-w-full object-contain"
                            />
                          ) : (
                            preview.label
                          )}
                        </p>
                      </div>
                      <span className="shrink-0 text-neutral-400">Edit</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-neutral-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
            {submitError ? (
              <div
                className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900"
                role="alert"
              >
                <p>{submitError}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-md bg-red-900 px-3 py-1.5 text-xs font-semibold text-white"
                    onClick={() => void runSubmit()}
                  >
                    Try again
                  </button>
                  {submitFailCount >= 2 ? (
                    <a
                      className="rounded-md px-2 py-1.5 text-xs font-semibold text-red-950 underline"
                      href={`mailto:${encodeURIComponent(document.createdBy)}`}
                    >
                      Contact the sender
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
            <button
              type="button"
              disabled={!canSubmit || submitting}
              className={`min-h-[52px] w-full rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-40 ${
                requiredFieldsComplete && !submitting
                  ? "animate-pulse bg-emerald-600"
                  : "bg-blue-600"
              }`}
              onClick={() => setConfirmOpen(true)}
            >
              I agree — submit signed document
            </button>
            <button
              type="button"
              className="mt-2 w-full py-2 text-sm font-medium text-neutral-600"
              onClick={() => {
                setGuidedIndex(Math.max(0, sortedFields.length - 1));
                setMobilePhase("guided");
              }}
            >
              ← Back to fields
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center px-4 text-neutral-600">
          No fields assigned to you.
        </div>
      )}

      {signingChatOpen ? (
        <AIChatPanel
          documentId={document._id}
          document={document}
          viewerEmail={recipient.email}
          signingRecipientId={recipient._id}
          signingToken={token}
          variant="drawer"
          drawerOpen
          onCloseDrawer={() => setSigningChatOpen(false)}
          onNavigateToClause={handleChatNavigate}
        />
      ) : null}

      <SignerHelpDrawer
        open={helpDrawerOpen}
        onClose={() => setHelpDrawerOpen(false)}
        creatorEmail={document.createdBy}
      />

      <button
        type="button"
        className="fixed bottom-[calc(120px+env(safe-area-inset-bottom))] right-4 z-[115] flex min-h-[44px] items-center gap-2 rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-neutral-800 shadow-lg hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        onClick={() => setSigningChatOpen(true)}
        aria-label="Open document chat"
      >
        Ask
      </button>

      <SignatureInput
        open={sigFieldId !== null}
        onClose={() => setSigFieldId(null)}
        signingUx="mobile"
        typedPlaceholder={recipient.name}
        onComplete={(result) => {
          if (sigFieldId) {
            setValues((prev) => ({
              ...prev,
              [sigFieldId]: result.dataUrl,
            }));
          }
          confirmedNameRef.current = result.confirmedName;
          if (!result.fromSavedLibrary) {
            pendingSaveSigRef.current = {
              dataUrl: result.dataUrl,
              mode: result.mode,
              fontFamily: result.fontFamily,
              fieldType:
                sigField?.type === "initial" ? "initial" : "signature",
            };
          } else {
            pendingSaveSigRef.current = null;
          }
          setSigFieldId(null);
        }}
        recipientEmail={recipient.email}
        signingToken={token}
        fieldMode={
          sigField?.type === "initial" ? "initial" : "signature"
        }
        title={
          sigField?.type === "initial"
            ? "Your initials"
            : "Your signature"
        }
      />

      <Modal
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        titleId="confirm-sign-title-mobile"
        panelClassName="max-w-md p-6"
      >
        <h2
          id="confirm-sign-title-mobile"
          className="text-lg font-semibold text-neutral-900"
        >
          Submit signed document?
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">
          By continuing, you agree this is your legal signature.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
            onClick={() => setConfirmOpen(false)}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={submitting}
            onClick={() => void runSubmit()}
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
        </div>
      </Modal>

      <Modal
        open={exitWarnOpen}
        onClose={() => setExitWarnOpen(false)}
        titleId="exit-sign-title"
        panelClassName="max-w-md p-6"
      >
        <h2 id="exit-sign-title" className="text-lg font-semibold text-neutral-900">
          Leave signing?
        </h2>
        <p className="mt-2 text-sm text-neutral-600">
          Your progress is saved on this device. You can return using the same
          link.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-lg px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
            onClick={() => setExitWarnOpen(false)}
          >
            Stay
          </button>
          <Link
            href="/"
            className="rounded-lg bg-neutral-200 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-300"
          >
            Leave
          </Link>
        </div>
      </Modal>

      <Modal
        open={declineOpen}
        onClose={() => !declineBusy && setDeclineOpen(false)}
        titleId="decline-title-mobile"
        panelClassName="max-w-md p-6"
      >
        <h2 id="decline-title-mobile" className="text-lg font-semibold text-neutral-900">
          Decline to sign
        </h2>
        <p className="mt-2 text-sm text-neutral-600">
          Please explain briefly why you&apos;re declining (minimum 10
          characters).
        </p>
        <textarea
          value={declineReason}
          onChange={(e) => setDeclineReason(e.target.value)}
          rows={4}
          className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 outline-none ring-blue-500 focus:ring-2"
          placeholder="Reason…"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-lg px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
            disabled={declineBusy}
            onClick={() => setDeclineOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            disabled={declineBusy || declineReason.trim().length < 10}
            onClick={() => void handleConfirmDecline()}
          >
            {declineBusy ? "Submitting…" : "Decline"}
          </button>
        </div>
      </Modal>

      <Modal
        open={saveSigModalOpen}
        onClose={() => !saveSigBusy && dismissSaveSigModal()}
        titleId="save-sig-prompt-title-mobile"
        panelClassName="max-w-md p-6"
      >
        <h2
          id="save-sig-prompt-title-mobile"
          className="text-lg font-semibold text-neutral-900"
        >
          Save this signature for next time?
        </h2>
        <p className="mt-2 text-sm text-neutral-600">
          Tap below to save it for future documents signed with this email.
        </p>
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={saveSigBusy}
            onClick={() => void confirmSaveSigModal()}
          >
            {saveSigBusy ? "Saving…" : "Save for next time"}
          </button>
        </div>
      </Modal>
    </div>
  );
}

type AttachmentSubmitFn = (args: {
  token: string;
  fieldId: Id<"signatureFields">;
  storageId: Id<"_storage">;
  filename: string;
}) => Promise<unknown>;

function SigningExtraControls({
  compact,
  field,
  documentFields,
  values,
  value,
  setValues,
  token,
  generateUploadUrl,
  submitAttachmentForField,
}: {
  compact: boolean;
  field: FieldDoc;
  documentFields: FieldDoc[];
  values: Record<string, string>;
  value: string | undefined;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  token: string;
  generateUploadUrl: () => Promise<string>;
  submitAttachmentForField: AttachmentSubmitFn;
}) {
  const toast = useToast();
  const shortLabel =
    FIELD_SHORT_LABEL[field.type as keyof typeof FIELD_SHORT_LABEL] ??
    field.type;
  const reqPart = field.required ? "required" : "optional";
  const [attachBusy, setAttachBusy] = useState(false);

  const gid =
    field.type === "radio" ? radioGroupIdentity(field) : "";

  if (
    field.type !== "radio" &&
    field.type !== "dropdown" &&
    field.type !== "attachment" &&
    field.type !== "formula" &&
    field.type !== "payment"
  ) {
    return null;
  }

  if (field.type === "radio") {
    const opts = field.options ?? [];
    const outerCls = compact
      ? "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pb-1 pt-4"
      : "mt-3 space-y-2";
    const rowCls = compact
      ? "flex cursor-pointer items-start gap-1 text-[10px] leading-tight"
      : "flex cursor-pointer items-start gap-2 text-sm";
    const inputCls = compact ? "mt-0.5 h-3 w-3 shrink-0" : "mt-0.5 h-4 w-4 shrink-0";

    return (
      <div className={outerCls}>
        {opts.map((opt) => (
          <label key={`${field._id}-${opt.value}`} className={rowCls}>
            <input
              type="radio"
              name={`sign-radio-${token}-${field.page}-${gid}`}
              checked={(value ?? "") === opt.value}
              aria-label={`${shortLabel}, ${reqPart}, ${opt.label}`}
              onChange={() => {
                setValues((prev) => {
                  const next = { ...prev, [field._id]: opt.value };
                  for (const f of documentFields) {
                    if (
                      f.type === "radio" &&
                      f.page === field.page &&
                      radioGroupIdentity(f) === gid &&
                      f._id !== field._id
                    ) {
                      next[f._id] = "";
                    }
                  }
                  return next;
                });
              }}
              className={`${inputCls} border-neutral-300 text-blue-600 focus:ring-blue-500`}
            />
            <span className="min-w-0 break-words">{opt.label}</span>
          </label>
        ))}
      </div>
    );
  }

  if (field.type === "dropdown") {
    const opts = field.options ?? [];
    const selCls = compact
      ? "box-border w-full min-w-0 rounded border bg-white px-1 py-0.5 text-[11px] text-neutral-900 outline-none focus:ring-1 focus:ring-blue-500"
      : "min-h-[48px] w-full rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 outline-none focus:ring-2 focus:ring-blue-400";

    return (
      <div className={compact ? "" : "mt-3"}>
        <select
          value={value ?? ""}
          aria-label={`${shortLabel}, ${reqPart}`}
          onChange={(e) =>
            setValues((prev) => ({
              ...prev,
              [field._id]: e.target.value,
            }))
          }
          className={selCls}
        >
          <option value="">Select…</option>
          {opts.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (field.type === "attachment") {
    const fname = attachmentDisplayName(field, value);
    const outerCls = compact
      ? "flex min-h-0 flex-1 flex-col justify-center gap-1 px-1 pb-1 pt-4"
      : "mt-3 space-y-2";

    return (
      <div className={outerCls}>
        <p
          className={
            compact
              ? "truncate text-[10px] text-neutral-700"
              : "text-sm text-neutral-700"
          }
        >
          {fname || "No file chosen"}
        </p>
        <input
          type="file"
          disabled={attachBusy}
          aria-label={`${shortLabel}, ${reqPart}`}
          accept={attachmentAcceptAttr(field)}
          onChange={(e) => {
            const inputEl = e.target;
            const file = inputEl.files?.[0];
            inputEl.value = "";
            if (!file) return;
            void (async () => {
              setAttachBusy(true);
              try {
                const url = await generateUploadUrl();
                const { storageId } = await uploadSigningFile(url, file);
                await submitAttachmentForField({
                  token,
                  fieldId: field._id,
                  storageId: storageId as Id<"_storage">,
                  filename: file.name,
                });
                const payload = JSON.stringify({
                  storageId,
                  filename: file.name,
                });
                setValues((prev) => ({ ...prev, [field._id]: payload }));
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Upload failed",
                );
              } finally {
                setAttachBusy(false);
              }
            })();
          }}
          className={
            compact
              ? "max-w-full text-[10px] file:mr-1 file:text-[10px]"
              : "w-full text-sm file:mr-2"
          }
        />
        {attachBusy ? (
          <p className={compact ? "text-[9px] text-neutral-500" : "text-xs text-neutral-500"}>
            Uploading…
          </p>
        ) : null}
      </div>
    );
  }

  if (field.type === "formula") {
    const computed = formulaComputedText(field, values, documentFields);
    const boxCls = compact
      ? "flex min-h-0 flex-1 flex-col justify-center px-1 pb-1 pt-4 text-[11px] font-medium tabular-nums text-neutral-900"
      : "mt-3 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-3 text-base font-medium tabular-nums text-neutral-900";

    return (
      <div className={boxCls} role="status">
        {computed || "—"}
      </div>
    );
  }

  if (field.type === "payment") {
    const pay = field.payment;
    const amt =
      pay !== undefined ? (pay.amountCents / 100).toFixed(2) : "?";
    const cur = pay?.currency ?? "USD";
    const outerCls = compact
      ? "flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-1 pb-1 pt-4"
      : "mt-3 space-y-1";

    return (
      <div className={outerCls}>
        <div
          className={
            compact
              ? "rounded border border-amber-200 bg-amber-50 px-1 py-1 text-[10px] font-semibold leading-snug text-amber-950"
              : "rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-950"
          }
        >
          Payment placeholder — {cur} {amt}
        </div>
        {pay?.description ? (
          <p
            className={
              compact ? "text-[9px] text-neutral-600" : "text-xs text-neutral-600"
            }
          >
            {pay.description}
          </p>
        ) : null}
      </div>
    );
  }

  return null;
}

function GuidedFieldControls({
  field,
  recipientName,
  documentFields,
  values,
  setValues,
  onOpenSignature,
  token,
  generateUploadUrl,
  submitAttachmentForField,
}: {
  field: FieldDoc;
  recipientName: string;
  documentFields: FieldDoc[];
  values: Record<string, string>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onOpenSignature: (id: Id<"signatureFields">) => void;
  token: string;
  generateUploadUrl: () => Promise<string>;
  submitAttachmentForField: AttachmentSubmitFn;
}) {
  const v = values[field._id];
  const validationErr = signingValidationMessage(field, v);
  const shortLabel =
    FIELD_SHORT_LABEL[field.type as keyof typeof FIELD_SHORT_LABEL] ??
    field.type;
  const reqPart = field.required ? "required" : "optional";

  if (field.type === "signature" || field.type === "initial") {
    return (
      <button
        type="button"
        className="mt-3 flex min-h-[120px] w-full items-center justify-center rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/40 px-3 py-4 touch-manipulation"
        onClick={() => onOpenSignature(field._id)}
        aria-label={`${shortLabel}, ${reqPart}. Tap to ${field.type === "initial" ? "add initials" : "sign"}.`}
      >
        <SignatureValuePreview
          value={v}
          compact={field.type === "initial"}
        />
      </button>
    );
  }

  if (field.type === "date" && field.autoFillToday === true) {
    return (
      <p className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3 text-sm text-neutral-700">
        The signing date will be filled automatically when you submit (MMM DD,
        YYYY).
      </p>
    );
  }

  if (field.type === "date") {
    return (
      <div className="mt-3 space-y-2">
        <input
          type="date"
          value={v ?? todayLocalYYYYMMDD()}
          onChange={(e) =>
            setValues((prev) => ({ ...prev, [field._id]: e.target.value }))
          }
          aria-label={`${shortLabel}, ${reqPart}`}
          aria-invalid={validationErr ? true : undefined}
          className={`min-h-[48px] w-full rounded-xl border px-3 py-3 text-base text-neutral-900 ${
            validationErr
              ? "border-red-500 ring-1 ring-red-200"
              : "border-neutral-300"
          }`}
        />
        <p className="text-center text-xs tabular-nums text-neutral-500">
          {isoDateToMMDDYYYY(v ?? todayLocalYYYYMMDD())}
        </p>
        {validationErr ? (
          <p className="text-sm text-red-600" role="alert">
            {validationErr}
          </p>
        ) : null}
      </div>
    );
  }

  if (field.type === "text") {
    return (
      <div className="mt-3 space-y-2">
        <input
          type="text"
          value={v ?? ""}
          placeholder={recipientName}
          readOnly={field.lockedAfterPrefill === true}
          onChange={(e) =>
            setValues((prev) => ({ ...prev, [field._id]: e.target.value }))
          }
          aria-label={`${shortLabel}, ${reqPart}`}
          aria-invalid={validationErr ? true : undefined}
          className={`min-h-[48px] w-full rounded-xl border px-3 py-3 text-base text-neutral-900 ${
            validationErr
              ? "border-red-500 ring-1 ring-red-200"
              : "border-neutral-300"
          }`}
        />
        {validationErr ? (
          <p className="text-sm text-red-600" role="alert">
            {validationErr}
          </p>
        ) : null}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <label className="mt-4 flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-neutral-300 px-4 py-4 touch-manipulation">
        <input
          type="checkbox"
          checked={(v ?? "false") === "true"}
          onChange={(e) =>
            setValues((prev) => ({
              ...prev,
              [field._id]: e.target.checked ? "true" : "false",
            }))
          }
          aria-label={`${shortLabel}, ${reqPart}`}
          className="h-6 w-6 rounded border-neutral-300 text-blue-600"
        />
        <span className="text-base font-medium text-neutral-900">
          I agree to this statement
        </span>
      </label>
    );
  }

  if (
    field.type === "radio" ||
    field.type === "dropdown" ||
    field.type === "attachment" ||
    field.type === "formula" ||
    field.type === "payment"
  ) {
    return (
      <SigningExtraControls
        compact={false}
        field={field}
        documentFields={documentFields}
        values={values}
        value={v}
        setValues={setValues}
        token={token}
        generateUploadUrl={generateUploadUrl}
        submitAttachmentForField={submitAttachmentForField}
      />
    );
  }

  return null;
}

function SigningFieldLayer({
  fields,
  documentFields,
  values,
  setValues,
  onOpenSignature,
  onExplainField,
  token,
  generateUploadUrl,
  submitAttachmentForField,
}: {
  fields: FieldDoc[];
  documentFields: FieldDoc[];
  values: Record<string, string>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onOpenSignature: (id: Id<"signatureFields">) => void;
  onExplainField: (field: FieldDoc) => void;
  token: string;
  generateUploadUrl: () => Promise<string>;
  submitAttachmentForField: AttachmentSubmitFn;
}) {
  return (
    <>
      {fields.map((field) => (
        <SigningFieldBox
          key={field._id}
          field={field}
          documentFields={documentFields}
          values={values}
          value={values[field._id]}
          setValues={setValues}
          onOpenSignature={onOpenSignature}
          onExplainField={onExplainField}
          token={token}
          generateUploadUrl={generateUploadUrl}
          submitAttachmentForField={submitAttachmentForField}
        />
      ))}
    </>
  );
}

function SignatureValuePreview({
  value,
  compact = false,
}: {
  value: string | undefined;
  compact?: boolean;
}) {
  if (value?.startsWith("data:image")) {
    return (
      <div className="flex h-full w-full items-center justify-center overflow-hidden px-1 py-1">
        {/* eslint-disable-next-line @next/next/no-img-element -- user-drawn signature preview */}
        <img
          src={value}
          alt=""
          className={`block w-full object-contain ${
            compact ? "max-h-14" : "max-h-full"
          }`}
        />
      </div>
    );
  }

  return (
    <span
      className={`select-none text-center font-semibold text-blue-700 ${
        compact ? "text-[10px] leading-tight" : "text-sm"
      }`}
    >
      Tap to sign
    </span>
  );
}

function SigningFieldBox({
  field,
  documentFields,
  values,
  value,
  setValues,
  onOpenSignature,
  onExplainField,
  token,
  generateUploadUrl,
  submitAttachmentForField,
}: {
  field: FieldDoc;
  documentFields: FieldDoc[];
  values: Record<string, string>;
  value: string | undefined;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onOpenSignature: (id: Id<"signatureFields">) => void;
  onExplainField: (field: FieldDoc) => void;
  token: string;
  generateUploadUrl: () => Promise<string>;
  submitAttachmentForField: AttachmentSubmitFn;
}) {
  const label =
    FIELD_SHORT_LABEL[field.type as keyof typeof FIELD_SHORT_LABEL] ??
    field.type;

  const validationErr = signingValidationMessage(field, value);

  const borderComplete = field.required
    ? isFieldComplete(field, value, values, documentFields)
    : true;

  const borderClass = validationErr
    ? "border-red-500"
    : borderComplete
      ? "border-blue-600"
      : "border-amber-500";

  return (
    <div
      className={`absolute box-border overflow-hidden rounded-md border-2 bg-white/95 shadow-sm backdrop-blur-[1px] ${borderClass}`}
      style={{
        left: `${field.x}%`,
        top: `${field.y}%`,
        width: `${field.width}%`,
        height: `${field.height}%`,
      }}
    >
      <div className="pointer-events-auto absolute left-0 right-0 top-0 z-10 flex items-start justify-between gap-1 px-1 pt-1">
        <span className="pointer-events-none min-w-0 flex-1 text-[8px] font-semibold uppercase tracking-wide text-neutral-500">
          <span className="sr-only">
            {label}, {field.required ? "required" : "optional"}
          </span>
          <span aria-hidden="true">
            {label}
            {field.required ? <span className="text-red-600"> *</span> : null}
          </span>
        </span>
        <FieldHelpPopover
          compact
          field={field}
          onExplainClause={onExplainField}
        />
      </div>

      <div className="flex h-full min-h-0 flex-col pt-5">
        {field.type === "signature" || field.type === "initial" ? (
          <button
            type="button"
            className="relative flex min-h-0 flex-1 cursor-pointer items-center justify-center px-1 pb-1 pt-0 text-left"
            onClick={() => onOpenSignature(field._id)}
          >
            <SignatureValuePreview
              value={value}
              compact={field.type === "initial"}
            />
          </button>
        ) : null}

        {field.type === "date" && field.autoFillToday === true ? (
          <div className="flex min-h-0 flex-1 flex-col justify-center px-1 pb-1 pt-4">
            <div
              className="rounded border border-dashed border-neutral-300 bg-neutral-50 px-1 py-2 text-center text-[10px] font-medium leading-snug text-neutral-800"
              role="status"
            >
              Signing date is filled automatically when you submit (MMM DD,
              YYYY).
            </div>
          </div>
        ) : field.type === "date" ? (
          <div className="flex min-h-0 flex-1 flex-col justify-center gap-1 px-1 pb-1 pt-4">
            <input
              type="date"
              value={value ?? todayLocalYYYYMMDD()}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  [field._id]: e.target.value,
                }))
              }
              aria-label={`${label}, ${field.required ? "required" : "optional"}`}
              aria-invalid={validationErr ? true : undefined}
              className={`box-border w-full min-w-0 rounded border bg-white px-1 py-0.5 text-[11px] leading-tight text-neutral-900 outline-none focus:ring-1 focus:ring-blue-500 ${
                validationErr ? "border-red-500" : "border-neutral-200"
              }`}
            />
            <span className="text-center text-[9px] tabular-nums text-neutral-500">
              {isoDateToMMDDYYYY(value ?? todayLocalYYYYMMDD())}
            </span>
            {validationErr ? (
              <p className="text-[9px] leading-tight text-red-600" role="alert">
                {validationErr}
              </p>
            ) : null}
          </div>
        ) : null}

        {field.type === "text" ? (
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 px-1 pb-1 pt-4">
            <input
              type="text"
              value={value ?? ""}
              readOnly={field.lockedAfterPrefill === true}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, [field._id]: e.target.value }))
              }
              aria-label={`${label}, ${field.required ? "required" : "optional"}`}
              aria-invalid={validationErr ? true : undefined}
              className={`box-border w-full min-w-0 flex-1 rounded border bg-white px-1 py-0.5 text-[11px] leading-tight text-neutral-900 outline-none ring-blue-500 focus:ring-1 ${
                validationErr ? "border-red-500" : "border-neutral-200"
              }`}
              placeholder="Text"
            />
            {validationErr ? (
              <p className="text-[9px] leading-tight text-red-600" role="alert">
                {validationErr}
              </p>
            ) : null}
          </div>
        ) : null}

        {field.type === "checkbox" ? (
          <label className="flex flex-1 cursor-pointer items-center justify-center gap-1 py-0.5">
            <input
              type="checkbox"
              checked={(value ?? "false") === "true"}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  [field._id]: e.target.checked ? "true" : "false",
                }))
              }
              aria-label={`${label}, ${field.required ? "required" : "optional"}`}
              className="h-4 w-4 shrink-0 rounded border-neutral-300 text-blue-600 focus:ring-blue-500"
            />
          </label>
        ) : null}

        {field.type === "radio" ||
        field.type === "dropdown" ||
        field.type === "attachment" ||
        field.type === "formula" ||
        field.type === "payment" ? (
          <SigningExtraControls
            compact
            field={field}
            documentFields={documentFields}
            values={values}
            value={value}
            setValues={setValues}
            token={token}
            generateUploadUrl={generateUploadUrl}
            submitAttachmentForField={submitAttachmentForField}
          />
        ) : null}
      </div>
    </div>
  );
}
