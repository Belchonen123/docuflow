"use client";

import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { SignatureFieldType } from "@/app/lib/fieldSizes";
import type { FieldValidation } from "@/app/lib/validation";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type FieldDoc = Doc<"signatureFields">;

/**
 * Serializable field payload for in-memory clipboard — no document/page ids.
 * Percent coords are relative to a single page (applied when pasting onto any page).
 */
export type FieldTemplate = {
  type: SignatureFieldType;
  width: number;
  height: number;
  recipientId?: Id<"recipients">;
  required: boolean;
  /** Top-left position within page, percent */
  x: number;
  y: number;
  autoFillToday?: boolean;
  validation?: FieldValidation;
  options?: Array<{ label: string; value: string }>;
  groupKey?: string;
  formula?: string;
  attachmentMaxMb?: number;
  attachmentMimeAccept?: string;
  payment?: { amountCents: number; currency: string; description?: string };
};

export function fieldDocToTemplate(f: FieldDoc): FieldTemplate {
  const base: FieldTemplate = {
    type: f.type as SignatureFieldType,
    width: f.width,
    height: f.height,
    recipientId: f.recipientId,
    required: f.required,
    x: f.x,
    y: f.y,
  };
  if (f.type === "date" && typeof f.autoFillToday === "boolean") {
    base.autoFillToday = f.autoFillToday;
  }
  if (f.validation !== undefined) {
    base.validation = f.validation;
  }
  if (f.options !== undefined) base.options = f.options;
  if (f.groupKey !== undefined) base.groupKey = f.groupKey;
  if (f.formula !== undefined) base.formula = f.formula;
  if (f.attachmentMaxMb !== undefined) base.attachmentMaxMb = f.attachmentMaxMb;
  if (f.attachmentMimeAccept !== undefined) {
    base.attachmentMimeAccept = f.attachmentMimeAccept;
  }
  if (f.payment !== undefined) base.payment = f.payment;
  return base;
}

/** Extra columns when inserting from a clipboard template (paste). */
export function templateExtrasForAddField(
  t: FieldTemplate,
): Record<string, unknown> {
  return {
    ...(t.autoFillToday !== undefined ? { autoFillToday: t.autoFillToday } : {}),
    ...(t.validation !== undefined ? { validation: t.validation } : {}),
    ...(t.options !== undefined ? { options: t.options } : {}),
    ...(t.groupKey !== undefined ? { groupKey: t.groupKey } : {}),
    ...(t.formula !== undefined ? { formula: t.formula } : {}),
    ...(t.attachmentMaxMb !== undefined
      ? { attachmentMaxMb: t.attachmentMaxMb }
      : {}),
    ...(t.attachmentMimeAccept !== undefined
      ? { attachmentMimeAccept: t.attachmentMimeAccept }
      : {}),
    ...(t.payment !== undefined ? { payment: t.payment } : {}),
  };
}

function clampFieldTopLeft(
  w: number,
  h: number,
  x: number,
  y: number,
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(100 - w, x)),
    y: Math.max(0, Math.min(100 - h, y)),
  };
}

/**
 * Applies (+2%, +2%) stacking offset when originals shared identical template coords,
 * then optionally shifts so bbox anchors at cursor (paste-here).
 */
export function computePastePositions(
  templates: FieldTemplate[],
  mode: "keyboard" | "cursor",
  cursor?: { x: number; y: number },
): Array<{ x: number; y: number }> {
  const seen = new Map<string, number>();
  const adjusted = templates.map((t) => {
    const key = `${t.x},${t.y}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return {
      x: t.x + n * 2,
      y: t.y + n * 2,
    };
  });

  if (mode === "keyboard" || !cursor || adjusted.length === 0) {
    return adjusted.map((p, i) =>
      clampFieldTopLeft(templates[i].width, templates[i].height, p.x, p.y),
    );
  }

  let minX = Infinity;
  let minY = Infinity;
  for (const p of adjusted) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
  }

  const dx = cursor.x - minX;
  const dy = cursor.y - minY;

  return adjusted.map((p, i) =>
    clampFieldTopLeft(
      templates[i].width,
      templates[i].height,
      p.x + dx,
      p.y + dy,
    ),
  );
}

export function resolveRecipientIdForPaste(
  templateRecipientId: Id<"recipients"> | undefined,
  recipients: Doc<"recipients">[],
): {
  id: Id<"recipients">;
  fallback: boolean;
  fallbackName?: string;
} {
  const sorted = [...recipients].sort((a, b) => a.order - b.order);
  if (sorted.length === 0) {
    throw new Error("No recipients");
  }
  if (templateRecipientId === undefined) {
    const first = sorted[0];
    return {
      id: first._id,
      fallback: true,
      fallbackName: first.name,
    };
  }
  const ok = sorted.find((r) => r._id === templateRecipientId);
  if (ok) return { id: templateRecipientId, fallback: false };
  const first = sorted[0];
  return {
    id: first._id,
    fallback: true,
    fallbackName: first.name,
  };
}

export type FieldClipboardContextValue = {
  templates: FieldTemplate[];
  setTemplates: (next: FieldTemplate[]) => void;
  clear: () => void;
};

export const FieldClipboardContext =
  createContext<FieldClipboardContextValue | null>(null);

export function FieldClipboardProvider({ children }: { children: ReactNode }) {
  const [templates, setTemplatesState] = useState<FieldTemplate[]>([]);

  const setTemplates = useCallback((next: FieldTemplate[]) => {
    setTemplatesState(next);
  }, []);

  const clear = useCallback(() => setTemplatesState([]), []);

  const value = useMemo(
    () => ({ templates, setTemplates, clear }),
    [templates, setTemplates, clear],
  );

  return createElement(FieldClipboardContext.Provider, { value }, children);
}

export function useFieldClipboard(): FieldClipboardContextValue {
  const ctx = useContext(FieldClipboardContext);
  if (!ctx) {
    throw new Error(
      "useFieldClipboard must be used within FieldClipboardProvider",
    );
  }
  return ctx;
}
