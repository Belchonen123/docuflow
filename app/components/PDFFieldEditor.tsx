"use client";

import { BulkActionsBar } from "@/app/components/BulkActionsBar";
import { FieldInferencePill } from "@/app/components/FieldInferencePill";
import {
  FieldCommandBar,
  useFieldCommandBarExpanded,
} from "@/app/components/FieldCommandBar";
import { FieldOverlay, type FieldInteractionPatch } from "@/app/components/FieldOverlay";
import {
  RedlineOverlay,
  redlinesToOverlayItems,
} from "@/app/components/RedlineOverlay";
import {
  RiskOverlay,
  type RiskOverlayBox,
} from "@/app/components/RiskOverlay";
import { FieldPalette } from "@/app/components/FieldPalette";
import { FieldToolbar } from "@/app/components/FieldToolbar";
import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import { ShortcutCheatsheet } from "@/app/components/ShortcutCheatsheet";
import { useToast } from "@/app/components/ToastProvider";
import { cn } from "@/app/lib/cn";
import {
  computePastePositions,
  fieldDocToTemplate,
  resolveRecipientIdForPaste,
  templateExtrasForAddField,
  useFieldClipboard,
} from "@/app/lib/fieldClipboard";
import { useKeyboardShortcuts } from "@/app/lib/keyboard";
import { useUndoStack } from "@/app/lib/undoStack";
import type { FieldValidation } from "@/app/lib/validation";
import { normalizeValidation } from "@/app/lib/validation";
import {
  loadShowRiskOverlaysDefault,
  mergedRiskItems,
  persistShowRiskOverlays,
} from "@/app/lib/riskAnalysis";
import {
  DEFAULT_FIELD_SIZE_PCT,
  FIELD_SHORT_LABEL,
} from "@/app/lib/fieldSizes";
import { inferencePlacementBucketKey } from "@/app/lib/pdfText";
import { validateFormulaSyntax } from "@/convex/lib/formulaEvaluator";
import type { SignatureFieldType } from "@/app/lib/fieldSizes";
import type { ConditionOperator, FieldCondition } from "@/app/lib/conditions";
import {
  excludedConditionTargets,
  operatorsForControllerType,
} from "@/app/lib/conditions";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

const PALETTE_DRAG_THRESHOLD_PX = 10;

const EMPTY_RISK_REVIEWED: ReadonlySet<string> = new Set();

const EDITOR_GRID_STORAGE_KEY = "editor.gridEnabled";
const SHOW_REDLINE_OVERLAYS_KEY = "editor.showRedlineOverlays";

const RULE_LABELS: Record<FieldValidation["rule"], string> = {
  none: "None",
  email: "Email",
  phone_us: "US phone",
  ssn: "SSN (XXX-XX-XXXX)",
  zip_us: "US ZIP",
  number: "Number",
  date_range: "Date range",
  regex: "Regex",
};

const TEXT_RULE_OPTIONS: FieldValidation["rule"][] = [
  "none",
  "email",
  "phone_us",
  "ssn",
  "zip_us",
  "number",
  "date_range",
  "regex",
];

const DATE_RULE_OPTIONS: FieldValidation["rule"][] = ["none", "date_range"];

function mapInferStringToFieldType(s: string): SignatureFieldType | null {
  const t = s.trim().toLowerCase();
  switch (t) {
    case "signature":
      return "signature";
    case "initial":
      return "initial";
    case "date":
      return "date";
    case "text":
      return "text";
    case "checkbox":
      return "checkbox";
    case "radio":
      return "radio";
    case "dropdown":
      return "dropdown";
    default:
      return null;
  }
}

/** Whether to show upgrade pill (same type + empty validation → hide). */
function shouldShowFieldInferencePill(
  placedType: SignatureFieldType,
  field: Doc<"signatureFields">,
  mapped: SignatureFieldType,
  result: { suggestedValidation?: { rule?: string } },
): boolean {
  if (mapped !== placedType) return true;
  if (placedType !== "text") return false;
  const sr = result.suggestedValidation?.rule ?? "none";
  if (sr === "none") return false;
  const cr = field.validation?.rule ?? "none";
  return sr !== cr;
}

function buildInferenceSuggestionLabel(
  mapped: SignatureFieldType,
  suggestedValidation?: { rule?: string },
): string {
  if (
    mapped === "text" &&
    suggestedValidation?.rule &&
    suggestedValidation.rule !== "none"
  ) {
    const lab =
      RULE_LABELS[suggestedValidation.rule as FieldValidation["rule"]];
    return lab
      ? `${FIELD_SHORT_LABEL.text} (${lab})`
      : `${FIELD_SHORT_LABEL.text} (${suggestedValidation.rule})`;
  }
  return FIELD_SHORT_LABEL[mapped] ?? mapped;
}

const CONDITION_OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: "Equals",
  not_equals: "Does not equal",
  checked: "Is checked",
  unchecked: "Is unchecked",
  filled: "Is filled",
  empty: "Is empty",
};

const DEFAULT_OPTION_ROWS: { label: string; value: string }[] = [
  { label: "Option A", value: "a" },
  { label: "Option B", value: "b" },
];

function newGroupKey(): string {
  return `g_${Math.random().toString(36).slice(2, 10)}`;
}

function reorderOptionRows(
  rows: { label: string; value: string }[],
  idx: number,
  dir: -1 | 1,
): { label: string; value: string }[] {
  const next = [...rows];
  const to = idx + dir;
  if (to < 0 || to >= next.length) return rows;
  const a = next[idx];
  const b = next[to];
  if (!a || !b) return rows;
  next[idx] = b;
  next[to] = a;
  return next;
}

function defaultRequiredForType(
  t: SignatureFieldType,
  requiredToggle: boolean,
): boolean {
  if (t === "radio" || t === "dropdown" || t === "payment") return true;
  if (t === "attachment" || t === "formula") return false;
  return requiredToggle;
}

/** Convex insert args restored from a snapshot (undo / revert delete). */
function optionalFieldColumnsFromSnapshot(snap: FieldDoc): Record<string, unknown> {
  return {
    ...(snap.type === "date" && typeof snap.autoFillToday === "boolean"
      ? { autoFillToday: snap.autoFillToday }
      : {}),
    ...(snap.validation !== undefined ? { validation: snap.validation } : {}),
    ...(snap.condition !== undefined ? { condition: snap.condition } : {}),
    ...(snap.options !== undefined ? { options: snap.options } : {}),
    ...(snap.groupKey !== undefined ? { groupKey: snap.groupKey } : {}),
    ...(snap.formula !== undefined ? { formula: snap.formula } : {}),
    ...(snap.attachmentMaxMb !== undefined
      ? { attachmentMaxMb: snap.attachmentMaxMb }
      : {}),
    ...(snap.attachmentMimeAccept !== undefined
      ? { attachmentMimeAccept: snap.attachmentMimeAccept }
      : {}),
    ...(snap.payment !== undefined ? { payment: snap.payment } : {}),
    ...(snap.helpText !== undefined && snap.helpText !== ""
      ? { helpText: snap.helpText }
      : {}),
  };
}

function validationSnapshot(v: FieldValidation | undefined): FieldValidation {
  return v ? { ...v } : { rule: "none" };
}

