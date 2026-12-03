"use client";

import { cn } from "@/app/lib/cn";
import {
  alignBottom,
  alignLeft,
  alignRight,
  alignTop,
  centerHorizontally,
  centerVertically,
  distributeHorizontally,
  distributeVertically,
  selectedFieldsByPage,
  type BulkGeomPatch,
} from "@/app/lib/bulkFieldLayout";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useCallback, useMemo } from "react";

type FieldDoc = Doc<"signatureFields">;
type RecipientDoc = Doc<"recipients">;

export type BulkFieldConvexUpdate = {
  fieldId: Id<"signatureFields">;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  recipientId?: Id<"recipients">;
};

type Props = {
  documentId: Id<"documents">;
  mergedFields: FieldDoc[];
  selectedIds: ReadonlySet<Id<"signatureFields">>;
  recipients: RecipientDoc[];
  disabled?: boolean;
  className?: string;
  /** Clear local preview overlay after bulk geometry / recipient updates. */
  onBulkMutationDone: () => void;
  /** Called after delete confirmation; parent flushes patches and removes fields. */
  onDeleteAllConfirmed: () => void | Promise<void>;
  toastError: (msg: string) => void;
  executeBulkFieldUpdate?: (
    label: string,
    forward: BulkFieldConvexUpdate[],
    backward: BulkFieldConvexUpdate[],
  ) => Promise<void>;
};

function flattenPageOps(
  mergedFields: FieldDoc[],
  selected: ReadonlySet<string>,
  op: (fields: FieldDoc[]) => BulkGeomPatch[],
): BulkGeomPatch[] {
  const byPage = selectedFieldsByPage(mergedFields, selected);
  const out: BulkGeomPatch[] = [];
  byPage.forEach((fields) => {
    if (fields.length === 0) return;
    out.push(...op(fields));
  });
  return out;
}

function forwardGeomUpdates(patches: BulkGeomPatch[]): BulkFieldConvexUpdate[] {
  return patches.map((p) => {
    const u: BulkFieldConvexUpdate = { fieldId: p.fieldId };
    if (p.x !== undefined) u.x = p.x;
    if (p.y !== undefined) u.y = p.y;
    if (p.width !== undefined) u.width = p.width;
    if (p.height !== undefined) u.height = p.height;
    return u;
  });
}

function inverseGeomUpdates(
  mergedFields: FieldDoc[],
  patches: BulkGeomPatch[],
): BulkFieldConvexUpdate[] {
  const byId = new Map(mergedFields.map((f) => [f._id, f]));
  return patches.map((p) => {
    const cur = byId.get(p.fieldId);
    const u: BulkFieldConvexUpdate = { fieldId: p.fieldId };
    if (!cur) return u;
    if (p.x !== undefined) u.x = cur.x;
    if (p.y !== undefined) u.y = cur.y;
    if (p.width !== undefined) u.width = cur.width;
    if (p.height !== undefined) u.height = cur.height;
    return u;
  });
}

