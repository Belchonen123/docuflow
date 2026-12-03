"use client";

import {
  RECIPIENT_BORDER_CLASSES,
  RECIPIENT_DOT_CLASSES,
  RECIPIENT_RING_CLASSES,
  RECIPIENT_TEXT_CLASSES,
  UNASSIGNED_FIELD_CLASSES,
  colorIndexForRecipient,
} from "@/app/lib/recipientColors";
import type { AlignmentGuide, FieldRect } from "@/app/lib/alignment";
import { describeConditionPlainEnglish } from "@/app/lib/conditions";
import {
  boundingRectOf,
  computeAlignmentGuides,
  DEFAULT_ALIGNMENT_THRESHOLD_PCT,
  GRID_STEP_PERCENT,
  snapMoveRectToGrid,
  snapResizeSERect,
  snapResizeRectToGrid,
  snapTranslateRect,
} from "@/app/lib/alignment";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { SignatureFieldType } from "@/app/lib/fieldSizes";
import { FIELD_SHORT_LABEL } from "@/app/lib/fieldSizes";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";

type FieldDoc = Doc<"signatureFields">;
type RecipientDoc = Doc<"recipients">;

export type FieldInteractionPatch = Partial<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

type Props = {
  pageNumber: number;
  fields: FieldDoc[];
  /** All fields on the document (used to resolve conditional controller labels). */
  allDocumentFields: FieldDoc[];
  sortedRecipients: RecipientDoc[];
  canEdit: boolean;
  selectedIds: readonly Id<"signatureFields">[];
  onFieldClick: (fieldId: Id<"signatureFields">, e: MouseEvent) => void;
  onReplaceSelection: (ids: Id<"signatureFields">[]) => void;
  onClearSelection: () => void;
  canPlace: boolean;
  placementMode: boolean;
  dropTargetHighlight?: boolean;
  suppressBackdropPlacementUntil?: number;
  gridEnabled?: boolean;
  /** While dragging from palette (ghost), marquee selection is disabled. */
  paletteDragging?: boolean;
  onPlace: (
    pageNumber: number,
    clickPctX: number,
    clickPctY: number,
  ) => void;
  onRemoveField: (fieldId: Id<"signatureFields">) => void;
  onInteractionPatch: (
    fieldId: Id<"signatureFields">,
    patch: FieldInteractionPatch,
  ) => void;
  onInteractionEnd: () => void;
  clipboardHasItems?: boolean;
  onClipboardCopy?: (fieldIds: Id<"signatureFields">[]) => void;
  onClipboardDuplicate?: (fieldIds: Id<"signatureFields">[]) => void;
  onClipboardDelete?: (fieldIds: Id<"signatureFields">[]) => void;
  onClipboardReassign?: (
    fieldIds: Id<"signatureFields">[],
    recipientId: Id<"recipients">,
  ) => void;
  onPasteHere?: (
    pageNumber: number,
    pctX: number,
    pctY: number,
  ) => void;
  /** When set, unassigned fields show an inline recipient picker. */
  onAssignFieldRecipient?: (
    fieldId: Id<"signatureFields">,
    recipientId: Id<"recipients">,
  ) => void;
};

type DragMode = "move" | "resize-se";

type DragState = {
  mode: DragMode;
  fieldIds: Id<"signatureFields">[];
  startPointerX: number;
  startPointerY: number;
  startFields: Record<string, FieldRect>;
  overlayRect: DOMRect;
};

const MARQUEE_MIN_DRAG_PX = 5;

function fieldDocToRect(f: FieldDoc): FieldRect {
  return {
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
  };
}

function rectsForAlignment(
  fields: FieldDoc[],
  excludeIds: Set<string>,
): FieldRect[] {
  return fields
    .filter((f) => !excludeIds.has(f._id as string))
    .map(fieldDocToRect);
}

function clientToOverlayPct(
  overlayRect: DOMRect,
  clientX: number,
  clientY: number,
): { px: number; py: number } {
  const w = Math.max(1, overlayRect.width);
  const h = Math.max(1, overlayRect.height);
  return {
    px: ((clientX - overlayRect.left) / w) * 100,
    py: ((clientY - overlayRect.top) / h) * 100,
  };
}

