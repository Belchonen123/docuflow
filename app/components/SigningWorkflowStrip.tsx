"use client";

import { useToast } from "@/app/components/ToastProvider";
import {
  RECIPIENT_DOT_CLASSES,
  colorIndexForRecipient,
} from "@/app/lib/recipientColors";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useCallback, useMemo } from "react";
import { useUndoStack } from "@/app/lib/undoStack";

const DRAG_TYPE = "application/x-signing-workflow-recipient";

type RecipientDoc = Doc<"recipients">;

export type SigningWorkflowDisplayMode = "sequential" | "parallel";

function truncateName(name: string, max = 18): string {
  const t = name.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function statusGlyph(status: RecipientDoc["status"]): string {
  switch (status) {
    case "pending":
      return "◯";
    case "notified":
      return "✉";
    case "viewed":
      return "👁";
    case "signed":
      return "✓";
    case "declined":
      return "✕";
    case "skipped":
      return "—";
    default:
      return "◯";
  }
}

function chipTooltip(r: RecipientDoc): string {
  const lines = [r.email];
  lines.push(`Status: ${r.status.replace(/_/g, " ")}`);
  if (r.viewedAt != null) {
    lines.push(`Viewed: ${new Date(r.viewedAt).toLocaleString()}`);
  }
  if (r.signedAt != null) {
    lines.push(`Signed: ${new Date(r.signedAt).toLocaleString()}`);
  }
  return lines.join("\n");
}

export function SigningWorkflowStrip({
  documentId,
  signingMode,
  documentStatus,
  recipients,
}: {
  documentId: Id<"documents">;
  signingMode: SigningWorkflowDisplayMode;
  documentStatus: Doc<"documents">["status"];
  recipients: RecipientDoc[];
}) {
  const toast = useToast();
  const { push: pushUndo } = useUndoStack();
  const reorderRecipients = useMutation(api.documents.reorderRecipients);
  const setSigningMode = useMutation(api.documents.setSigningMode);

  const sorted = useMemo(() => {
    return [...recipients].sort((a, b) => a.order - b.order);
  }, [recipients]);

  const isDraft = documentStatus === "draft";
  const dragEnabled = isDraft && signingMode === "sequential";

  const persistReorder = useCallback(
    async (nextRows: RecipientDoc[]) => {
      const prevOrderIds = sorted.map((r) => r._id);
      const nextOrderIds = nextRows.map((r) => r._id);
      if (
        prevOrderIds.length === nextOrderIds.length &&
        prevOrderIds.every((id, i) => id === nextOrderIds[i])
      ) {
        return;
      }
      try {
        await pushUndo({
          label: "Reorder recipients",
          do: async () => {
            await reorderRecipients({
              documentId,
              orderedIds: nextOrderIds,
            });
          },
          undo: async () => {
            await reorderRecipients({
              documentId,
              orderedIds: prevOrderIds,
            });
          },
        });
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Something went wrong")
            : "Something went wrong",
        );
      }
    },
    [documentId, pushUndo, reorderRecipients, sorted, toast],
  );

  const handleDragStart = useCallback((index: number) => {
    return (e: React.DragEvent) => {
      if (!dragEnabled) return;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(DRAG_TYPE, String(index));
    };
  }, [dragEnabled]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (!dragEnabled) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, [dragEnabled]);

  const handleDrop = useCallback(
    (dropIndex: number) => {
      return (e: React.DragEvent) => {
        if (!dragEnabled) return;
        e.preventDefault();
        const fromStr = e.dataTransfer.getData(DRAG_TYPE);
        if (fromStr === "") return;
        const dragFromIndex = Number(fromStr);
        if (
          Number.isNaN(dragFromIndex) ||
          dragFromIndex === dropIndex ||
          dragFromIndex < 0 ||
          dragFromIndex >= sorted.length
        ) {
          return;
        }
        const next = [...sorted];
        const [removed] = next.splice(dragFromIndex, 1);
        next.splice(dropIndex, 0, removed);
        void persistReorder(next);
      };
    },
    [dragEnabled, persistReorder, sorted],
  );

  const handleModeChange = useCallback(
    async (next: SigningWorkflowDisplayMode) => {
      if (!isDraft || next === signingMode) return;
      try {
        await setSigningMode({
          documentId,
          signingMode: next,
        });
      } catch (e) {
        toast.error(
          e instanceof Error
            ? (e.message ?? "Could not update signing mode")
            : "Could not update signing mode",
        );
      }
    },
    [documentId, isDraft, setSigningMode, signingMode, toast],
  );

  const modeTooltip =
    "Sequential: invitations go one at a time in order. Parallel: everyone receives their link at once.";

  return (
    <div className="border-b border-neutral-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-400">
          Signing workflow
        </span>
        <div
          className="inline-flex rounded-lg border border-neutral-200 bg-neutral-50 p-0.5 dark:border-zinc-700 dark:bg-zinc-950"
          role="group"
          aria-label="Signing mode"
          title={isDraft ? modeTooltip : "Signing mode locked once document is sent"}
        >
          <button
            type="button"
            disabled={!isDraft}
            onClick={() => void handleModeChange("sequential")}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
              signingMode === "sequential"
                ? "bg-white text-neutral-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-neutral-600 hover:text-neutral-900 disabled:opacity-60 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Sequential
          </button>
          <button
            type="button"
            disabled={!isDraft}
            onClick={() => void handleModeChange("parallel")}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
              signingMode === "parallel"
                ? "bg-white text-neutral-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-neutral-600 hover:text-neutral-900 disabled:opacity-60 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Parallel
          </button>
        </div>
        {!isDraft ? (
          <span className="text-[11px] text-neutral-500 dark:text-zinc-500" title="Signing mode locked once document is sent">
            Locked after send
          </span>
        ) : null}
      </div>

      {signingMode === "parallel" ? (
        <p className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
          All recipients sign in parallel — invitations go out together when you
          send.
        </p>
      ) : (
        <p className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
          Signers are invited one at a time in this order. Drag chips to reorder.
        </p>
      )}

      <div className="mt-3 overflow-x-auto pb-1">
        {signingMode === "parallel" ? (
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {sorted.map((r, index) => {
              const ci = colorIndexForRecipient(sorted, r._id);
              const dot = RECIPIENT_DOT_CLASSES[ci];
              return (
                <WorkflowChip
                  key={r._id}
                  orderNum={index + 1}
                  recipient={r}
                  dotClass={dot}
                  title={chipTooltip(r)}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {sorted.map((r, index) => {
              const ci = colorIndexForRecipient(sorted, r._id);
              const dot = RECIPIENT_DOT_CLASSES[ci];
              return (
                <div key={r._id} className="flex items-center gap-1">
                  {index > 0 ? (
                    <span
                      className="px-0.5 text-neutral-400 dark:text-zinc-500"
                      aria-hidden
                    >
                      →
                    </span>
                  ) : null}
                  <div
                    draggable={dragEnabled}
                    onDragStart={handleDragStart(index)}
                    onDragOver={handleDragOver}
                    onDrop={handleDrop(index)}
                    className={
                      dragEnabled ? "cursor-grab active:cursor-grabbing" : ""
                    }
                  >
                    <WorkflowChip
                      orderNum={index + 1}
                      recipient={r}
                      dotClass={dot}
                      title={chipTooltip(r)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function WorkflowChip({
  orderNum,
  recipient,
  dotClass,
  title,
}: {
  orderNum: number;
  recipient: RecipientDoc;
  dotClass: string;
  title: string;
}) {
  return (
    <div
      title={title}
      className="inline-flex max-w-[14rem] shrink-0 items-center gap-2 rounded-full border border-neutral-200 bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-neutral-100 dark:border-zinc-700 dark:bg-zinc-900 dark:ring-zinc-800"
    >
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-[11px] font-bold text-white dark:bg-zinc-700">
        {orderNum}
      </span>
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
        aria-hidden
      />
      <span className="min-w-0 truncate text-xs font-medium text-neutral-900 dark:text-zinc-100">
        {truncateName(recipient.name)}
      </span>
      <span className="shrink-0 text-sm" aria-hidden title={recipient.status}>
        {statusGlyph(recipient.status)}
      </span>
    </div>
  );
}