function dateIsoToUnixUtc(iso: string): number | undefined {
  const t = iso.trim();
  if (!t) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return undefined;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function unixUtcToDateIso(ms: number | undefined): string {
  if (ms === undefined) return "";
  const d = new Date(ms);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
}

function findEditorPageHitEl(
  clientX: number,
  clientY: number,
): HTMLElement | null {
  const stack = document.elementsFromPoint(clientX, clientY);
  for (const el of stack) {
    const hit = (el as HTMLElement).closest("[data-editor-page-hit]");
    if (hit) return hit as HTMLElement;
  }
  return null;
}

function pageNumberFromHitEl(el: HTMLElement): number {
  return parseInt(el.getAttribute("data-editor-page-hit") ?? "0", 10);
}

function clientToOverlayPct(
  el: HTMLElement,
  clientX: number,
  clientY: number,
): { px: number; py: number } {
  const r = el.getBoundingClientRect();
  const w = Math.max(1, r.width);
  const h = Math.max(1, r.height);
  return {
    px: ((clientX - r.left) / w) * 100,
    py: ((clientY - r.top) / h) * 100,
  };
}

function ghostSizeForType(
  type: SignatureFieldType,
  pageEl: HTMLElement | null,
): { w: number; h: number } {
  const d = DEFAULT_FIELD_SIZE_PCT[type];
  if (!pageEl) {
    return { w: Math.max(56, d.width * 3), h: Math.max(28, d.height * 4) };
  }
  const r = pageEl.getBoundingClientRect();
  return {
    w: (d.width / 100) * r.width,
    h: (d.height / 100) * r.height,
  };
}

type DocumentDoc = Doc<"documents">;
type RecipientDoc = Doc<"recipients">;
type FieldDoc = Doc<"signatureFields">;

type Props = {
  documentId: Id<"documents">;
  doc: DocumentDoc;
  recipients: RecipientDoc[];
  signatureFields: FieldDoc[];
  selectedRecipientId?: Id<"recipients"> | null;
  onSelectedRecipientChange?: (id: Id<"recipients"> | null) => void;
  /** Mobile: opens fullscreen AI rewrite drawer from toolbar */
  onMobileAiRewrite?: () => void;
  /** Clause titles marked reviewed locally (risk overlays hidden). */
  riskReviewedTitles?: ReadonlySet<string> | Set<string>;
  /** Focus scroll + pulse overlay for this clause title */
  riskJumpRequest?: { clauseTitle: string; pdfPage: number } | null;
  onRiskJumpHandled?: () => void;
};

export function PDFFieldEditor({
  documentId,
  doc,
  recipients,
  signatureFields,
  selectedRecipientId: controlledSelectedRecipientId,
  onSelectedRecipientChange,
  onMobileAiRewrite,
  riskReviewedTitles,
  riskJumpRequest,
  onRiskJumpHandled,
}: Props) {
  const toast = useToast();
  const pdfUrl = useQuery(api.documents.getDocumentPdfUrl, { documentId });
  const addFieldMut = useMutation(api.documents.addField);
  const updateFieldMut = useMutation(api.documents.updateField);
  const removeFieldMut = useMutation(api.documents.removeField);
  const bulkUpdateMut = useMutation(api.documents.bulkUpdateFields);
  const inferFieldTypeAction = useAction(api.aiInfer.inferFieldType);
  const logInferenceDismissedMut = useMutation(
    api.documents.logAiInferenceDismissed,
  );

  const { templates: clipboardTemplates, setTemplates: setClipboardTemplates } =
    useFieldClipboard();

  const {
    push: pushUndo,
    undo: undoStackAction,
    redo: redoStackAction,
    canUndo: undoStackCanUndo,
    canRedo: undoStackCanRedo,
    peekUndoLabel,
    peekRedoLabel,
    mutationBusy: undoMutationBusy,
    isApplyingHistoryRef,
  } = useUndoStack();

  const [fieldCmdExpanded, setFieldCmdExpanded] = useFieldCommandBarExpanded();

  const sortedRecipients = useMemo(
    () => [...recipients].sort((a, b) => a.order - b.order),
    [recipients],
  );

  const reviewedForRiskOverlays = riskReviewedTitles ?? EMPTY_RISK_REVIEWED;

  const riskOverlayBoxes = useMemo((): RiskOverlayBox[] => {
    const merged = mergedRiskItems(doc.aiAnalysis);
    const dismissed = new Set(doc.dismissedRiskClauses ?? []);
    const out: RiskOverlayBox[] = [];
    for (const r of merged) {
      if (!r.location) continue;
      const title = r.clauseTitle.trim();
      if (!title || dismissed.has(title)) continue;
      if (reviewedForRiskOverlays.has(title)) continue;
      out.push({
        id: title,
        severity: r.severity,
        description: r.description,
        mitigation: r.mitigation,
        clauseTitle: r.clauseTitle,
        location: r.location,
      });
    }
    return out;
  }, [doc.aiAnalysis, doc.dismissedRiskClauses, reviewedForRiskOverlays]);

  const hasClauseRiskRows = useMemo(
    () => mergedRiskItems(doc.aiAnalysis).length > 0,
    [doc.aiAnalysis],
  );

  const redlineRows = useQuery(api.redlines.listForDocument, {
    documentId,
  });
  const redlineOverlayItems = useMemo(
    () => redlinesToOverlayItems(redlineRows ?? []),
    [redlineRows],
  );
  const hasRedlineOverlayRows = redlineOverlayItems.length > 0;

  const [localSelectedRecipientId, setLocalSelectedRecipientId] =
    useState<Id<"recipients"> | null>(null);
  const selectedRecipientId =
    controlledSelectedRecipientId !== undefined
      ? controlledSelectedRecipientId
      : localSelectedRecipientId;
  const setSelectedRecipientId = useCallback(
    (id: Id<"recipients"> | null) => {
      setLocalSelectedRecipientId(id);
      onSelectedRecipientChange?.(id);
    },
    [onSelectedRecipientChange],
  );
  const [fieldType, setFieldType] =
    useState<SignatureFieldType>("signature");
  const [requiredToggle, setRequiredToggle] = useState(true);
  const [signatureDatePair, setSignatureDatePair] = useState(false);
  const [selectedFieldIds, setSelectedFieldIds] = useState<
    Set<Id<"signatureFields">>
  >(() => new Set());

  /** Which PDF page the palette ghost is hovering (drop-target hint). */
  const [paletteHoverPage, setPaletteHoverPage] = useState<number | null>(null);
  const [ghostBox, setGhostBox] = useState<
    null | { cx: number; cy: number; w: number; h: number; label: string }
  >(null);
  const [suppressBackdropUntil, setSuppressBackdropUntil] = useState<
    number | undefined
  >();

  const [livePreview, setLivePreview] = useState<
    Record<string, FieldInteractionPatch>
  >({});

  useEffect(() => {
    if (!sortedRecipients.length) {
      setSelectedRecipientId(null);
      return;
    }
    if (selectedRecipientId === null) {
      return;
    }
    if (
      selectedRecipientId &&
      sortedRecipients.some((r) => r._id === selectedRecipientId)
    ) {
      return;
    }
    setSelectedRecipientId(sortedRecipients[0]._id);
  }, [selectedRecipientId, setSelectedRecipientId, sortedRecipients]);

  const prevFieldsLenRef = useRef(signatureFields.length);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const placementInferTimesRef = useRef<number[]>([]);
  const inferenceCacheRef = useRef<
    Map<
      string,
      NonNullable<Awaited<ReturnType<typeof inferFieldTypeAction>>>
    >
  >(new Map());

  const [hidePageLabels, setHidePageLabels] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [thumbStripOpen, setThumbStripOpen] = useState(false);
  const [fineZoom, setFineZoom] = useState(1);
  const [visualZoomScale, setVisualZoomScale] = useState(1);

  const [gridEnabled, setGridEnabled] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  const [showRiskOverlays, setShowRiskOverlays] = useState(() =>
    loadShowRiskOverlaysDefault(),
  );
  const [showRedlineOverlays, setShowRedlineOverlays] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      const raw = localStorage.getItem(SHOW_REDLINE_OVERLAYS_KEY);
      if (raw === null) return true;
      return raw === "1" || raw === "true";
    } catch {
      return true;
    }
  });
  const [pulseRiskClauseTitle, setPulseRiskClauseTitle] = useState<
    string | null
  >(null);

  const [fieldInference, setFieldInference] = useState<null | {
    fieldId: Id<"signatureFields">;
    placedType: SignatureFieldType;
    mappedType: SignatureFieldType;
    hint: string;
    raw: {
      suggestedType: string;
      suggestedValidation?: { rule: string };
      confidence: number;
      reasoning: string;
    };
  }>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(EDITOR_GRID_STORAGE_KEY);
      if (raw === "true") setGridEnabled(true);
    } catch {
      /* noop */
    }
  }, []);

  const toggleGrid = useCallback(() => {
    setGridEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(EDITOR_GRID_STORAGE_KEY, String(next));
      } catch {
        /* noop */
      }
      return next;
    });
  }, []);

  const toggleShowRiskOverlays = useCallback(() => {
    setShowRiskOverlays((prev) => {
      const next = !prev;
      persistShowRiskOverlays(next);
      return next;
    });
  }, []);

  const toggleShowRedlineOverlays = useCallback(() => {
    setShowRedlineOverlays((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_REDLINE_OVERLAYS_KEY, next ? "1" : "0");
      } catch {
        /* noop */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setHidePageLabels(!mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const sync = () => setVisualZoomScale(vv.scale);
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    sync();
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);

  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root) return;
    const onScroll = () => {
      const pages = root.querySelectorAll('[id^="pdf-page-"]');
      if (pages.length === 0) return;
      const r = root.getBoundingClientRect();
      const mid = r.top + r.height * 0.35;
      let best = 1;
      let bestDist = Infinity;
      pages.forEach((el) => {
        const b = el.getBoundingClientRect();
        const id = el.id.replace(/^pdf-page-/, "");
        const n = parseInt(id, 10);
        if (!Number.isFinite(n)) return;
        const center = (b.top + b.bottom) / 2;
        const dist = Math.abs(center - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = n;
        }
      });
      setCurrentPage((p) => (p !== best ? best : p));
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const mo = new MutationObserver(() => onScroll());
    mo.observe(root, { childList: true, subtree: true });
    onScroll();
    return () => {
      mo.disconnect();
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pdfUrl]);

  useEffect(() => {
    const n = signatureFields.length;
    if (n !== prevFieldsLenRef.current) {
      console.debug(
        "[PDFFieldEditor] signatureFields count:",
        n,
        "(previous:",
        prevFieldsLenRef.current,
        ")",
      );
      prevFieldsLenRef.current = n;
    }
  }, [signatureFields.length]);

  const pendingRef = useRef<
    Map<string, FieldInteractionPatch & { required?: boolean }>
  >(new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPendingPatches = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const entries = [...pendingRef.current.entries()];
    pendingRef.current.clear();
    if (entries.length === 0) return;

    type Patch = FieldInteractionPatch & { required?: boolean };

    const forward = entries.map(([fid, patch]) => ({
      fieldId: fid as Id<"signatureFields">,
      ...(patch as Patch),
    }));

    const backward = entries.map(([fid, patch]) => {
      const base = signatureFields.find((f) => (f._id as string) === fid);
      const inv: {
        fieldId: Id<"signatureFields">;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        required?: boolean;
      } = { fieldId: fid as Id<"signatureFields"> };
      if (!base) return inv;
      const p = patch as Patch;
      if (p.x !== undefined) inv.x = base.x;
      if (p.y !== undefined) inv.y = base.y;
      if (p.width !== undefined) inv.width = base.width;
      if (p.height !== undefined) inv.height = base.height;
      if (p.required !== undefined) inv.required = base.required;
      return inv;
    });

    const applyForward = async () => {
      for (const u of forward) {
        const { fieldId, ...rest } = u;
        await updateFieldMut({
          fieldId,
          ...rest,
        });
      }
    };

    const applyBackward = async () => {
      for (const u of backward) {
        await updateFieldMut(u);
      }
    };

    const label =
      entries.length === 1 ? "Edit field" : `Edit ${entries.length} fields`;

    try {
      if (!isApplyingHistoryRef.current) {
        await pushUndo({
          label,
          do: applyForward,
          undo: applyBackward,
        });
      } else {
        await applyForward();
      }
    } catch (e) {
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Something went wrong",
      );
    }
  }, [
    signatureFields,
    updateFieldMut,
    toast,
    pushUndo,
    isApplyingHistoryRef,
  ]);

  const schedulePatch = useCallback(
    (fieldId: Id<"signatureFields">, patch: FieldInteractionPatch) => {
      const key = fieldId as string;
      const merged = { ...pendingRef.current.get(key), ...patch };
      pendingRef.current.set(key, merged);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void flushPendingPatches();
      }, 200);
    },
    [flushPendingPatches],
  );

  const handleInteractionPatch = useCallback(
    (fieldId: Id<"signatureFields">, patch: FieldInteractionPatch) => {
      const key = fieldId as string;
      setLivePreview((prev) => ({
        ...prev,
        [key]: { ...prev[key], ...patch },
      }));
      schedulePatch(fieldId, patch);
    },
    [schedulePatch],
  );

  const handleInteractionEnd = useCallback(async () => {
    await flushPendingPatches();
    setLivePreview({});
  }, [flushPendingPatches]);

  const mergedFields = useMemo(() => {
    return signatureFields.map((f) => ({
      ...f,
      ...(livePreview[f._id as string] ?? {}),
    }));
  }, [signatureFields, livePreview]);

  const recipientFieldCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of mergedFields) {
      if (!f.recipientId) continue;
      const key = f.recipientId as string;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [mergedFields]);

  const unassignedFieldCount = useMemo(
    () => mergedFields.filter((f) => f.recipientId === undefined).length,
    [mergedFields],
  );

  const scheduleFieldInference = useCallback(
    (
      fieldId: Id<"signatureFields">,
      pageNumber: number,
      rect: { x: number; y: number; width: number; height: number },
      placedType: SignatureFieldType,
    ) => {
      void (async () => {
        const now = Date.now();
        const recent = placementInferTimesRef.current.filter(
          (t) => now - t <= 5000,
        );
        if (recent.length >= 3) {
          placementInferTimesRef.current = [...recent, now];
          return;
        }
        placementInferTimesRef.current = [...recent, now];

        const bucket = inferencePlacementBucketKey(
          pageNumber,
          rect.x,
          rect.y,
        );
        const cached = inferenceCacheRef.current.get(bucket);

        const finalize = async (
          result: NonNullable<
            Awaited<ReturnType<typeof inferFieldTypeAction>>
          >,
        ) => {
          const mapped = mapInferStringToFieldType(result.suggestedType);
          if (!mapped) return;

          const resolveField = () =>
            mergedFields.find((f) => f._id === fieldId) ??
            signatureFields.find((f) => f._id === fieldId);

          let currentField = resolveField();
          if (!currentField) {
            await new Promise((r) => setTimeout(r, 60));
            currentField = resolveField();
          }
          if (!currentField) return;

          if (
            !shouldShowFieldInferencePill(
              placedType,
              currentField,
              mapped,
              result,
            )
          ) {
            return;
          }

          const hint = buildInferenceSuggestionLabel(
            mapped,
            result.suggestedValidation,
          );
          setFieldInference({
            fieldId,
            placedType,
            mappedType: mapped,
            hint,
            raw: result,
          });
        };

        if (cached) {
          await finalize(cached);
          return;
        }

        const result = await inferFieldTypeAction({
          documentId,
          page: pageNumber,
          ...rect,
        });
        if (!result) return;
        inferenceCacheRef.current.set(bucket, result);
        await finalize(result);
      })();
    },
    [documentId, inferFieldTypeAction, mergedFields, signatureFields],
  );

  const dismissFieldInference = useCallback(() => {
    setFieldInference((prev) => {
      if (prev) {
        void logInferenceDismissedMut({
          documentId,
          fieldId: prev.fieldId,
        }).catch(() => {});
      }
      return null;
    });
  }, [documentId, logInferenceDismissedMut]);

  const applyFieldInference = useCallback(async () => {
    const fi = fieldInference;
    if (!fi) return;
    try {
      await flushPendingPatches();
      await updateFieldMut({
        fieldId: fi.fieldId,
        type: fi.mappedType,
        ...(fi.mappedType === "text" && fi.raw.suggestedValidation
          ? {
              validation: normalizeValidation({
                rule: fi.raw.suggestedValidation.rule as FieldValidation["rule"],
              }),
            }
          : {}),
      });
      setFieldInference(null);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not apply suggestion",
      );
    }
  }, [fieldInference, flushPendingPatches, toast, updateFieldMut]);

  const soleSelectedField = useMemo(() => {
    if (selectedFieldIds.size !== 1) return undefined;
    const id = [...selectedFieldIds][0];
    return mergedFields.find((f) => f._id === id);
  }, [mergedFields, selectedFieldIds]);

  const handleFieldOverlayClick = useCallback(
    (
      fieldId: Id<"signatureFields">,
      e: MouseEvent,
    ) => {
      const additive =
        e.shiftKey || e.metaKey || ("ctrlKey" in e && e.ctrlKey);
      setSelectedFieldIds((prev) => {
        const next = new Set(prev);
        if (!additive) {
          next.clear();
          next.add(fieldId);
          return next;
        }
        if (next.has(fieldId)) next.delete(fieldId);
        else next.add(fieldId);
        return next;
      });
    },
    [],
  );

  const replaceSelection = useCallback((ids: Id<"signatureFields">[]) => {
    setSelectedFieldIds(new Set(ids));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedFieldIds(new Set());
  }, []);

  const handleBulkMutationDone = useCallback(() => {
    setLivePreview({});
  }, []);

  const canEdit = doc.status === "draft";
  const canPlace = canEdit;
  const placementMode = canPlace;
  const totalPages = Math.max(1, doc.pageCount ?? 1);
  const zoomPercent = Math.min(
    999,
    Math.max(25, Math.round(visualZoomScale * fineZoom * 100)),
  );

  const bumpFineZoom = useCallback((delta: number) => {
    setFineZoom((z) => {
      const next = Math.round((z + delta) * 100) / 100;
      return Math.min(3, Math.max(0.5, next));
    });
  }, []);

  const scrollToPdfPage = useCallback((page: number) => {
    const el = document.getElementById(`pdf-page-${page}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    setThumbStripOpen(false);
  }, []);

  useEffect(() => {
    if (!riskJumpRequest) return;
    const title = riskJumpRequest.clauseTitle.trim();
    if (!title) return;
    const pc = Math.max(1, doc.pageCount ?? 1);
    const page = Math.min(Math.max(1, Math.floor(riskJumpRequest.pdfPage)), pc);
    scrollToPdfPage(page);
    setPulseRiskClauseTitle(title);
    const t = window.setTimeout(() => {
      setPulseRiskClauseTitle(null);
      onRiskJumpHandled?.();
    }, 2200);
    return () => window.clearTimeout(t);
  }, [riskJumpRequest, scrollToPdfPage, onRiskJumpHandled, doc.pageCount]);

  const placeFieldAt = useCallback(
    async (
      pageNumber: number,
      cx: number,
      cy: number,
      type: SignatureFieldType,
      opts?: { skipFieldInference?: boolean },
    ): Promise<boolean> => {
      if (!canEdit) return false;
      const { width, height } = DEFAULT_FIELD_SIZE_PCT[type];
      let x = cx - width / 2;
      let y = cy - height / 2;
      x = Math.max(0, Math.min(100 - width, x));
      y = Math.max(0, Math.min(100 - height, y));
      console.debug("[PDFFieldEditor] addField", {
        pageNumber,
        fieldType: type,
        fieldsCountBefore: signatureFields.length,
      });
      try {
        let newFieldId: Id<"signatureFields"> | null = null;
        const newFieldIds: Id<"signatureFields">[] = [];
        const applyAdd = async () => {
          newFieldIds.length = 0;
          const required = defaultRequiredForType(type, requiredToggle);
          const fieldId = await addFieldMut({
            documentId,
            ...(selectedRecipientId ? { recipientId: selectedRecipientId } : {}),
            type,
            page: pageNumber,
            x,
            y,
            width,
            height,
            required,
            ...(type === "date" ? { autoFillToday: true } : {}),
            ...(type === "radio"
              ? {
                  options: DEFAULT_OPTION_ROWS,
                  groupKey: newGroupKey(),
                }
              : {}),
            ...(type === "dropdown" ? { options: DEFAULT_OPTION_ROWS } : {}),
            ...(type === "attachment" ? { attachmentMaxMb: 10 } : {}),
            ...(type === "formula" ? { formula: "0" } : {}),
            ...(type === "payment"
              ? {
                  payment: {
                    amountCents: 100,
                    currency: "USD",
                  },
                }
              : {}),
          });
          newFieldId = fieldId;
          newFieldIds.push(fieldId);

          if (type === "signature" && signatureDatePair) {
            const dateSize = DEFAULT_FIELD_SIZE_PCT.date;
            const gap = 1;
            const placeRight = x + width + gap + dateSize.width <= 100;
            const dateX = placeRight
              ? x + width + gap
              : Math.max(0, Math.min(100 - dateSize.width, x));
            const dateY = placeRight
              ? y
              : Math.max(
                  0,
                  Math.min(100 - dateSize.height, y + height + gap),
                );
            const dateFieldId = await addFieldMut({
              documentId,
              ...(selectedRecipientId ? { recipientId: selectedRecipientId } : {}),
              type: "date",
              page: pageNumber,
              x: dateX,
              y: dateY,
              width: dateSize.width,
              height: dateSize.height,
              required,
              autoFillToday: true,
            });
            newFieldIds.push(dateFieldId);
          }

          setSelectedFieldIds(new Set(newFieldIds));
        };
        const revertAdd = async () => {
          for (const fieldId of [...newFieldIds].reverse()) {
            await removeFieldMut({ fieldId });
          }
          setSelectedFieldIds(new Set());
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label:
              type === "signature" && signatureDatePair
                ? "Add signature and date fields"
                : `Add ${FIELD_SHORT_LABEL[type]} field`,
            do: applyAdd,
            undo: revertAdd,
          });
        } else {
          await applyAdd();
        }
        const rect = { x, y, width, height };
        if (newFieldId && !opts?.skipFieldInference) {
          scheduleFieldInference(newFieldId, pageNumber, rect, type);
        }
        return true;
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
        return false;
      }
    },
    [
      addFieldMut,
      canEdit,
      documentId,
      isApplyingHistoryRef,
      pushUndo,
      removeFieldMut,
      requiredToggle,
      scheduleFieldInference,
      selectedRecipientId,
      signatureDatePair,
      signatureFields.length,
      toast,
    ],
  );

  const handleOverlayPlace = useCallback(
    (pageNumber: number, cx: number, cy: number) => {
      void placeFieldAt(pageNumber, cx, cy, fieldType);
    },
    [fieldType, placeFieldAt],
  );

  const onChipPointerDown = useCallback(
    (type: SignatureFieldType, e: ReactPointerEvent) => {
      if (!canPlace) return;
      setFieldType(type);

      const startX = e.clientX;
      const startY = e.clientY;
      let thresholdPassed = false;
      const pid = e.pointerId;
      const target = e.currentTarget as HTMLElement;

      try {
        target.setPointerCapture(pid);
      } catch {
        /* noop */
      }

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!thresholdPassed) {
          if (
            dx * dx + dy * dy <
            PALETTE_DRAG_THRESHOLD_PX * PALETTE_DRAG_THRESHOLD_PX
          ) {
            return;
          }
          thresholdPassed = true;
        }

        const hit = findEditorPageHitEl(ev.clientX, ev.clientY);
        const pnHover = hit ? pageNumberFromHitEl(hit) : NaN;
        setPaletteHoverPage(Number.isFinite(pnHover) ? pnHover : null);

        const gs = ghostSizeForType(type, hit);
        setGhostBox({
          cx: ev.clientX,
          cy: ev.clientY,
          w: gs.w,
          h: gs.h,
          label: FIELD_SHORT_LABEL[type],
        });
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        try {
          target.releasePointerCapture(pid);
        } catch {
          /* noop */
        }
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        cleanup();

        setGhostBox(null);
        setPaletteHoverPage(null);

        if (thresholdPassed) {
          const hit = findEditorPageHitEl(ev.clientX, ev.clientY);
          if (hit) {
            const pn = pageNumberFromHitEl(hit);
            const { px, py } = clientToOverlayPct(hit, ev.clientX, ev.clientY);
            void (async () => {
              const ok = await placeFieldAt(pn, px, py, type);
              if (ok) setSuppressBackdropUntil(Date.now() + 450);
            })();
          }
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [canPlace, placeFieldAt],
  );

  const handleRemoveField = useCallback(
    async (fieldId: Id<"signatureFields">) => {
      const snap =
        mergedFields.find((f) => f._id === fieldId) ??
        signatureFields.find((f) => f._id === fieldId);
      if (!snap) return;
      try {
        await flushPendingPatches();
        const applyRm = async () => {
          const { clearedConditionalReferences } = await removeFieldMut({
            fieldId,
          });
          if (clearedConditionalReferences > 0) {
            toast.success(
              `Cleared conditional logic on ${clearedConditionalReferences} field(s) referencing the deleted field`,
            );
          }
          setSelectedFieldIds((prev) => {
            const n = new Set(prev);
            n.delete(fieldId);
            return n;
          });
        };
        const revertRm = async () => {
          await addFieldMut({
            documentId,
            ...(snap.recipientId ? { recipientId: snap.recipientId } : {}),
            type: snap.type,
            page: snap.page,
            x: snap.x,
            y: snap.y,
            width: snap.width,
            height: snap.height,
            required: snap.required,
            ...(optionalFieldColumnsFromSnapshot(snap)),
          });
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Remove field",
            do: applyRm,
            undo: revertRm,
          });
        } else {
          await applyRm();
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      addFieldMut,
      flushPendingPatches,
      isApplyingHistoryRef,
      mergedFields,
      pushUndo,
      removeFieldMut,
      documentId,
      signatureFields,
      toast,
    ],
  );

  const handleAssignFieldRecipient = useCallback(
    async (fieldId: Id<"signatureFields">, recipientId: Id<"recipients">) => {
      try {
        await flushPendingPatches();
        await updateFieldMut({ fieldId, recipientId });
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "Could not assign recipient",
        );
      }
    },
    [flushPendingPatches, toast, updateFieldMut],
  );

  const handleBulkDeleteConfirmed = useCallback(async () => {
    await flushPendingPatches();
    const ids = [...selectedFieldIds];
    const snaps = ids
      .map(
        (id) =>
          mergedFields.find((f) => f._id === id) ??
          signatureFields.find((f) => f._id === id),
      )
      .filter((f): f is FieldDoc => f !== undefined);
    try {
      const applyBulkRm = async () => {
        let clearedConditionalReferences = 0;
        for (const id of ids) {
          const r = await removeFieldMut({ fieldId: id });
          clearedConditionalReferences += r.clearedConditionalReferences;
        }
        if (clearedConditionalReferences > 0) {
          toast.success(
            `Cleared conditional logic on ${clearedConditionalReferences} field(s) referencing the deleted field`,
          );
        }
        setSelectedFieldIds(new Set());
      };
      const revertBulkRm = async () => {
        for (const snap of snaps) {
          await addFieldMut({
            documentId,
            ...(snap.recipientId ? { recipientId: snap.recipientId } : {}),
            type: snap.type,
            page: snap.page,
            x: snap.x,
            y: snap.y,
            width: snap.width,
            height: snap.height,
            required: snap.required,
            ...optionalFieldColumnsFromSnapshot(snap),
          });
        }
      };
      if (!isApplyingHistoryRef.current) {
        await pushUndo({
          label:
            ids.length === 1 ? "Remove field" : `Remove ${ids.length} fields`,
          do: applyBulkRm,
          undo: revertBulkRm,
        });
      } else {
        await applyBulkRm();
      }
    } catch (e) {
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Something went wrong",
      );
      throw e;
    }
  }, [
    addFieldMut,
    documentId,
    flushPendingPatches,
    isApplyingHistoryRef,
    mergedFields,
    pushUndo,
    removeFieldMut,
    selectedFieldIds,
    signatureFields,
    toast,
  ]);

  const nudgeSelectionByPct = useCallback(
    (dx: number, dy: number) => {
      if (!canEdit || selectedFieldIds.size === 0) return;
      if (dx === 0 && dy === 0) return;

      const byPage = new Map<number, FieldDoc[]>();
      for (const f of mergedFields) {
        if (!selectedFieldIds.has(f._id)) continue;
        const arr = byPage.get(f.page) ?? [];
        arr.push(f);
        byPage.set(f.page, arr);
      }

      for (const group of byPage.values()) {
        let dxLo = -Infinity;
        let dxHi = Infinity;
        let dyLo = -Infinity;
        let dyHi = Infinity;
        for (const f of group) {
          dxLo = Math.max(dxLo, -f.x);
          dxHi = Math.min(dxHi, 100 - f.width - f.x);
          dyLo = Math.max(dyLo, -f.y);
          dyHi = Math.min(dyHi, 100 - f.height - f.y);
        }
        const adx = Math.min(dxHi, Math.max(dxLo, dx));
        const ady = Math.min(dyHi, Math.max(dyLo, dy));
        if (adx === 0 && ady === 0) continue;
        for (const f of group) {
          handleInteractionPatch(f._id, {
            x: f.x + adx,
            y: f.y + ady,
          });
        }
      }
    },
    [canEdit, mergedFields, selectedFieldIds, handleInteractionPatch],
  );

  const duplicateFieldsByIds = useCallback(
    async (ids: Id<"signatureFields">[]) => {
      if (!canEdit || ids.length === 0) return;
      await flushPendingPatches();
      const createdIds: Id<"signatureFields">[] = [];
      try {
        const applyDup = async () => {
          createdIds.length = 0;
          for (const id of ids) {
            const f = mergedFields.find((x) => x._id === id);
            if (!f) continue;
            const nid = await addFieldMut({
              documentId,
              recipientId: f.recipientId,
              type: f.type,
              page: f.page,
              x: Math.min(100 - f.width, f.x + 2),
              y: Math.min(100 - f.height, f.y + 2),
              width: f.width,
              height: f.height,
              required: f.required,
              ...optionalFieldColumnsFromSnapshot(f),
            });
            createdIds.push(nid);
          }
          setSelectedFieldIds(new Set(createdIds));
        };
        const revertDup = async () => {
          for (const nid of createdIds) {
            await removeFieldMut({ fieldId: nid });
          }
          setSelectedFieldIds(new Set(ids));
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label:
              ids.length === 1
                ? "Duplicate field"
                : `Duplicate ${ids.length} fields`,
            do: applyDup,
            undo: revertDup,
          });
        } else {
          await applyDup();
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      addFieldMut,
      canEdit,
      documentId,
      flushPendingPatches,
      isApplyingHistoryRef,
      mergedFields,
      pushUndo,
      removeFieldMut,
      toast,
    ],
  );

  const duplicateSelectionKb = useCallback(() => {
    void duplicateFieldsByIds([...selectedFieldIds]);
  }, [duplicateFieldsByIds, selectedFieldIds]);

  const copyFieldsByIds = useCallback(
    (ids: Id<"signatureFields">[]) => {
      if (!canEdit || ids.length === 0) return;
      const picked = mergedFields.filter((f) => ids.includes(f._id));
      if (picked.length === 0) return;
      setClipboardTemplates(picked.map(fieldDocToTemplate));
      toast.success(`Copied ${picked.length} field(s)`);
    },
    [canEdit, mergedFields, setClipboardTemplates, toast],
  );

  const pasteFromClipboard = useCallback(
    async (
      mode: "keyboard" | "cursor",
      cursorPct?: { x: number; y: number },
      targetPage?: number,
    ) => {
      if (!canEdit || clipboardTemplates.length === 0) return;
      if (sortedRecipients.length === 0) {
        toast.error("Add a recipient before pasting fields.");
        return;
      }
      await flushPendingPatches();
      const pageNum = targetPage ?? currentPage;
      const createdIds: Id<"signatureFields">[] = [];
      try {
        const positions = computePastePositions(
          clipboardTemplates,
          mode,
          cursorPct,
        );
        let warnedRecipient = false;
        const applyPaste = async () => {
          createdIds.length = 0;
          for (let i = 0; i < clipboardTemplates.length; i++) {
            const t = clipboardTemplates[i];
            const pos = positions[i];
            let resolved: ReturnType<typeof resolveRecipientIdForPaste>;
            try {
              resolved = resolveRecipientIdForPaste(
                t.recipientId,
                sortedRecipients,
              );
            } catch {
              toast.error("Add a recipient before pasting fields.");
              return;
            }
            if (resolved.fallback && !warnedRecipient) {
              toast.warning(
                `Recipient no longer exists; assigned to ${resolved.fallbackName ?? "first recipient"}`,
              );
              warnedRecipient = true;
            }
            const nid = await addFieldMut({
              documentId,
              recipientId: resolved.id,
              type: t.type,
              page: pageNum,
              x: pos.x,
              y: pos.y,
              width: t.width,
              height: t.height,
              required: t.required,
              ...templateExtrasForAddField(t),
            });
            createdIds.push(nid);
          }
          setSelectedFieldIds(new Set(createdIds));
        };
        const revertPaste = async () => {
          for (const nid of createdIds) {
            await removeFieldMut({ fieldId: nid });
          }
          setSelectedFieldIds(new Set());
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label:
              clipboardTemplates.length === 1
                ? "Paste field"
                : `Paste ${clipboardTemplates.length} fields`,
            do: applyPaste,
            undo: revertPaste,
          });
        } else {
          await applyPaste();
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      addFieldMut,
      canEdit,
      clipboardTemplates,
      currentPage,
      documentId,
      flushPendingPatches,
      isApplyingHistoryRef,
      pushUndo,
      removeFieldMut,
      sortedRecipients,
      toast,
    ],
  );

  const deleteFieldsByIds = useCallback(
    async (ids: Id<"signatureFields">[]) => {
      if (!canEdit || ids.length === 0) return;
      try {
        await flushPendingPatches();
        const snaps = ids
          .map(
            (id) =>
              mergedFields.find((f) => f._id === id) ??
              signatureFields.find((f) => f._id === id),
          )
          .filter((f): f is FieldDoc => f !== undefined);
        const applyDel = async () => {
          let clearedConditionalReferences = 0;
          for (const id of ids) {
            const r = await removeFieldMut({ fieldId: id });
            clearedConditionalReferences += r.clearedConditionalReferences;
          }
          if (clearedConditionalReferences > 0) {
            toast.success(
              `Cleared conditional logic on ${clearedConditionalReferences} field(s) referencing the deleted field`,
            );
          }
          setSelectedFieldIds((prev) => {
            const n = new Set(prev);
            for (const id of ids) n.delete(id);
            return n;
          });
        };
        const revertDel = async () => {
          for (const snap of snaps) {
            await addFieldMut({
              documentId,
              ...(snap.recipientId ? { recipientId: snap.recipientId } : {}),
              type: snap.type,
              page: snap.page,
              x: snap.x,
              y: snap.y,
              width: snap.width,
              height: snap.height,
              required: snap.required,
              ...optionalFieldColumnsFromSnapshot(snap),
            });
          }
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label:
              ids.length === 1 ? "Remove field" : `Remove ${ids.length} fields`,
            do: applyDel,
            undo: revertDel,
          });
        } else {
          await applyDel();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      addFieldMut,
      canEdit,
      documentId,
      flushPendingPatches,
      isApplyingHistoryRef,
      mergedFields,
      pushUndo,
      removeFieldMut,
      signatureFields,
      toast,
    ],
  );

  const reassignFieldsByIds = useCallback(
    async (
      ids: Id<"signatureFields">[],
      recipientId: Id<"recipients">,
    ) => {
      if (!canEdit || ids.length === 0) return;
      try {
        await flushPendingPatches();
        const prev = ids.map((id) => {
          const f = mergedFields.find((ff) => ff._id === id);
          return { id, recipientId: f!.recipientId };
        });
        const applyRe = async () => {
          for (const id of ids) {
            await updateFieldMut({ fieldId: id, recipientId });
          }
        };
        const revertRe = async () => {
          for (const p of prev) {
            await updateFieldMut({
              fieldId: p.id,
              recipientId: p.recipientId,
            });
          }
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label:
              ids.length === 1
                ? "Reassign field"
                : `Reassign ${ids.length} fields`,
            do: applyRe,
            undo: revertRe,
          });
        } else {
          await applyRe();
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      canEdit,
      flushPendingPatches,
      isApplyingHistoryRef,
      mergedFields,
      pushUndo,
      toast,
      updateFieldMut,
    ],
  );

  const runBulkFieldUpdate = useCallback(
    async (
      label: string,
      forward: Array<{
        fieldId: Id<"signatureFields">;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        recipientId?: Id<"recipients">;
        required?: boolean;
        autoFillToday?: boolean;
      }>,
      backward: typeof forward,
    ) => {
      const doFn = async () => {
        await bulkUpdateMut({ documentId, updates: forward });
        handleBulkMutationDone();
      };
      const undoFn = async () => {
        await bulkUpdateMut({ documentId, updates: backward });
        handleBulkMutationDone();
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({ label, do: doFn, undo: undoFn });
        } else {
          await doFn();
        }
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      bulkUpdateMut,
      documentId,
      handleBulkMutationDone,
      isApplyingHistoryRef,
      pushUndo,
      toast,
    ],
  );

  const selectAllOnVisiblePage = useCallback(() => {
    if (!canEdit) return;
    const ids = mergedFields
      .filter((f) => f.page === currentPage)
      .map((f) => f._id);
    replaceSelection(ids);
  }, [canEdit, currentPage, mergedFields, replaceSelection]);

  const deleteSelectionKb = useCallback(async () => {
    await deleteFieldsByIds([...selectedFieldIds]);
  }, [deleteFieldsByIds, selectedFieldIds]);

  const handleDateAutoFillToggle = useCallback(
    async (checked: boolean) => {
      if (!soleSelectedField || soleSelectedField.type !== "date") return;
      const prev = soleSelectedField.autoFillToday === true;
      try {
        const apply = async () => {
          await updateFieldMut({
            fieldId: soleSelectedField._id,
            autoFillToday: checked,
          });
        };
        const revert = async () => {
          await updateFieldMut({
            fieldId: soleSelectedField._id,
            autoFillToday: prev,
          });
        };
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Edit date field",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyValidation = useCallback(
    async (next: FieldValidation) => {
      if (!soleSelectedField) return;
      if (soleSelectedField.type !== "text" && soleSelectedField.type !== "date") {
        return;
      }
      const prev = validationSnapshot(soleSelectedField.validation);
      const normalizedNext: FieldValidation =
        next.rule === "none" ? { rule: "none" } : { ...next };
      if (JSON.stringify(prev) === JSON.stringify(normalizedNext)) return;

      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          validation: normalizedNext,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          validation: prev.rule === "none" ? { rule: "none" } : prev,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Edit validation",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const conditionEligibleFields = useMemo(() => {
    if (!soleSelectedField) return [];
    const ex = excludedConditionTargets(soleSelectedField._id, mergedFields);
    return [...mergedFields]
      .filter((f) => !ex.has(f._id as string))
      .sort((a, b) => a.page - b.page || a.y - b.y);
  }, [soleSelectedField, mergedFields]);

  const applyCondition = useCallback(
    async (next: FieldCondition | null) => {
      if (!soleSelectedField) return;
      const prev = soleSelectedField.condition ?? null;
      const comparableNext = next ?? null;
      if (JSON.stringify(prev) === JSON.stringify(comparableNext)) return;

      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          condition: comparableNext === null ? null : comparableNext,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          condition: prev === null ? null : prev,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Edit conditional logic",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyRadioGroupKey = useCallback(
    async (nextKey: string) => {
      if (!soleSelectedField || soleSelectedField.type !== "radio") return;
      const prev = soleSelectedField.groupKey ?? "";
      if (prev === nextKey.trim()) return;
      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          groupKey: nextKey.trim() || undefined,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          groupKey: prev || undefined,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Radio group",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyOptionRows = useCallback(
    async (nextRows: { label: string; value: string }[]) => {
      if (!soleSelectedField) return;
      const prevRows = soleSelectedField.options ?? [];
      if (JSON.stringify(prevRows) === JSON.stringify(nextRows)) return;
      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          options: nextRows,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          options: prevRows.length ? prevRows : DEFAULT_OPTION_ROWS,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Edit options",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyFormulaStr = useCallback(
    async (next: string) => {
      if (!soleSelectedField || soleSelectedField.type !== "formula") return;
      const prev = soleSelectedField.formula ?? "";
      if (prev === next) return;
      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          formula: next,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          formula: prev || undefined,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Edit formula",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyHelpText = useCallback(
    async (next: string) => {
      if (!soleSelectedField) return;
      const trimmed = next.trim();
      const normalized = trimmed.length > 0 ? trimmed : undefined;
      const prev =
        soleSelectedField.helpText && soleSelectedField.helpText.trim().length > 0
          ? soleSelectedField.helpText.trim()
          : undefined;
      if (prev === normalized) return;

      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          helpText: normalized ?? null,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          helpText: prev ?? null,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Signer help text",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyAttachmentSettings = useCallback(
    async (patch: {
      attachmentMaxMb?: number;
      attachmentMimeAccept?: string;
      required?: boolean;
    }) => {
      if (!soleSelectedField || soleSelectedField.type !== "attachment") return;
      const prev = {
        attachmentMaxMb: soleSelectedField.attachmentMaxMb ?? 10,
        attachmentMimeAccept: soleSelectedField.attachmentMimeAccept ?? "",
        required: soleSelectedField.required,
      };
      const next = {
        attachmentMaxMb:
          patch.attachmentMaxMb !== undefined
            ? patch.attachmentMaxMb
            : prev.attachmentMaxMb,
        attachmentMimeAccept:
          patch.attachmentMimeAccept !== undefined
            ? patch.attachmentMimeAccept
            : prev.attachmentMimeAccept,
        required:
          patch.required !== undefined ? patch.required : prev.required,
      };
      if (JSON.stringify(prev) === JSON.stringify(next)) return;

      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          attachmentMaxMb: next.attachmentMaxMb,
          attachmentMimeAccept: next.attachmentMimeAccept.trim() || undefined,
          required: next.required,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          attachmentMaxMb: prev.attachmentMaxMb,
          attachmentMimeAccept: prev.attachmentMimeAccept || undefined,
          required: prev.required,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Attachment settings",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const applyPaymentSettings = useCallback(
    async (nextPay: {
      amountCents: number;
      currency: string;
      description?: string;
    }) => {
      if (!soleSelectedField || soleSelectedField.type !== "payment") return;
      const prevSnap = soleSelectedField.payment;
      const prev = soleSelectedField.payment ?? {
        amountCents: 0,
        currency: "USD",
        description: undefined as string | undefined,
      };
      if (
        prev.amountCents === nextPay.amountCents &&
        prev.currency === nextPay.currency &&
        (prev.description ?? "") === (nextPay.description ?? "")
      ) {
        return;
      }
      const apply = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          payment: nextPay,
        });
      };
      const revert = async () => {
        await updateFieldMut({
          fieldId: soleSelectedField._id,
          payment: prevSnap,
        });
      };
      try {
        if (!isApplyingHistoryRef.current) {
          await pushUndo({
            label: "Payment amount",
            do: apply,
            undo: revert,
          });
        } else {
          await apply();
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? (err.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [
      isApplyingHistoryRef,
      pushUndo,
      soleSelectedField,
      toast,
      updateFieldMut,
    ],
  );

  const formulaReferenceFields = useMemo(() => {
    if (!soleSelectedField || soleSelectedField.type !== "formula") return [];
    return mergedFields.filter(
      (f) =>
        f._id !== soleSelectedField._id &&
        (f.type === "text" ||
          f.type === "date" ||
          f.type === "dropdown" ||
          f.type === "radio"),
    );
  }, [mergedFields, soleSelectedField]);

  const formulaTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const keyboardShortcutsMap = useMemo(() => {
    const small = 0.5;
    const large = 5;
    return {
      "ArrowUp": () => nudgeSelectionByPct(0, -small),
      "shift+ArrowUp": () => nudgeSelectionByPct(0, -large),
      "ArrowDown": () => nudgeSelectionByPct(0, small),
      "shift+ArrowDown": () => nudgeSelectionByPct(0, large),
      "ArrowLeft": () => nudgeSelectionByPct(-small, 0),
      "shift+ArrowLeft": () => nudgeSelectionByPct(-large, 0),
      "ArrowRight": () => nudgeSelectionByPct(small, 0),
      "shift+ArrowRight": () => nudgeSelectionByPct(large, 0),
      "Delete": () => void deleteSelectionKb(),
      "Backspace": () => void deleteSelectionKb(),
      "mod+d": () => void duplicateSelectionKb(),
      "mod+a": () => selectAllOnVisiblePage(),
      "mod+c": () => copyFieldsByIds([...selectedFieldIds]),
      "mod+v": () => void pasteFromClipboard("keyboard"),
      "mod+z": () => void undoStackAction(),
      "shift+mod+z": () => void redoStackAction(),
      "mod+y": () => void redoStackAction(),
      "Escape": () => {
        setShortcutsModalOpen(false);
        setThumbStripOpen(false);
        setSelectedFieldIds(new Set());
        setFieldType("signature");
      },
      "?": () => setShortcutsModalOpen(true),
      g: () => toggleGrid(),
    };
  }, [
    copyFieldsByIds,
    deleteSelectionKb,
    duplicateSelectionKb,
    nudgeSelectionByPct,
    pasteFromClipboard,
    redoStackAction,
    selectAllOnVisiblePage,
    selectedFieldIds,
    toggleGrid,
    undoStackAction,
  ]);

  useKeyboardShortcuts(keyboardShortcutsMap, {
    enabled:
      Boolean(pdfUrl) &&
      canEdit &&
      !shortcutsModalOpen &&
      !undoMutationBusy,
  });

  if (pdfUrl === undefined) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-neutral-600">
        Loading PDF…
      </div>
    );
  }

  if (pdfUrl === null) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 text-center text-sm text-neutral-600">
        Could not load PDF URL for this document.
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {fieldInference ? (
        <FieldInferencePill
          fieldId={fieldInference.fieldId}
          suggestedLabel={fieldInference.hint}
          onApply={() => void applyFieldInference()}
          onDismiss={dismissFieldInference}
        />
      ) : null}
      <FieldToolbar
        recipients={sortedRecipients}
        selectedRecipientId={selectedRecipientId}
        onSelectRecipient={(id) => setSelectedRecipientId(id)}
        recipientFieldCounts={recipientFieldCounts}
        unassignedFieldCount={unassignedFieldCount}
        gridEnabled={gridEnabled}
        onToggleGrid={toggleGrid}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
        onUndo={() => void undoStackAction()}
        onRedo={() => void redoStackAction()}
        undoTooltip={
          peekUndoLabel ? `Undo ${peekUndoLabel}` : "Undo (⌘Z / Ctrl+Z)"
        }
        redoTooltip={
          peekRedoLabel ? `Redo ${peekRedoLabel}` : "Redo (⌘⇧Z / Ctrl+Y)"
        }
        undoDisabled={!canEdit || undoMutationBusy || !undoStackCanUndo}
        redoDisabled={!canEdit || undoMutationBusy || !undoStackCanRedo}
        disabled={!canEdit}
        onMobileOpenAiRewrite={onMobileAiRewrite}
        riskOverlayToggleVisible={hasClauseRiskRows}
        showRiskOverlays={showRiskOverlays}
        onToggleRiskOverlays={toggleShowRiskOverlays}
        redlineOverlayToggleVisible={hasRedlineOverlayRows}
        showRedlineOverlays={showRedlineOverlays}
        onToggleRedlineOverlays={toggleShowRedlineOverlays}
        fieldCommandToggleVisible={canEdit}
        fieldCommandExpanded={fieldCmdExpanded}
        onToggleFieldCommand={() => setFieldCmdExpanded(!fieldCmdExpanded)}
      />
      {soleSelectedField?.type === "date" && canEdit ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-200 bg-neutral-50/90 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
            Date field
          </span>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-800">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
              checked={soleSelectedField.autoFillToday === true}
              onChange={(e) => void handleDateAutoFillToggle(e.target.checked)}
            />
            Auto-fill with signing date
          </label>
          <p className="text-xs text-neutral-600">
            Signers cannot edit this field; the PDF uses their signing time as{" "}
            <span className="font-medium text-neutral-800">
              MMM DD, YYYY
            </span>
            .
          </p>
        </div>
      ) : null}
      {soleSelectedField &&
      canEdit &&
      (soleSelectedField.type === "text" ||
        soleSelectedField.type === "date") ? (
        <div className="border-b border-neutral-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-zinc-400">
            Validation
          </p>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            {(() => {
              const nv = normalizeValidation(soleSelectedField.validation);
              const ruleOpts =
                soleSelectedField.type === "date"
                  ? DATE_RULE_OPTIONS
                  : TEXT_RULE_OPTIONS;
              return (
                <>
                  <label className="flex min-w-[10rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                    Rule
                    <select
                      className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      value={nv.rule}
                      onChange={(e) => {
                        const rule = e.target.value as FieldValidation["rule"];
                        let next: FieldValidation = { rule };
                        if (rule === "regex") {
                          next = { rule: "regex", pattern: nv.pattern ?? "" };
                        } else if (rule === "number") {
                          next = {
                            rule: "number",
                            min: nv.min,
                            max: nv.max,
                          };
                        } else if (rule === "date_range") {
                          next = {
                            rule: "date_range",
                            minDate: nv.minDate,
                            maxDate: nv.maxDate,
                          };
                        }
                        void applyValidation(next);
                      }}
                    >
                      {ruleOpts.map((r) => (
                        <option key={r} value={r}>
                          {RULE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {nv.rule === "regex" ? (
                    <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                      Pattern
                      <input
                        type="text"
                        className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                        defaultValue={nv.pattern ?? ""}
                        key={`${soleSelectedField._id}-pattern`}
                        onBlur={(e) =>
                          void applyValidation({
                            rule: "regex",
                            pattern: e.target.value,
                          })
                        }
                      />
                    </label>
                  ) : null}
                  {nv.rule === "number" ? (
                    <div className="flex flex-wrap gap-2">
                      <label className="flex w-24 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                        Min
                        <input
                          type="number"
                          step="any"
                          className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                          defaultValue={
                            nv.min !== undefined ? String(nv.min) : ""
                          }
                          key={`${soleSelectedField._id}-min`}
                          onBlur={(e) => {
                            const t = e.target.value.trim();
                            void applyValidation({
                              rule: "number",
                              min:
                                t === ""
                                  ? undefined
                                  : Number(t),
                              max: nv.max,
                            });
                          }}
                        />
                      </label>
                      <label className="flex w-24 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                        Max
                        <input
                          type="number"
                          step="any"
                          className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                          defaultValue={
                            nv.max !== undefined ? String(nv.max) : ""
                          }
                          key={`${soleSelectedField._id}-max`}
                          onBlur={(e) => {
                            const t = e.target.value.trim();
                            void applyValidation({
                              rule: "number",
                              min: nv.min,
                              max:
                                t === ""
                                  ? undefined
                                  : Number(t),
                            });
                          }}
                        />
                      </label>
                    </div>
                  ) : null}
                  {nv.rule === "date_range" ? (
                    <div className="flex flex-wrap gap-2">
                      <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                        Earliest
                        <input
                          type="date"
                          className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                          defaultValue={unixUtcToDateIso(nv.minDate)}
                          key={`${soleSelectedField._id}-mind`}
                          onBlur={(e) => {
                            const ms = dateIsoToUnixUtc(e.target.value);
                            void applyValidation({
                              rule: "date_range",
                              minDate: ms,
                              maxDate: nv.maxDate,
                            });
                          }}
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                        Latest
                        <input
                          type="date"
                          className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                          defaultValue={unixUtcToDateIso(nv.maxDate)}
                          key={`${soleSelectedField._id}-maxd`}
                          onBlur={(e) => {
                            const ms = dateIsoToUnixUtc(e.target.value);
                            void applyValidation({
                              rule: "date_range",
                              minDate: nv.minDate,
                              maxDate: ms,
                            });
                          }}
                        />
                      </label>
                    </div>
                  ) : null}
                  <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                    Custom error message (optional)
                    <input
                      type="text"
                      className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      placeholder="Overrides default message"
                      defaultValue={nv.errorMessage ?? ""}
                      key={`${soleSelectedField._id}-err`}
                      onBlur={(e) => {
                        const t = e.target.value.trim();
                        void applyValidation({
                          ...nv,
                          errorMessage: t ? t : undefined,
                        });
                      }}
                    />
                  </label>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}
      {soleSelectedField &&
      canEdit &&
      (soleSelectedField.type === "radio" ||
        soleSelectedField.type === "dropdown" ||
        soleSelectedField.type === "attachment" ||
        soleSelectedField.type === "formula" ||
        soleSelectedField.type === "payment") ? (
        <div className="border-b border-neutral-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-zinc-400">
            Field settings
          </p>
          <div className="mt-3 flex flex-col gap-4">
            {(soleSelectedField.type === "radio" ||
              soleSelectedField.type === "dropdown") && (
              <div className="flex flex-col gap-3">
                {soleSelectedField.type === "radio" ? (
                  <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                    Group key (mutually exclusive radios sharing this key)
                    <input
                      type="text"
                      key={`gk-${soleSelectedField._id}-${soleSelectedField.groupKey ?? ""}`}
                      defaultValue={soleSelectedField.groupKey ?? ""}
                      className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      onBlur={(e) =>
                        void applyRadioGroupKey(e.target.value)
                      }
                    />
                  </label>
                ) : null}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-neutral-700 dark:text-zinc-300">
                    Options
                  </span>
                  {(soleSelectedField.options?.length
                    ? soleSelectedField.options
                    : DEFAULT_OPTION_ROWS
                  ).map((row, idx, arr) => (
                    <div
                      key={`${soleSelectedField._id}-opt-${idx}-${row.value}`}
                      className="flex flex-wrap items-center gap-1 rounded-lg border border-neutral-100 bg-neutral-50 p-2 dark:border-zinc-700 dark:bg-zinc-900/40"
                    >
                      <input
                        type="text"
                        placeholder="Label"
                        defaultValue={row.label}
                        className="min-w-[7rem] flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                        onBlur={(e) =>
                          void applyOptionRows(
                            arr.map((r, i) =>
                              i === idx ? { ...r, label: e.target.value } : r,
                            ),
                          )
                        }
                      />
                      <input
                        type="text"
                        placeholder="Value"
                        defaultValue={row.value}
                        className="min-w-[6rem] flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                        onBlur={(e) =>
                          void applyOptionRows(
                            arr.map((r, i) =>
                              i === idx ? { ...r, value: e.target.value } : r,
                            ),
                          )
                        }
                      />
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="rounded border border-neutral-300 px-2 py-1 text-[11px] text-neutral-800 hover:bg-white disabled:opacity-40 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          disabled={idx <= 0}
                          title="Move up"
                          onClick={() =>
                            void applyOptionRows(
                              reorderOptionRows(arr, idx, -1),
                            )
                          }
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="rounded border border-neutral-300 px-2 py-1 text-[11px] text-neutral-800 hover:bg-white disabled:opacity-40 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          disabled={idx >= arr.length - 1}
                          title="Move down"
                          onClick={() =>
                            void applyOptionRows(
                              reorderOptionRows(arr, idx, 1),
                            )
                          }
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="rounded border border-red-200 px-2 py-1 text-[11px] text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                          disabled={arr.length <= 1}
                          title="Remove"
                          onClick={() =>
                            void applyOptionRows(
                              arr.filter((_, i) => i !== idx),
                            )
                          }
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="self-start rounded-lg border border-dashed border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    onClick={() => {
                      const opts = soleSelectedField.options?.length
                        ? [...soleSelectedField.options]
                        : [...DEFAULT_OPTION_ROWS];
                      void applyOptionRows([
                        ...opts,
                        {
                          label: `Option ${opts.length + 1}`,
                          value: `v_${opts.length + 1}`,
                        },
                      ]);
                    }}
                  >
                    Add option
                  </button>
                </div>
              </div>
            )}
            {soleSelectedField.type === "attachment" ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                <label className="flex min-w-[8rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Max size (MB)
                  <input
                    type="number"
                    min={1}
                    max={500}
                    key={`${soleSelectedField._id}-attach-max`}
                    defaultValue={soleSelectedField.attachmentMaxMb ?? 10}
                    className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onBlur={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isFinite(n) || n <= 0) {
                        toast.error("Enter a valid max size");
                        return;
                      }
                      void applyAttachmentSettings({ attachmentMaxMb: n });
                    }}
                  />
                </label>
                <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Accepted MIME (optional)
                  <input
                    type="text"
                    key={`${soleSelectedField._id}-mime`}
                    placeholder="image/jpeg, image/png or leave blank"
                    defaultValue={
                      soleSelectedField.attachmentMimeAccept ?? ""
                    }
                    className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onBlur={(e) =>
                      void applyAttachmentSettings({
                        attachmentMimeAccept: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-800 dark:text-zinc-100">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
                    defaultChecked={soleSelectedField.required}
                    key={`${soleSelectedField._id}-attach-req`}
                    onChange={(e) =>
                      void applyAttachmentSettings({
                        required: e.target.checked,
                      })
                    }
                  />
                  Required attachment
                </label>
              </div>
            ) : null}
            {soleSelectedField.type === "formula" ? (
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Formula expression
                  <textarea
                    ref={formulaTextareaRef}
                    key={`${soleSelectedField._id}-formula`}
                    defaultValue={soleSelectedField.formula ?? ""}
                    rows={4}
                    spellCheck={false}
                    className="rounded-lg border border-neutral-300 px-2 py-2 font-mono text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onBlur={(e) => {
                      const raw = e.target.value.trim();
                      const vr = validateFormulaSyntax(raw);
                      if (!vr.ok) {
                        toast.error(vr.error);
                        return;
                      }
                      void applyFormulaStr(raw);
                    }}
                  />
                </label>
                {formulaReferenceFields.length ? (
                  <div className="rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900/60">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-600 dark:text-zinc-400">
                      Insert field reference
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {formulaReferenceFields.map((f) => (
                        <button
                          key={f._id}
                          type="button"
                          className="rounded border border-neutral-200 bg-white px-2 py-1 font-mono text-[11px] text-neutral-800 hover:bg-neutral-100 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          title={`Insert {field:${f._id}}`}
                          onClick={() => {
                            const ins = `{field:${f._id}}`;
                            const el = formulaTextareaRef.current;
                            const prevFormula =
                              soleSelectedField.formula ?? "";
                            if (!el) {
                              void applyFormulaStr(prevFormula + ins);
                              return;
                            }
                            const start =
                              el.selectionStart ?? prevFormula.length;
                            const end = el.selectionEnd ?? prevFormula.length;
                            const cur = el.value;
                            const next =
                              cur.slice(0, start) + ins + cur.slice(end);
                            void applyFormulaStr(next);
                            window.requestAnimationFrame(() => {
                              el.focus();
                              const pos = start + ins.length;
                              el.setSelectionRange(pos, pos);
                            });
                          }}
                        >
                          {FIELD_SHORT_LABEL[
                            f.type as keyof typeof FIELD_SHORT_LABEL
                          ] ?? f.type}{" "}
                          {String(f._id).slice(-6)}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            {soleSelectedField.type === "payment" ? (
              <div className="flex flex-wrap gap-3 sm:items-end">
                <label className="flex min-w-[8rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Amount (dollars)
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    key={`${soleSelectedField._id}-pay-amt`}
                    defaultValue={(
                      (soleSelectedField.payment?.amountCents ?? 0) /
                      100
                    ).toFixed(2)}
                    className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onBlur={(e) => {
                      const dollars = Number(e.target.value);
                      if (!Number.isFinite(dollars) || dollars < 0) {
                        toast.error("Enter a valid amount");
                        return;
                      }
                      void applyPaymentSettings({
                        amountCents: Math.round(dollars * 100),
                        currency:
                          soleSelectedField.payment?.currency ?? "USD",
                        description: soleSelectedField.payment?.description,
                      });
                    }}
                  />
                </label>
                <label className="flex min-w-[8rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Currency
                  <select
                    key={`${soleSelectedField._id}-pay-cur`}
                    defaultValue={
                      soleSelectedField.payment?.currency ?? "USD"
                    }
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onChange={(e) => {
                      void applyPaymentSettings({
                        amountCents:
                          soleSelectedField.payment?.amountCents ?? 0,
                        currency: e.target.value,
                        description:
                          soleSelectedField.payment?.description,
                      });
                    }}
                  >
                    {(["USD", "EUR", "GBP", "CAD"] as const).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Description (optional)
                  <input
                    type="text"
                    key={`${soleSelectedField._id}-pay-desc`}
                    defaultValue={
                      soleSelectedField.payment?.description ?? ""
                    }
                    className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    onBlur={(e) =>
                      void applyPaymentSettings({
                        amountCents:
                          soleSelectedField.payment?.amountCents ?? 0,
                        currency:
                          soleSelectedField.payment?.currency ?? "USD",
                        description: e.target.value.trim() || undefined,
                      })
                    }
                  />
                </label>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {soleSelectedField && canEdit ? (
        <div className="border-b border-neutral-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900/40">
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
            Signer help (optional)
            <textarea
              key={`help-${soleSelectedField._id}`}
              rows={3}
              placeholder="Shown next to “What is this?” when signing"
              defaultValue={soleSelectedField.helpText ?? ""}
              className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              onBlur={(e) => void applyHelpText(e.target.value)}
            />
          </label>
          <p className="mt-1 text-[11px] text-neutral-500 dark:text-zinc-500">
            Explains this field to recipients during signing.
          </p>
        </div>
      ) : null}
      {soleSelectedField && canEdit ? (
        <div className="border-b border-neutral-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-zinc-400">
            Conditional Logic
          </p>
          <div className="mt-2 flex flex-col gap-3">
            <label className="flex cursor-pointer items-start gap-2 text-sm text-neutral-800 dark:text-zinc-100">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
                checked={soleSelectedField.condition !== undefined}
                disabled={
                  soleSelectedField.condition === undefined &&
                  conditionEligibleFields.length === 0
                }
                onChange={(e) => {
                  if (e.target.checked) {
                    if (conditionEligibleFields.length === 0) {
                      toast.error(
                        "Add another field on this document to use conditional logic.",
                      );
                      return;
                    }
                    const c = conditionEligibleFields[0];
                    void applyCondition({
                      dependsOnFieldId: c._id,
                      operator: operatorsForControllerType(c.type)[0],
                    });
                  } else {
                    void applyCondition(null);
                  }
                }}
              />
              <span>
                Only show this field when…{" "}
                {soleSelectedField.condition === undefined &&
                conditionEligibleFields.length === 0 ? (
                  <span className="text-neutral-500 dark:text-zinc-500">
                    (place at least one other field first)
                  </span>
                ) : null}
              </span>
            </label>

            {soleSelectedField.condition ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                <label className="flex min-w-[14rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Field
                  <select
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    value={soleSelectedField.condition.dependsOnFieldId}
                    onChange={(e) => {
                      const id = e.target.value as Id<"signatureFields">;
                      const ctrl = mergedFields.find((x) => x._id === id);
                      const cur = soleSelectedField.condition;
                      if (!ctrl || !cur) return;
                      const ops = operatorsForControllerType(ctrl.type);
                      let op = cur.operator;
                      if (!ops.includes(op)) op = ops[0];
                      void applyCondition({
                        dependsOnFieldId: id,
                        operator: op,
                        value:
                          op === "equals" || op === "not_equals"
                            ? cur.value
                            : undefined,
                      });
                    }}
                  >
                    {conditionEligibleFields.map((f) => (
                      <option key={f._id} value={f._id}>
                        {FIELD_SHORT_LABEL[f.type]} · Page {f.page}
                      </option>
                    ))}
                  </select>
                </label>
                {(() => {
                  const ctrl = mergedFields.find(
                    (x) =>
                      x._id === soleSelectedField.condition!.dependsOnFieldId,
                  );
                  if (!ctrl) return null;
                  const ops = operatorsForControllerType(ctrl.type);
                  return (
                    <label className="flex min-w-[12rem] flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                      Condition
                      <select
                        className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                        value={soleSelectedField.condition.operator}
                        onChange={(e) => {
                          const op = e.target.value as ConditionOperator;
                          const cur = soleSelectedField.condition!;
                          void applyCondition({
                            ...cur,
                            operator: op,
                            value:
                              op === "equals" || op === "not_equals"
                                ? cur.value
                                : undefined,
                          });
                        }}
                      >
                        {ops.map((op) => (
                          <option key={op} value={op}>
                            {CONDITION_OPERATOR_LABELS[op]}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })()}
                {(soleSelectedField.condition.operator === "equals" ||
                  soleSelectedField.condition.operator === "not_equals") && (
                  <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                    Value
                    <input
                      type="text"
                      className="rounded-lg border border-neutral-300 px-2 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      defaultValue={soleSelectedField.condition.value ?? ""}
                      key={`${soleSelectedField._id}-${soleSelectedField.condition.operator}-cond-val`}
                      onBlur={(e) => {
                        const cur = soleSelectedField.condition!;
                        void applyCondition({
                          ...cur,
                          value: e.target.value,
                        });
                      }}
                    />
                  </label>
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:items-stretch lg:gap-4 lg:px-2 lg:pb-2">
        <aside className="hidden shrink-0 lg:flex lg:w-[11rem] lg:flex-col lg:gap-3 lg:border-r lg:border-neutral-200 lg:pr-3 lg:pt-1 dark:lg:border-zinc-700">
          <FieldPalette
            layout="vertical"
            selectedType={fieldType}
            onSelectType={(t) => setFieldType(t)}
            onChipPointerDown={onChipPointerDown}
            disabled={!canPlace}
          />
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700 dark:text-zinc-300">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
              checked={requiredToggle}
              onChange={(e) => setRequiredToggle(e.target.checked)}
              disabled={!canEdit}
            />
            Required
          </label>
          {fieldType === "signature" ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700 dark:text-zinc-300">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
                checked={signatureDatePair}
                onChange={(e) => setSignatureDatePair(e.target.checked)}
                disabled={!canEdit}
              />
              Add date with signature
            </label>
          ) : null}
        </aside>

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {undoMutationBusy ? (
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-[70] h-0.5 overflow-hidden bg-blue-100"
              aria-hidden
            >
              <div className="h-full w-full animate-pulse bg-blue-600" />
            </div>
          ) : null}
          {canPlace ? (
            <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 dark:border-blue-950 dark:bg-blue-950/40 dark:text-blue-100">
              {selectedRecipientId
                ? `Click the PDF to place ${
                    fieldType === "signature" && signatureDatePair
                      ? "SIGN + DATE"
                      : FIELD_SHORT_LABEL[fieldType]
                  } filled by ${
                    sortedRecipients.find((r) => r._id === selectedRecipientId)
                      ?.name ?? "selected signer"
                  }`
                : `Click the PDF to place ${
                    fieldType === "signature" && signatureDatePair
                      ? "SIGN + DATE"
                      : FIELD_SHORT_LABEL[fieldType]
                  } for no one yet`}
            </div>
          ) : canEdit ? (
            <div className="shrink-0 border-b border-amber-100 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 dark:border-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
              Add or select a recipient before placing signature fields.
            </div>
          ) : null}
          <div className="flex shrink-0 items-center gap-1.5 border-b border-neutral-200 bg-neutral-50/90 px-2 py-1.5 lg:hidden dark:border-zinc-700 dark:bg-zinc-900/40">
            <FieldPalette
              layout="horizontal"
              className="min-w-0 flex-1"
              selectedType={fieldType}
              onSelectType={(t) => setFieldType(t)}
              onChipPointerDown={onChipPointerDown}
              disabled={!canPlace}
            />
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-neutral-700 dark:text-zinc-300">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
                checked={requiredToggle}
                onChange={(e) => setRequiredToggle(e.target.checked)}
                disabled={!canEdit}
              />
              Req.
            </label>
            {fieldType === "signature" ? (
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-neutral-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-neutral-300 text-blue-600 focus:ring-blue-600"
                  checked={signatureDatePair}
                  onChange={(e) => setSignatureDatePair(e.target.checked)}
                  disabled={!canEdit}
                />
                + Date
              </label>
            ) : null}
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={scrollContainerRef}
              className={cn(
                "relative min-h-0 flex-1 overflow-auto px-2 pb-[calc(10rem+env(safe-area-inset-bottom))] pt-2 sm:px-3 lg:px-4 lg:pt-2",
                fieldCmdExpanded
                  ? "lg:pb-[calc(11rem+env(safe-area-inset-bottom))]"
                  : "lg:pb-4",
              )}
            >
              <div
                className={cn(
                  "relative mx-auto inline-block w-full max-w-full origin-top",
                  !placementMode && "[touch-action:pinch-zoom]",
                )}
                style={
                  fineZoom !== 1
                    ? {
                        transform: `scale(${fineZoom})`,
                        transformOrigin: "top center",
                        width: `${100 / fineZoom}%`,
                      }
                    : undefined
                }
              >
                <PDFViewer
                  fileUrl={pdfUrl}
                  pageCountHint={doc.pageCount ?? 1}
                  hidePageLabels={hidePageLabels}
                  renderPageOverlay={(pageNum) => (
                    <div className="relative h-full w-full">
                      <div className="pointer-events-none absolute inset-0 z-[6]">
                        <div className="pointer-events-auto relative h-full w-full">
                          {showRiskOverlays ? (
                            <RiskOverlay
                              pageNumber={pageNum}
                              boxes={riskOverlayBoxes}
                              pulseRiskId={pulseRiskClauseTitle}
                            />
                          ) : null}
                        </div>
                      </div>
                      <div className="pointer-events-none absolute inset-0 z-[7]">
                        <div className="pointer-events-auto relative h-full w-full">
                          {showRedlineOverlays ? (
                            <RedlineOverlay
                              pageNumber={pageNum}
                              items={redlineOverlayItems}
                            />
                          ) : null}
                        </div>
                      </div>
                      <FieldOverlay
                        pageNumber={pageNum}
                        fields={mergedFields.filter((f) => f.page === pageNum)}
                        allDocumentFields={mergedFields}
                        sortedRecipients={sortedRecipients}
                        canEdit={canEdit}
                        selectedIds={Array.from(selectedFieldIds)}
                        onFieldClick={handleFieldOverlayClick}
                        onReplaceSelection={replaceSelection}
                        onClearSelection={clearSelection}
                        paletteDragging={ghostBox !== null}
                        canPlace={canPlace}
                        placementMode={placementMode}
                        gridEnabled={gridEnabled}
                        dropTargetHighlight={paletteHoverPage === pageNum}
                        suppressBackdropPlacementUntil={suppressBackdropUntil}
                        onPlace={(pn, cx, cy) =>
                          void handleOverlayPlace(pn, cx, cy)
                        }
                        onRemoveField={(id) => void handleRemoveField(id)}
                        onInteractionPatch={handleInteractionPatch}
                        onInteractionEnd={() => void handleInteractionEnd()}
                        clipboardHasItems={clipboardTemplates.length > 0}
                        onClipboardCopy={(ids) => copyFieldsByIds(ids)}
                        onClipboardDuplicate={(ids) =>
                          void duplicateFieldsByIds(ids)
                        }
                        onClipboardDelete={(ids) =>
                          void deleteFieldsByIds(ids)
                        }
                        onClipboardReassign={(ids, recipientId) =>
                          void reassignFieldsByIds(ids, recipientId)
                        }
                        onPasteHere={(pn, px, py) =>
                          void pasteFromClipboard(
                            "cursor",
                            { x: px, y: py },
                            pn,
                          )
                        }
                        onAssignFieldRecipient={(fid, rid) =>
                          void handleAssignFieldRecipient(fid, rid)
                        }
                      />
                    </div>
                  )}
                />
              </div>
            </div>

          <div className="pointer-events-none absolute bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-2 z-20 flex flex-col items-end gap-2 lg:bottom-4 lg:right-4">
          <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-neutral-200 bg-white/95 px-2 py-1 text-[11px] shadow-md backdrop-blur-sm dark:border-zinc-700 dark:bg-zinc-900/95">
            <span className="text-neutral-600 dark:text-zinc-400">Zoom:</span>
            <button
              type="button"
              aria-label="Zoom out"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full text-lg font-semibold text-neutral-700 hover:bg-neutral-100 touch-manipulation lg:min-h-0 lg:min-w-0 lg:px-2 lg:py-0 dark:text-zinc-200 dark:hover:bg-zinc-800"
              onClick={() => bumpFineZoom(-0.1)}
            >
              −
            </button>
            <span className="min-w-[3rem] text-center font-medium tabular-nums text-neutral-900 dark:text-zinc-100">
              {zoomPercent}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full text-lg font-semibold text-neutral-700 hover:bg-neutral-100 touch-manipulation lg:min-h-0 lg:min-w-0 lg:px-2 lg:py-0 dark:text-zinc-200 dark:hover:bg-zinc-800"
              onClick={() => bumpFineZoom(0.1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className="pointer-events-auto rounded-full border border-neutral-200 bg-white/95 px-3 py-2 text-xs font-medium shadow-md backdrop-blur-sm touch-manipulation dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-100"
            onClick={() => setThumbStripOpen(true)}
            aria-label={`Page ${currentPage} of ${totalPages}. Open page list`}
          >
            Page {currentPage} / {totalPages}
          </button>
        </div>

        {canEdit && selectedFieldIds.size >= 2 ? (
          <div className="pointer-events-none absolute bottom-[calc(7rem+env(safe-area-inset-bottom))] left-1/2 z-[25] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 lg:bottom-[7rem]">
            <BulkActionsBar
              documentId={documentId}
              mergedFields={mergedFields}
              selectedIds={selectedFieldIds}
              recipients={sortedRecipients}
              disabled={!canEdit}
              onBulkMutationDone={handleBulkMutationDone}
              onDeleteAllConfirmed={handleBulkDeleteConfirmed}
              toastError={(msg) => toast.error(msg)}
              executeBulkFieldUpdate={runBulkFieldUpdate}
            />
          </div>
        ) : null}

        {thumbStripOpen ? (
          <>
            <button
              type="button"
              className="fixed inset-0 z-[60] cursor-default bg-black/40 lg:z-50"
              aria-label="Close page list"
              onClick={() => setThumbStripOpen(false)}
            />
            <div
              className="fixed bottom-0 right-0 top-0 z-[61] flex w-[min(5.5rem,22vw)] flex-col gap-1 overflow-y-auto border-l border-neutral-200 bg-white p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-xl dark:border-zinc-700 dark:bg-zinc-900 lg:z-[51]"
              role="dialog"
              aria-modal="true"
              aria-label="Jump to page"
            >
              <p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-400">
                Pages
              </p>
              {Array.from({ length: totalPages }, (_, i) => {
                const n = i + 1;
                return (
                  <button
                    key={n}
                    type="button"
                    className={cn(
                      "min-h-[44px] rounded-lg border px-2 py-2 text-center text-xs font-medium touch-manipulation",
                      currentPage === n
                        ? "border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100"
                        : "border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800",
                    )}
                    onClick={() => scrollToPdfPage(n)}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </>
          ) : null}
        </div>
      </div>
      </div>
      <ShortcutCheatsheet
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
      <FieldCommandBar
        documentId={documentId}
        doc={doc}
        recipients={recipients}
        mergedFields={mergedFields}
        expanded={fieldCmdExpanded}
        onExpandedChange={setFieldCmdExpanded}
      />
      {typeof document !== "undefined" && ghostBox
        ? createPortal(
            <div
              className="pointer-events-none fixed z-[100] rounded-md border-2 border-dashed border-blue-500 bg-blue-100/50 shadow-md backdrop-blur-[1px] dark:border-blue-400 dark:bg-blue-950/40"
              style={{
                left: ghostBox.cx - ghostBox.w / 2,
                top: ghostBox.cy - ghostBox.h / 2,
                width: ghostBox.w,
                height: ghostBox.h,
              }}
              aria-hidden
            >
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-1 text-center text-[11px] font-bold leading-tight tracking-wide text-blue-900/85 dark:text-blue-100/90">
                {ghostBox.label}
              </span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