function resolveTargetIdsForContextMenu(
  clickedFieldId: Id<"signatureFields">,
  selectedIds: readonly Id<"signatureFields">[],
  fieldsOnPage: FieldDoc[],
): Id<"signatureFields">[] {
  const onPageSet = new Set(fieldsOnPage.map((f) => f._id as string));
  const selectedOnPage = selectedIds.filter((id) =>
    onPageSet.has(id as string),
  );
  if (
    selectedOnPage.some((id) => id === clickedFieldId) &&
    selectedOnPage.length > 0
  ) {
    return selectedOnPage as Id<"signatureFields">[];
  }
  return [clickedFieldId];
}

function clampMenuPosition(clientX: number, clientY: number): {
  left: number;
  top: number;
} {
  const vw = typeof window !== "undefined" ? window.innerWidth : 400;
  const vh = typeof window !== "undefined" ? window.innerHeight : 600;
  const pad = 8;
  const mw = 240;
  const mh = 380;
  let left = clientX;
  let top = clientY;
  if (left + mw > vw - pad) left = vw - pad - mw;
  if (top + mh > vh - pad) top = vh - pad - mh;
  if (left < pad) left = pad;
  if (top < pad) top = pad;
  return { left, top };
}

type ContextMenuState =
  | null
  | {
      kind: "field";
      clientX: number;
      clientY: number;
      fieldIds: Id<"signatureFields">[];
    }
  | {
      kind: "canvas";
      clientX: number;
      clientY: number;
      pctX: number;
      pctY: number;
    };