export function BulkActionsBar({
  documentId,
  mergedFields,
  selectedIds,
  recipients,
  disabled,
  className,
  onBulkMutationDone,
  onDeleteAllConfirmed,
  toastError,
  executeBulkFieldUpdate,
}: Props) {
  const bulkUpdate = useMutation(api.documents.bulkUpdateFields);

  const selectedStr = useMemo(
    () =>
      new Set([...selectedIds].map((id) => id as string)) as ReadonlySet<
        string
      >,
    [selectedIds],
  );

  const applyGeom = useCallback(
    async (patches: BulkGeomPatch[], label: string) => {
      if (patches.length === 0) return;
      const forward = forwardGeomUpdates(patches);
      const backward = inverseGeomUpdates(mergedFields, patches);
      try {
        if (executeBulkFieldUpdate) {
          await executeBulkFieldUpdate(label, forward, backward);
        } else {
          await bulkUpdate({
            documentId,
            updates: forward,
          });
          onBulkMutationDone();
        }
      } catch (e) {
        toastError(
          e instanceof Error
            ? e.message ?? "Something went wrong"
            : "Something went wrong",
        );
      }
    },
    [
      bulkUpdate,
      documentId,
      executeBulkFieldUpdate,
      mergedFields,
      onBulkMutationDone,
      toastError,
    ],
  );

  const alignL = useCallback(
    () =>
      void applyGeom(flattenPageOps(mergedFields, selectedStr, alignLeft), "Align left"),
    [applyGeom, mergedFields, selectedStr],
  );
  const alignR = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(mergedFields, selectedStr, alignRight),
        "Align right",
      ),
    [applyGeom, mergedFields, selectedStr],
  );
  const alignT = useCallback(
    () =>
      void applyGeom(flattenPageOps(mergedFields, selectedStr, alignTop), "Align top"),
    [applyGeom, mergedFields, selectedStr],
  );
  const alignB = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(mergedFields, selectedStr, alignBottom),
        "Align bottom",
      ),
    [applyGeom, mergedFields, selectedStr],
  );
  const centerH = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(
          mergedFields,
          selectedStr,
          centerHorizontally,
        ),
        "Center horizontally",
      ),
    [applyGeom, mergedFields, selectedStr],
  );
  const centerV = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(
          mergedFields,
          selectedStr,
          centerVertically,
        ),
        "Center vertically",
      ),
    [applyGeom, mergedFields, selectedStr],
  );
  const distH = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(
          mergedFields,
          selectedStr,
          distributeHorizontally,
        ),
        "Distribute horizontally",
      ),
    [applyGeom, mergedFields, selectedStr],
  );
  const distV = useCallback(
    () =>
      void applyGeom(
        flattenPageOps(
          mergedFields,
          selectedStr,
          distributeVertically,
        ),
        "Distribute vertically",
      ),
    [applyGeom, mergedFields, selectedStr],
  );

  const reassignRecipient = useCallback(
    async (recipientId: Id<"recipients">) => {
      const forward: BulkFieldConvexUpdate[] = [...selectedIds].map(
        (fieldId) => ({
          fieldId,
          recipientId,
        }),
      );
      const backward: BulkFieldConvexUpdate[] = [...selectedIds].map(
        (fieldId) => {
          const f = mergedFields.find((ff) => ff._id === fieldId);
          return {
            fieldId,
            recipientId: f!.recipientId,
          };
        },
      );
      try {
        if (executeBulkFieldUpdate) {
          await executeBulkFieldUpdate(
            "Reassign fields",
            forward,
            backward,
          );
        } else {
          await bulkUpdate({
            documentId,
            updates: forward,
          });
          onBulkMutationDone();
        }
      } catch (e) {
        toastError(
          e instanceof Error
            ? e.message ?? "Something went wrong"
            : "Something went wrong",
        );
      }
    },
    [
      bulkUpdate,
      documentId,
      executeBulkFieldUpdate,
      mergedFields,
      onBulkMutationDone,
      selectedIds,
      toastError,
    ],
  );

  const deleteAll = useCallback(() => {
    const n = selectedIds.size;
    if (
      !confirm(
        `Delete ${n} field${n === 1 ? "" : "s"}? This cannot be undone.`,
      )
    ) {
      return;
    }
    void Promise.resolve(onDeleteAllConfirmed()).catch((e: unknown) => {
      toastError(
        e instanceof Error
          ? e.message ?? "Something went wrong"
          : "Something went wrong",
      );
    });
  }, [onDeleteAllConfirmed, selectedIds.size, toastError]);

  const sortedRecipients = useMemo(
    () => [...recipients].sort((a, b) => a.order - b.order),
    [recipients],
  );

  return (
    <div
      className={cn(
        "pointer-events-auto flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-1 rounded-xl border border-blue-200 bg-white/95 px-2 py-2 shadow-lg backdrop-blur-sm dark:border-blue-900 dark:bg-zinc-900/95",
        className,
      )}
      role="toolbar"
      aria-label="Bulk field actions"
    >
      <span className="px-1 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
        {selectedIds.size} selected
      </span>
      <div className="flex flex-wrap items-center gap-1 border-l border-neutral-200 pl-2 dark:border-zinc-600">
        <ToolBtn label="Align left" disabled={disabled} onClick={alignL} />
        <ToolBtn label="Align right" disabled={disabled} onClick={alignR} />
        <ToolBtn label="Align top" disabled={disabled} onClick={alignT} />
        <ToolBtn label="Align bottom" disabled={disabled} onClick={alignB} />
        <ToolBtn
          label="Center H"
          disabled={disabled}
          onClick={centerH}
          title="Center horizontally (page bbox)"
        />
        <ToolBtn
          label="Center V"
          disabled={disabled}
          onClick={centerV}
          title="Center vertically (page bbox)"
        />
        <ToolBtn
          label="Dist H"
          disabled={disabled}
          onClick={distH}
          title="Distribute horizontal centers (3+ per page)"
        />
        <ToolBtn
          label="Dist V"
          disabled={disabled}
          onClick={distV}
          title="Distribute vertical centers (3+ per page)"
        />
      </div>
      <label className="flex items-center gap-1 border-l border-neutral-200 pl-2 text-xs dark:border-zinc-600">
        <span className="text-neutral-600 dark:text-zinc-400">Recipient</span>
        <select
          className="max-w-[10rem] rounded border border-neutral-300 bg-white px-2 py-1 text-xs dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
          disabled={disabled || sortedRecipients.length === 0}
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            void reassignRecipient(v as Id<"recipients">);
            e.target.value = "";
          }}
        >
          <option value="">Reassign…</option>
          {sortedRecipients.map((r) => (
            <option key={r._id} value={r._id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={disabled}
        className="ml-1 rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-900 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100 dark:hover:bg-red-900/60"
        onClick={deleteAll}
      >
        Delete all
      </button>
    </div>
  );
}

function ToolBtn({
  label,
  title,
  disabled,
  onClick,
}: {
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title ?? label}
      disabled={disabled}
      className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
      onClick={onClick}
    >
      {label}
    </button>
  );
}
