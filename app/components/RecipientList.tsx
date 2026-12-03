"use client";

import { RecipientVerificationModal } from "@/app/components/RecipientVerificationModal";
import { useToast } from "@/app/components/ToastProvider";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  RECIPIENT_DOT_CLASSES,
  colorIndexForRecipient,
} from "@/app/lib/recipientColors";
import { generateAccessToken } from "@/app/lib/token";
import { useUndoStack } from "@/app/lib/undoStack";
import { useMutation } from "convex/react";
import { useCallback, useMemo, useState } from "react";

const DRAG_TYPE = "application/x-recipient-index";

type RecipientDoc = Doc<"recipients">;
type FieldDoc = Doc<"signatureFields">;

type Props = {
  documentId: Id<"documents">;
  recipients: RecipientDoc[];
  signatureFields: FieldDoc[];
  selectedRecipientId?: Id<"recipients"> | null;
  onSelectRecipient?: (id: Id<"recipients">) => void;
  /** When parallel, drag-to-reorder is disabled (order is display-only). */
  signingMode?: "sequential" | "parallel";
};

export function RecipientList({
  documentId,
  recipients,
  signatureFields,
  selectedRecipientId,
  onSelectRecipient,
  signingMode = "sequential",
}: Props) {
  const toast = useToast();
  const { push: pushUndo } = useUndoStack();
  const [verificationRecipient, setVerificationRecipient] =
    useState<RecipientDoc | null>(null);
  const reorderRecipients = useMutation(api.documents.reorderRecipients);
  const removeRecipient = useMutation(api.documents.removeRecipient);
  const addRecipient = useMutation(api.documents.addRecipient);
  const addField = useMutation(api.documents.addField);

  const sorted = useMemo(() => {
    const rows = [...recipients].sort((a, b) => a.order - b.order);
    return rows;
  }, [recipients]);

  const dragEnabled = signingMode === "sequential";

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

  const handleDragStart = useCallback(
    (index: number) => {
      return (e: React.DragEvent) => {
        if (!dragEnabled) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(DRAG_TYPE, String(index));
      };
    },
    [dragEnabled],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!dragEnabled) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    [dragEnabled],
  );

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

  const handleRemove = useCallback(
    async (recipient: RecipientDoc) => {
      const victimFields = signatureFields.filter(
        (f) => f.recipientId === recipient._id,
      );
      const orderedIdsBefore = sorted.map((r) => r._id);
      try {
        await pushUndo({
          label: "Remove recipient",
          do: async () => {
            await removeRecipient({ recipientId: recipient._id });
          },
          undo: async () => {
            const token =
              recipient.status !== "pending"
                ? generateAccessToken()
                : recipient.accessToken;
            const vm = recipient.verificationMethod ?? "none";
            const baseArgs = {
              documentId,
              name: recipient.name,
              email: recipient.email,
              phone: recipient.phone,
              accessToken: token,
            };
            const verificationArgs =
              vm === "sms"
                ? {
                    ...baseArgs,
                    verificationMethod: "sms" as const,
                  }
                : vm === "kba" &&
                    recipient.verificationKbaQuestion &&
                    recipient.verificationKbaAnswerHash
                  ? {
                      ...baseArgs,
                      verificationMethod: "kba" as const,
                      verificationKbaQuestion: recipient.verificationKbaQuestion,
                      verificationKbaAnswerHash:
                        recipient.verificationKbaAnswerHash,
                    }
                  : baseArgs;
            const newId = await addRecipient(verificationArgs);
            await reorderRecipients({
              documentId,
              orderedIds: orderedIdsBefore.map((id) =>
                id === recipient._id ? newId : id,
              ),
            });
            for (const f of victimFields) {
              await addField({
                documentId,
                recipientId: newId,
                type: f.type,
                page: f.page,
                x: f.x,
                y: f.y,
                width: f.width,
                height: f.height,
                required: f.required,
                ...(f.type === "date" && f.autoFillToday !== undefined
                  ? { autoFillToday: f.autoFillToday }
                  : {}),
              });
            }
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
    [
      addField,
      addRecipient,
      documentId,
      pushUndo,
      removeRecipient,
      reorderRecipients,
      signatureFields,
      sorted,
      toast,
    ],
  );

  return (
    <>
      <ul className="space-y-2">
        {sorted.map((recipient, index) => {
          const assignedFields = signatureFields.filter(
            (f) => f.recipientId === recipient._id,
          );
          const requiredFields = assignedFields.filter((f) => f.required);
          const needsRequiredField = requiredFields.length === 0;
          const active = selectedRecipientId === recipient._id;
          return (
        <li
          key={recipient._id}
          draggable={dragEnabled}
          onDragStart={handleDragStart(index)}
          onDragOver={handleDragOver}
          onDrop={handleDrop(index)}
          className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 shadow-sm transition-colors ${
            active
              ? "border-blue-500 bg-blue-50/80 ring-1 ring-blue-200"
              : "border-neutral-200 bg-white"
          }`}
        >
          <span
            className={`mt-1 touch-none select-none text-neutral-400 ${
              dragEnabled
                ? "cursor-grab active:cursor-grabbing"
                : "cursor-default opacity-50"
            }`}
            aria-label={dragEnabled ? "Drag to reorder" : "Order (parallel signing)"}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden
            >
              <path d="M8 6h2v2H8V6zm4 0h2v2h-2V6zm4 0h2v2h-2V6zM8 11h2v2H8v-2zm4 0h2v2h-2v-2zm4 0h2v2h-2v-2zM8 16h2v2H8v-2zm4 0h2v2h-2v-2zm4 0h2v2h-2v-2z" />
            </svg>
          </span>
          <span
            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${RECIPIENT_DOT_CLASSES[colorIndexForRecipient(sorted, recipient._id)]}`}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1.5">
              {(recipient.verificationMethod === "sms" ||
                recipient.verificationMethod === "kba") && (
                <span
                  className="mt-0.5 shrink-0 text-amber-600"
                  title="Identity verification required"
                  aria-label="Identity verification required"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                    aria-hidden
                  >
                    <path
                      fillRule="evenodd"
                      d="M10 1a4.5 4.5 0 00-4.5 4.5v2.333a2 2 0 00-2 2V15a2 2 0 002 2h9a2 2 0 002-2v-5.167a2 2 0 00-2-2V5.5A4.5 4.5 0 0010 1zm-2.5 6.833V5.5a2.5 2.5 0 015 0v2.333h-5z"
                      clipRule="evenodd"
                    />
                  </svg>
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <p className="truncate font-medium text-neutral-900">
                    {recipient.name}
                  </p>
                  {needsRequiredField ? (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                      Needs field
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                      Ready
                    </span>
                  )}
                </div>
                <p className="truncate text-sm text-neutral-600">
                  {recipient.email}
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  {assignedFields.length} field{assignedFields.length === 1 ? "" : "s"}
                  {" "}assigned, {requiredFields.length} required
                </p>
              </div>
            </div>
          </div>
          {onSelectRecipient ? (
            <button
              type="button"
              onClick={() => onSelectRecipient(recipient._id)}
              className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${
                active
                  ? "bg-blue-600 text-white"
                  : "border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"
              }`}
            >
              {active ? "Filling next" : "Fill next"}
            </button>
          ) : null}
          <details className="relative shrink-0">
            <summary className="cursor-pointer list-none rounded px-2 py-1 text-lg leading-none text-neutral-500 hover:bg-neutral-100 [&::-webkit-details-marker]:hidden">
              ···
            </summary>
            <div className="absolute right-0 z-20 mt-1 min-w-[11rem] rounded-lg border border-neutral-200 bg-white py-1 text-left text-sm shadow-md">
              <button
                type="button"
                className="block w-full px-3 py-2 text-left hover:bg-neutral-50"
                onClick={() => setVerificationRecipient(recipient)}
              >
                Verification settings…
              </button>
            </div>
          </details>
          <button
            type="button"
            onClick={() => void handleRemove(recipient)}
            className="shrink-0 rounded px-2 py-1 text-xs font-medium text-neutral-500 hover:bg-red-50 hover:text-red-700"
          >
            Delete
          </button>
        </li>
          );
        })}
      </ul>
      <RecipientVerificationModal
        recipient={verificationRecipient}
        open={verificationRecipient !== null}
        onClose={() => setVerificationRecipient(null)}
      />
    </>
  );
}