export function FieldOverlay({
  pageNumber,
  fields,
  allDocumentFields,
  sortedRecipients,
  canEdit,
  selectedIds,
  onFieldClick,
  onReplaceSelection,
  onClearSelection,
  canPlace,
  placementMode,
  dropTargetHighlight,
  suppressBackdropPlacementUntil,
  gridEnabled = false,
  paletteDragging = false,
  onPlace,
  onRemoveField,
  onInteractionPatch,
  onInteractionEnd,
  clipboardHasItems = false,
  onClipboardCopy,
  onClipboardDuplicate,
  onClipboardDelete,
  onClipboardReassign,
  onPasteHere,
  onAssignFieldRecipient,
}: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const suppressPlacementUntilRef = useRef(0);
  const activePointersRef = useRef(new Set<number>());
  const maxConcurrentPointersRef = useRef(0);
  const dragRef = useRef<DragState | null>(null);
  const altFromKeyboardRef = useRef(false);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  const marqueeSessionRef = useRef<null | {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    overlayRect: DOMRect;
  }>(null);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuide[]>(
    [],
  );
  const [freeMoveUi, setFreeMoveUi] = useState<null | {
    clientX: number;
    clientY: number;
  }>(null);
  const [marqueeRect, setMarqueeRect] = useState<null | {
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
  }>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const ctxPanelRef = useRef<HTMLDivElement>(null);

  const selectionIds = useMemo(() => [...selectedIds], [selectedIds]);

  const selectedSet = useMemo(
    () => new Set(selectedIds.map((id) => id as string)),
    [selectedIds],
  );

  useEffect(() => {
    if (!contextMenu) return;
    const onMouseDown = (ev: Event) => {
      if (ctxPanelRef.current?.contains(ev.target as Node)) return;
      setContextMenu(null);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setContextMenu(null);
    };
    document.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  useEffect(() => {
    if (!drag) {
      setAlignmentGuides([]);
      setFreeMoveUi(null);
      altFromKeyboardRef.current = false;
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") altFromKeyboardRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") altFromKeyboardRef.current = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [drag]);

  useEffect(() => {
    if (!drag) return;

    const finishDrag = () => {
      suppressPlacementUntilRef.current = Date.now() + 200;
      dragRef.current = null;
      setDrag(null);
      setAlignmentGuides([]);
      setFreeMoveUi(null);
      onInteractionEnd();
    };

    const onMove = (ev: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;

      const altHeld = ev.altKey || altFromKeyboardRef.current;
      const rect = current.overlayRect;
      const dxPct = ((ev.clientX - current.startPointerX) / rect.width) * 100;
      const dyPct = ((ev.clientY - current.startPointerY) / rect.height) * 100;

      if (altHeld) {
        setFreeMoveUi({ clientX: ev.clientX, clientY: ev.clientY });
      } else {
        setFreeMoveUi(null);
      }

      const exclude = new Set(current.fieldIds.map((id) => id as string));
      const others = rectsForAlignment(fieldsRef.current, exclude);

      if (current.mode === "move") {
        if (current.fieldIds.length > 1) {
          const proposedRects: FieldRect[] = [];
          const nextById = new Map<string, FieldRect>();
          for (const fid of current.fieldIds) {
            const sf =
              current.startFields[fid as string] ??
              current.startFields[String(fid)];
            if (!sf) continue;
            let nx = sf.x + dxPct;
            let ny = sf.y + dyPct;
            nx = Math.max(0, Math.min(100 - sf.width, nx));
            ny = Math.max(0, Math.min(100 - sf.height, ny));
            const pr: FieldRect = {
              x: nx,
              y: ny,
              width: sf.width,
              height: sf.height,
            };
            nextById.set(fid as string, pr);
            proposedRects.push(pr);
          }

          const bboxRaw = boundingRectOf(proposedRects);
          if (!bboxRaw) return;

          let snappedBBox = bboxRaw;
          if (!altHeld) {
            snappedBBox = snapTranslateRect(
              bboxRaw,
              others,
              DEFAULT_ALIGNMENT_THRESHOLD_PCT,
            );
            if (gridEnabled) {
              snappedBBox = snapMoveRectToGrid(snappedBBox, GRID_STEP_PERCENT);
            }
          }

          const ox = snappedBBox.x - bboxRaw.x;
          const oy = snappedBBox.y - bboxRaw.y;

          for (const fid of current.fieldIds) {
            const pr = nextById.get(fid as string);
            if (!pr) continue;
            let nx = pr.x + ox;
            let ny = pr.y + oy;
            nx = Math.max(0, Math.min(100 - pr.width, nx));
            ny = Math.max(0, Math.min(100 - pr.height, ny));
            onInteractionPatch(fid, { x: nx, y: ny });
          }

          if (!altHeld) {
            setAlignmentGuides(
              computeAlignmentGuides(
                snappedBBox,
                others,
                DEFAULT_ALIGNMENT_THRESHOLD_PCT,
              ),
            );
          } else {
            setAlignmentGuides([]);
          }
        } else {
          const fid = current.fieldIds[0];
          const sf =
            current.startFields[fid as string] ??
            current.startFields[String(fid)];
          if (!sf) return;

          const w = sf.width;
          const h = sf.height;
          let nx = sf.x + dxPct;
          let ny = sf.y + dyPct;
          nx = Math.max(0, Math.min(100 - w, nx));
          ny = Math.max(0, Math.min(100 - h, ny));

          let next: FieldRect = { x: nx, y: ny, width: w, height: h };

          if (!altHeld) {
            next = snapTranslateRect(
              next,
              others,
              DEFAULT_ALIGNMENT_THRESHOLD_PCT,
            );
            if (gridEnabled) {
              next = snapMoveRectToGrid(next, GRID_STEP_PERCENT);
            }
          }

          onInteractionPatch(fid, { x: next.x, y: next.y });

          if (!altHeld) {
            setAlignmentGuides(
              computeAlignmentGuides(
                next,
                others,
                DEFAULT_ALIGNMENT_THRESHOLD_PCT,
              ),
            );
          } else {
            setAlignmentGuides([]);
          }
        }
      } else {
        const fid = current.fieldIds[0];
        const sf =
          current.startFields[fid as string] ??
          current.startFields[String(fid)];
        if (!sf) return;

        const sx = sf.x;
        const sy = sf.y;
        const sw = sf.width;
        const sh = sf.height;
        let nw = sw + dxPct;
        let nh = sh + dyPct;
        nw = Math.max(2, Math.min(100 - sx, nw));
        nh = Math.max(2, Math.min(100 - sy, nh));

        let next: FieldRect = {
          x: sx,
          y: sy,
          width: nw,
          height: nh,
        };

        if (!altHeld) {
          next = snapResizeSERect(
            next,
            others,
            DEFAULT_ALIGNMENT_THRESHOLD_PCT,
          );
          if (gridEnabled) {
            next = snapResizeRectToGrid(next, GRID_STEP_PERCENT);
          }
        }

        onInteractionPatch(fid, {
          width: next.width,
          height: next.height,
        });

        if (!altHeld) {
          setAlignmentGuides(
            computeAlignmentGuides(
              next,
              others,
              DEFAULT_ALIGNMENT_THRESHOLD_PCT,
            ),
          );
        } else {
          setAlignmentGuides([]);
        }
      }
    };

    const onUp = () => {
      finishDrag();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [drag, gridEnabled, onInteractionPatch, onInteractionEnd]);

  const beginDrag = useCallback(
    (field: FieldDoc, mode: DragMode, ev: React.PointerEvent) => {
      if (!canEdit || !overlayRef.current) return;
      ev.preventDefault();
      ev.stopPropagation();

      const onPage = fields.map((f) => f._id as string);
      const selectedOnPage = selectionIds.filter((id) =>
        onPage.includes(id as string),
      );
      const useMulti =
        mode === "move" &&
        selectedOnPage.length > 1 &&
        selectedOnPage.some((id) => id === field._id);

      const fieldIds: Id<"signatureFields">[] = useMulti
        ? (selectedOnPage as Id<"signatureFields">[])
        : [field._id];

      const startFields: Record<string, FieldRect> = {};
      for (const id of fieldIds) {
        const f = fields.find((ff) => ff._id === id);
        if (f) startFields[id as string] = fieldDocToRect(f);
      }

      const rect = overlayRef.current.getBoundingClientRect();
      const nextDrag: DragState = {
        mode,
        fieldIds,
        startPointerX: ev.clientX,
        startPointerY: ev.clientY,
        startFields,
        overlayRect: rect,
      };
      dragRef.current = nextDrag;
      setDrag(nextDrag);
      setAlignmentGuides([]);
    },
    [canEdit, fields, selectionIds],
  );

  const cleanupMarqueeListeners = useRef<(() => void) | null>(null);

  const teardownMarquee = useCallback(() => {
    cleanupMarqueeListeners.current?.();
    cleanupMarqueeListeners.current = null;
    marqueeSessionRef.current = null;
    setMarqueeRect(null);
  }, []);

  useEffect(() => () => teardownMarquee(), [teardownMarquee]);

  const startMarqueeFromPointer = useCallback(
    (e: React.PointerEvent) => {
      if (!canEdit || paletteDragging) return;
      if (e.button !== 0) return;
      if (
        suppressBackdropPlacementUntil !== undefined &&
        Date.now() < suppressBackdropPlacementUntil
      ) {
        return;
      }
      const t = e.target as HTMLElement;
      if (t.closest("[data-field-box]")) return;

      const el = overlayRef.current;
      if (!el) return;
      const overlayRect = el.getBoundingClientRect();

      marqueeSessionRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        overlayRect,
      };

      const onMove = (ev: PointerEvent) => {
        const sess = marqueeSessionRef.current;
        if (!sess || ev.pointerId !== sess.pointerId) return;
        const { px: ax, py: ay } = clientToOverlayPct(
          sess.overlayRect,
          sess.startClientX,
          sess.startClientY,
        );
        const { px: bx, py: by } = clientToOverlayPct(
          sess.overlayRect,
          ev.clientX,
          ev.clientY,
        );
        const leftPct = Math.min(ax, bx);
        const topPct = Math.min(ay, by);
        const widthPct = Math.abs(bx - ax);
        const heightPct = Math.abs(by - ay);
        setMarqueeRect({ leftPct, topPct, widthPct, heightPct });
      };

      const onUp = (ev: PointerEvent) => {
        const sess = marqueeSessionRef.current;
        if (!sess || ev.pointerId !== sess.pointerId) return;

        const dx = Math.abs(ev.clientX - sess.startClientX);
        const dy = Math.abs(ev.clientY - sess.startClientY);
        const dist = Math.hypot(dx, dy);

        const hadMulti = maxConcurrentPointersRef.current > 1;

        if (!hadMulti && dist < MARQUEE_MIN_DRAG_PX) {
          if (placementMode && canPlace) {
            const { px, py } = clientToOverlayPct(
              sess.overlayRect,
              ev.clientX,
              ev.clientY,
            );
            onPlace(pageNumber, px, py);
          } else {
            onClearSelection();
          }
        } else if (!hadMulti && dist >= MARQUEE_MIN_DRAG_PX) {
          const { px: ax, py: ay } = clientToOverlayPct(
            sess.overlayRect,
            sess.startClientX,
            sess.startClientY,
          );
          const { px: bx, py: by } = clientToOverlayPct(
            sess.overlayRect,
            ev.clientX,
            ev.clientY,
          );
          const left = Math.min(ax, bx);
          const right = Math.max(ax, bx);
          const top = Math.min(ay, by);
          const bottom = Math.max(ay, by);

          const hits: Id<"signatureFields">[] = [];
          for (const f of fieldsRef.current) {
            const cx = f.x + f.width / 2;
            const cy = f.y + f.height / 2;
            if (cx >= left && cx <= right && cy >= top && cy <= bottom) {
              hits.push(f._id);
            }
          }
          onReplaceSelection(hits);
        }

        teardownMarquee();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      cleanupMarqueeListeners.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };
    },
    [
      canEdit,
      canPlace,
      placementMode,
      selectedIds,
      pageNumber,
      onClearSelection,
      onReplaceSelection,
      onPlace,
      paletteDragging,
      suppressBackdropPlacementUntil,
      teardownMarquee,
    ],
  );

  const onOverlayPointerDownCapture = (e: React.PointerEvent) => {
    if (activePointersRef.current.size === 0) {
      maxConcurrentPointersRef.current = 0;
    }
    activePointersRef.current.add(e.pointerId);
    maxConcurrentPointersRef.current = Math.max(
      maxConcurrentPointersRef.current,
      activePointersRef.current.size,
    );

    const t = e.target as HTMLElement;
    if (
      !t.closest("[data-field-box]") &&
      canEdit &&
      !paletteDragging &&
      e.button === 0
    ) {
      startMarqueeFromPointer(e);
    }
  };

  const onOverlayPointerUpCapture = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
  };

  const crosshair =
    canEdit && canPlace && placementMode ? "cursor-crosshair touch-none" : "";

  const bboxFieldsOnPage = useMemo(() => {
    const sel = fields.filter((f) => selectedSet.has(f._id as string));
    if (sel.length < 2) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const f of sel) {
      minX = Math.min(minX, f.x);
      minY = Math.min(minY, f.y);
      maxX = Math.max(maxX, f.x + f.width);
      maxY = Math.max(maxY, f.y + f.height);
    }
    return {
      left: minX,
      top: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }, [fields, selectedSet]);

  const clipboardMenusActive =
    canEdit &&
    Boolean(
      onClipboardCopy &&
        onClipboardDuplicate &&
        onClipboardDelete &&
        onClipboardReassign,
    );

  const pasteCanvasActive =
    canEdit && clipboardHasItems && Boolean(onPasteHere);

  const singleSelectionResize =
    selectionIds.length === 1 ? selectionIds[0] : null;

  return (
    <div
      ref={overlayRef}
      data-editor-page-hit={pageNumber}
      className={`absolute inset-0 z-10 ${crosshair} ${
        dropTargetHighlight
          ? "ring-2 ring-blue-400 ring-offset-2 ring-offset-white/90"
          : ""
      }`}
      onPointerDownCapture={onOverlayPointerDownCapture}
      onPointerUpCapture={onOverlayPointerUpCapture}
      onContextMenu={(e) => {
        if (!pasteCanvasActive || !onPasteHere) return;
        const target = e.target as HTMLElement;
        if (target.closest("[data-field-box]")) return;
        e.preventDefault();
        e.stopPropagation();
        const el = overlayRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const { px, py } = clientToOverlayPct(rect, e.clientX, e.clientY);
        setContextMenu({
          kind: "canvas",
          clientX: e.clientX,
          clientY: e.clientY,
          pctX: px,
          pctY: py,
        });
      }}
      role="presentation"
    >
      {gridEnabled ? (
        <div
          className="pointer-events-none absolute inset-0 z-[5]"
          aria-hidden
          style={{
            opacity: 0.4,
            backgroundImage: `
              linear-gradient(to right, rgb(229 229 229) 1px, transparent 1px),
              linear-gradient(to bottom, rgb(229 229 229) 1px, transparent 1px)
            `,
            backgroundSize: `${GRID_STEP_PERCENT}% ${GRID_STEP_PERCENT}%`,
          }}
        />
      ) : null}

      {marqueeRect ? (
        <div
          className="pointer-events-none absolute z-[12] border border-blue-500 bg-blue-500/10"
          style={{
            left: `${marqueeRect.leftPct}%`,
            top: `${marqueeRect.topPct}%`,
            width: `${marqueeRect.widthPct}%`,
            height: `${marqueeRect.heightPct}%`,
          }}
          aria-hidden
        />
      ) : null}

      {alignmentGuides.map((g, i) =>
        g.axis === "x" ? (
          <div
            key={`gx-${i}-${g.position}`}
            className="pointer-events-none absolute inset-y-0 z-[14] w-px border-l border-dashed border-red-500"
            style={{ left: `${g.position}%` }}
            aria-hidden
          />
        ) : (
          <div
            key={`gy-${i}-${g.position}`}
            className="pointer-events-none absolute inset-x-0 z-[14] h-px border-t border-dashed border-red-500"
            style={{ top: `${g.position}%` }}
            aria-hidden
          />
        ),
      )}

      {bboxFieldsOnPage ? (
        <div
          className="pointer-events-none absolute z-[9] rounded-sm border border-dashed border-blue-500/70"
          style={{
            left: `${bboxFieldsOnPage.left}%`,
            top: `${bboxFieldsOnPage.top}%`,
            width: `${bboxFieldsOnPage.width}%`,
            height: `${bboxFieldsOnPage.height}%`,
          }}
          aria-hidden
        />
      ) : null}

      {fields.map((field) => {
        const ci = colorIndexForRecipient(sortedRecipients, field.recipientId);
        const border =
          ci < 0
            ? UNASSIGNED_FIELD_CLASSES.border
            : RECIPIENT_BORDER_CLASSES[ci];
        const ring =
          ci < 0 ? UNASSIGNED_FIELD_CLASSES.ring : RECIPIENT_RING_CLASSES[ci];
        const txt =
          ci < 0 ? UNASSIGNED_FIELD_CLASSES.text : RECIPIENT_TEXT_CLASSES[ci];
        const selected = selectedSet.has(field._id as string);
        const compactChoiceField =
          field.type === "checkbox" || field.type === "radio";

        const signerOrder =
          sortedRecipients.findIndex((r) => r._id === field.recipientId) + 1;

        const label =
          FIELD_SHORT_LABEL[field.type as SignatureFieldType] ?? field.type;

        const overlayShortLabel =
          field.type === "radio"
            ? `${label} x${field.options?.length ?? 0}`
            : label;

        const hasCondition = Boolean(field.condition);

        const ringClasses = hasCondition
          ? selected
            ? "border-[1.5px] border-dashed border-purple-500 ring-2 ring-purple-400 ring-offset-2 shadow-sm"
            : "border-[1.5px] border-dashed border-purple-500"
          : selected
            ? `border-2 border-solid ${border} ring-2 ${ring} ring-offset-2 shadow-sm`
            : `border-[1.5px] border-dashed ${border}`;

        const conditionController = field.condition
          ? allDocumentFields.find(
              (x) => x._id === field.condition!.dependsOnFieldId,
            )
          : undefined;

        return (
          <div
            key={field._id}
            data-field-id={field._id}
            data-field-box
            className={`group absolute box-border flex min-h-[24px] min-w-[24px] flex-col overflow-visible rounded-sm bg-white/90 shadow-sm backdrop-blur-[1px] ${ringClasses}`}
            style={{
              left: `${field.x}%`,
              top: `${field.y}%`,
              width: `${field.width}%`,
              height: `${field.height}%`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onFieldClick(field._id, e);
            }}
            onContextMenu={(e) => {
              if (!clipboardMenusActive) return;
              e.preventDefault();
              e.stopPropagation();
              const ids = resolveTargetIdsForContextMenu(
                field._id,
                selectedIds,
                fields,
              );
              setContextMenu({
                kind: "field",
                clientX: e.clientX,
                clientY: e.clientY,
                fieldIds: ids,
              });
            }}
          >
            {signerOrder > 0 && ci >= 0 ? (
              <span
                data-signer-order
                className={`pointer-events-none absolute left-0.5 top-0.5 z-[32] flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-0.5 text-[10px] font-bold leading-none text-white shadow-sm ring-1 ring-white/40 ${RECIPIENT_DOT_CLASSES[ci]}`}
                title={`Signer ${signerOrder}`}
              >
                {signerOrder}
              </span>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                data-delete-field
                className={`pointer-events-auto absolute right-0 top-0 z-30 flex min-h-[36px] min-w-[36px] items-start justify-end rounded px-2 pt-1 text-xs font-bold leading-none text-neutral-600 transition-opacity hover:bg-red-100 hover:text-red-700 ${
                  selected
                    ? "opacity-100"
                    : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                }`}
                aria-label="Remove field"
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onRemoveField(field._id);
                }}
              >
                ×
              </button>
            ) : null}

            {field.recipientId === undefined &&
            canEdit &&
            sortedRecipients.length > 0 &&
            onAssignFieldRecipient ? (
              <div className="pointer-events-auto absolute bottom-0 left-0 right-0 z-[33] border-t border-neutral-200 bg-white/95 px-0.5 py-0.5 dark:border-zinc-700 dark:bg-zinc-950/95">
                <label className="sr-only" htmlFor={`assign-${field._id}`}>
                  Choose who fills this field
                </label>
                <select
                  id={`assign-${field._id}`}
                  className="w-full max-w-full truncate rounded border border-neutral-300 bg-white text-[10px] text-neutral-800 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  defaultValue=""
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onChange={(e) => {
                    const v = e.target.value as Id<"recipients">;
                    if (v) onAssignFieldRecipient(field._id, v);
                    e.target.value = "";
                  }}
                >
                  <option value="" disabled>
                    Who fills this?
                  </option>
                  {sortedRecipients.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {field.condition ? (
              <span
                data-condition-badge
                className="pointer-events-auto absolute right-7 top-1 z-[31] rounded bg-purple-100 px-1 py-0.5 text-[9px] font-bold uppercase leading-none tracking-wide text-purple-900 shadow-sm ring-1 ring-purple-300/80"
                title={
                  field.condition
                    ? describeConditionPlainEnglish(
                        field.condition,
                        conditionController,
                      )
                    : undefined
                }
                aria-label={
                  field.condition
                    ? describeConditionPlainEnglish(
                        field.condition,
                        conditionController,
                      )
                    : "Conditional field"
                }
                role="img"
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                if
              </span>
            ) : null}

            <div className="pointer-events-none flex min-h-[24px] min-w-[24px] flex-1 flex-col items-center justify-center px-1 py-1">
              {field.type === "checkbox" ? (
                <span
                  className={`block h-4 w-4 rounded-[3px] border-2 bg-white/95 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.65)] ${txt}`}
                  aria-hidden
                />
              ) : field.type === "radio" ? (
                <span
                  className={`block h-4 w-4 rounded-full border-2 bg-white/95 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.65)] ${txt}`}
                  aria-hidden
                />
              ) : (
                <span
                  className={`flex max-w-full flex-wrap items-center justify-center gap-0.5 select-none text-center text-[11px] font-bold leading-tight tracking-wide ${txt}`}
                >
                  {overlayShortLabel}
                  {field.type === "date" && field.autoFillToday === true ? (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="h-3 w-3 shrink-0 opacity-90"
                      aria-hidden
                    >
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-13a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V5z"
                        clipRule="evenodd"
                      />
                    </svg>
                  ) : null}
                </span>
              )}
            </div>

            {field.validation?.rule && field.validation.rule !== "none" ? (
              <span
                className="pointer-events-none absolute bottom-0.5 left-0.5 z-[22] flex h-4 w-4 items-center justify-center rounded bg-white/95 text-emerald-700 shadow-sm ring-1 ring-emerald-200 dark:bg-zinc-900/95 dark:text-emerald-400 dark:ring-emerald-900"
                title="Validation rule"
                aria-hidden
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-3 w-3"
                >
                  <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-1 6h2v5h-2V7zm0 7h2v2h-2v-2z" />
                </svg>
              </span>
            ) : null}

            {canEdit ? (
              <>
                <div
                  className="pointer-events-auto absolute inset-0 z-[8] cursor-move touch-none"
                  aria-hidden
                  onPointerDown={(e) => {
                    if (
                      (e.target as HTMLElement).closest("[data-signer-order]")
                    ) {
                      return;
                    }
                    if (
                      (e.target as HTMLElement).closest("[data-delete-field]")
                    ) {
                      return;
                    }
                    if (
                      (e.target as HTMLElement).closest(
                        "[data-condition-badge]",
                      )
                    ) {
                      return;
                    }
                    if (
                      (e.target as HTMLElement).closest("[data-resize-handle]")
                    ) {
                      return;
                    }
                    beginDrag(field, "move", e);
                  }}
                />
                {singleSelectionResize === field._id && !compactChoiceField ? (
                  <button
                    type="button"
                    aria-label="Resize field"
                    data-resize-handle
                    className="pointer-events-auto absolute bottom-0 right-0 z-30 min-h-[44px] min-w-[44px] cursor-se-resize touch-none rounded-br border-2 border-neutral-700 bg-white p-1 shadow-sm hover:bg-neutral-50"
                    onPointerDown={(e) => beginDrag(field, "resize-se", e)}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        );
      })}

      {typeof document !== "undefined" && contextMenu
        ? createPortal(
            (() => {
              const pos = clampMenuPosition(
                contextMenu.clientX,
                contextMenu.clientY,
              );
              return (
                <div
                  ref={ctxPanelRef}
                  role="menu"
                  className="fixed z-[320] min-w-[13rem] rounded-lg border border-neutral-200 bg-white py-1 text-sm shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
                  style={{ left: pos.left, top: pos.top }}
                >
                  {contextMenu.kind === "field" ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full px-3 py-2 text-left text-neutral-800 hover:bg-neutral-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                        onClick={() => {
                          onClipboardCopy?.(contextMenu.fieldIds);
                          setContextMenu(null);
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full px-3 py-2 text-left text-neutral-800 hover:bg-neutral-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                        onClick={() => {
                          onClipboardDuplicate?.(contextMenu.fieldIds);
                          setContextMenu(null);
                        }}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full px-3 py-2 text-left text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        onClick={() => {
                          onClipboardDelete?.(contextMenu.fieldIds);
                          setContextMenu(null);
                        }}
                      >
                        Delete
                      </button>
                      <div className="border-t border-neutral-100 px-1 py-1 dark:border-zinc-700">
                        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-400">
                          Choose who fills these fields
                        </p>
                        <div className="max-h-36 overflow-y-auto">
                          {sortedRecipients.map((r) => (
                            <button
                              key={r._id}
                              type="button"
                              role="menuitem"
                              className="flex w-full px-3 py-1.5 text-left text-neutral-800 hover:bg-neutral-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                              onClick={() => {
                                if (contextMenu.kind !== "field") return;
                                onClipboardReassign?.(
                                  contextMenu.fieldIds,
                                  r._id,
                                );
                                setContextMenu(null);
                              }}
                            >
                              {r.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                      onClick={() => {
                        if (contextMenu.kind !== "canvas") return;
                        onPasteHere?.(
                          pageNumber,
                          contextMenu.pctX,
                          contextMenu.pctY,
                        );
                        setContextMenu(null);
                      }}
                    >
                      Paste here
                    </button>
                  )}
                </div>
              );
            })(),
            document.body,
          )
        : null}

      {typeof document !== "undefined" && drag && freeMoveUi
        ? createPortal(
            <div
              className="pointer-events-none fixed z-[200] rounded bg-neutral-800 px-2 py-1 text-[11px] font-medium text-white shadow-lg dark:bg-zinc-700"
              style={{
                left: freeMoveUi.clientX + 14,
                top: freeMoveUi.clientY + 14,
              }}
              aria-live="polite"
            >
              Free move
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
