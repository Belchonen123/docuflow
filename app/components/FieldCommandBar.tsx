"use client";

import { useToast } from "@/app/components/ToastProvider";
import { cn } from "@/app/lib/cn";
import {
  DEFAULT_FIELD_SIZE_PCT,
  type SignatureFieldType,
} from "@/app/lib/fieldSizes";
import { useUndoStack } from "@/app/lib/undoStack";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation } from "convex/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type RecipientDoc = Doc<"recipients">;
type FieldDoc = Doc<"signatureFields">;
type DocumentDoc = Doc<"documents">;

const STORAGE_EXPANDED = "editor.fieldCommandBarExpanded";

const DEFAULT_RADIO_OPTIONS = [
  { label: "Option A", value: "a" },
  { label: "Option B", value: "b" },
];

export type ParsedFieldAction =
  | {
      type: "add_field";
      payload: {
        fieldType: SignatureFieldType;
        page: number;
        recipientId?: string;
        x: number;
        y: number;
        width: number;
        height: number;
        required: boolean;
        autoFillToday?: boolean;
      };
    }
  | { type: "delete_field"; payload: { fieldId: string } }
  | {
      type: "move_field";
      payload: {
        fieldId: string;
        page?: number;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
      };
    }
  | {
      type: "assign_recipient";
      payload: { fieldId: string; recipientId: string };
    };

function loadExpanded(): boolean {
  try {
    return localStorage.getItem(STORAGE_EXPANDED) === "1";
  } catch {
    return false;
  }
}

function persistExpanded(v: boolean): void {
  try {
    localStorage.setItem(STORAGE_EXPANDED, v ? "1" : "0");
  } catch {
    /* noop */
  }
}

function coerceActions(
  raw: Array<{
    type: ParsedFieldAction["type"];
    payload: Record<string, unknown>;
  }>,
): ParsedFieldAction[] {
  const out: ParsedFieldAction[] = [];
  for (const r of raw) {
    if (r.type === "add_field") {
      const p = r.payload;
      const ft = p.fieldType as SignatureFieldType | undefined;
      if (!ft) continue;
      const size = DEFAULT_FIELD_SIZE_PCT[ft];
      out.push({
        type: "add_field",
        payload: {
          fieldType: ft,
          page: typeof p.page === "number" ? p.page : 1,
          recipientId:
            typeof p.recipientId === "string" ? p.recipientId : undefined,
          x: typeof p.x === "number" ? p.x : 50,
          y: typeof p.y === "number" ? p.y : 45,
          width:
            typeof p.width === "number" ? p.width : size.width,
          height:
            typeof p.height === "number" ? p.height : size.height,
          required: typeof p.required === "boolean" ? p.required : true,
          autoFillToday:
            typeof p.autoFillToday === "boolean"
              ? p.autoFillToday
              : undefined,
        },
      });
    } else if (r.type === "delete_field") {
      const id = r.payload.fieldId;
      if (typeof id !== "string") continue;
      out.push({ type: "delete_field", payload: { fieldId: id } });
    } else if (r.type === "move_field") {
      const fieldId = r.payload.fieldId;
      if (typeof fieldId !== "string") continue;
      out.push({
        type: "move_field",
        payload: {
          fieldId,
          ...(typeof r.payload.page === "number"
            ? { page: r.payload.page }
            : {}),
          ...(typeof r.payload.x === "number" ? { x: r.payload.x } : {}),
          ...(typeof r.payload.y === "number" ? { y: r.payload.y } : {}),
          ...(typeof r.payload.width === "number"
            ? { width: r.payload.width }
            : {}),
          ...(typeof r.payload.height === "number"
            ? { height: r.payload.height }
            : {}),
        },
      });
    } else if (r.type === "assign_recipient") {
      const fieldId = r.payload.fieldId;
      const recipientId = r.payload.recipientId;
      if (typeof fieldId !== "string" || typeof recipientId !== "string") {
        continue;
      }
      out.push({
        type: "assign_recipient",
        payload: { fieldId, recipientId },
      });
    }
  }
  return out;
}

/** Build addField args from a stored field doc (undo after delete). */
function fieldToAddArgs(
  documentId: Id<"documents">,
  f: FieldDoc,
): Record<string, unknown> {
  return {
    documentId,
    recipientId: f.recipientId,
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
    ...(f.validation !== undefined ? { validation: f.validation } : {}),
    ...(f.condition !== undefined ? { condition: f.condition } : {}),
    ...(f.options !== undefined ? { options: f.options } : {}),
    ...(f.groupKey !== undefined ? { groupKey: f.groupKey } : {}),
    ...(f.formula !== undefined ? { formula: f.formula } : {}),
    ...(f.attachmentMaxMb !== undefined
      ? { attachmentMaxMb: f.attachmentMaxMb }
      : {}),
    ...(f.attachmentMimeAccept !== undefined
      ? { attachmentMimeAccept: f.attachmentMimeAccept }
      : {}),
    ...(f.payment !== undefined ? { payment: f.payment } : {}),
  };
}

type Props = {
  documentId: Id<"documents">;
  doc: DocumentDoc;
  recipients: RecipientDoc[];
  mergedFields: FieldDoc[];
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
};

export function FieldCommandBar({
  documentId,
  doc,
  recipients,
  mergedFields,
  expanded,
  onExpandedChange,
}: Props) {
  const toast = useToast();
  const parseCommand = useAction(api.aiFieldCommand.parseFieldCommand);
  const addFieldMut = useMutation(api.documents.addField);
  const removeFieldMut = useMutation(api.documents.removeField);
  const updateFieldMut = useMutation(api.documents.updateField);
  const { push: pushUndo, isApplyingHistoryRef } = useUndoStack();

  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [clarification, setClarification] = useState<string | null>(null);
  const [pendingDeletes, setPendingDeletes] = useState<{
    actions: ParsedFieldAction[];
    summary: string;
    targets: FieldDoc[];
  } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const sortedRecipients = useMemo(
    () => [...recipients].sort((a, b) => a.order - b.order),
    [recipients],
  );

  const firstName = sortedRecipients[0]?.name ?? "first signer";
  const pageCount = doc.pageCount ?? 1;

  const suggestions = useMemo(
    () => [
      `Add signature for ${firstName} on page ${Math.min(2, pageCount)}`,
      `Add a date field for everyone`,
      `Delete all unassigned fields`,
    ],
    [firstName, pageCount],
  );

  const canEdit = doc.status === "draft";

  useEffect(() => {
    if (expanded) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 220);
      return () => window.clearTimeout(t);
    }
  }, [expanded]);

  const closePanel = useCallback(() => {
    onExpandedChange(false);
  }, [onExpandedChange]);

  const runBatch = useCallback(
    async (actions: ParsedFieldAction[], summary: string) => {
      const prior = new Map<string, FieldDoc>(
        mergedFields.map((f) => [String(f._id), { ...f }]),
      );

      const undoChain: Array<() => Promise<void>> = [];

      const doOne = async (a: ParsedFieldAction) => {
        if (a.type === "add_field") {
          const p = a.payload;
          const rid =
            p.recipientId !== undefined
              ? (p.recipientId as Id<"recipients">)
              : undefined;
          const ft = p.fieldType;

          const args: Record<string, unknown> = {
            documentId,
            type: ft,
            page: p.page,
            x: p.x,
            y: p.y,
            width: p.width,
            height: p.height,
            required: p.required,
            ...(rid !== undefined ? { recipientId: rid } : {}),
            ...(ft === "date" && p.autoFillToday !== undefined
              ? { autoFillToday: p.autoFillToday }
              : {}),
          };
          if (ft === "radio" || ft === "dropdown") {
            args.options = DEFAULT_RADIO_OPTIONS;
            if (ft === "radio") {
              args.groupKey = `ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            }
          }

          const createdId = await addFieldMut(
            args as Parameters<typeof addFieldMut>[0],
          );

          const id = createdId as Id<"signatureFields">;
          undoChain.push(async () => {
            await removeFieldMut({ fieldId: id });
          });
          return;
        }

        if (a.type === "delete_field") {
          const fid = a.payload.fieldId as Id<"signatureFields">;
          const snap = prior.get(String(fid));
          if (!snap) {
            throw new Error(`Field ${String(fid)} not found`);
          }
          await removeFieldMut({ fieldId: fid });
          undoChain.push(async () => {
            await addFieldMut(
              fieldToAddArgs(documentId, snap) as Parameters<
                typeof addFieldMut
              >[0],
            );
          });
          prior.delete(String(fid));
          return;
        }

        if (a.type === "move_field") {
          const fid = a.payload.fieldId as Id<"signatureFields">;
          const prev = prior.get(String(fid));
          if (!prev) throw new Error(`Field ${String(fid)} not found`);
          const patch: Record<string, unknown> = { fieldId: fid };
          if (a.payload.page !== undefined) patch.page = a.payload.page;
          if (a.payload.x !== undefined) patch.x = a.payload.x;
          if (a.payload.y !== undefined) patch.y = a.payload.y;
          if (a.payload.width !== undefined) patch.width = a.payload.width;
          if (a.payload.height !== undefined) patch.height = a.payload.height;

          await updateFieldMut(patch as Parameters<typeof updateFieldMut>[0]);

          undoChain.push(async () => {
            await updateFieldMut({
              fieldId: fid,
              page: prev.page,
              x: prev.x,
              y: prev.y,
              width: prev.width,
              height: prev.height,
            });
          });

          const next = { ...prev };
          if (a.payload.page !== undefined) next.page = a.payload.page;
          if (a.payload.x !== undefined) next.x = a.payload.x;
          if (a.payload.y !== undefined) next.y = a.payload.y;
          if (a.payload.width !== undefined) next.width = a.payload.width;
          if (a.payload.height !== undefined) next.height = a.payload.height;
          prior.set(String(fid), next);
          return;
        }

        if (a.type === "assign_recipient") {
          const fid = a.payload.fieldId as Id<"signatureFields">;
          const rid = a.payload.recipientId as Id<"recipients">;
          const prev = prior.get(String(fid));
          if (!prev) throw new Error(`Field ${String(fid)} not found`);
          const prevR = prev.recipientId;
          await updateFieldMut({
            fieldId: fid,
            recipientId: rid,
          });
          undoChain.push(async () => {
            await updateFieldMut({
              fieldId: fid,
              recipientId: prevR === undefined ? null : prevR,
            });
          });
          prior.set(String(fid), {
            ...prev,
            recipientId: rid,
          });
        }
      };

      if (isApplyingHistoryRef.current) {
        for (const act of actions) await doOne(act);
        toast.success(`Done — ${summary}`);
        return;
      }

      await pushUndo({
        label: `AI command`,
        do: async () => {
          for (const act of actions) {
            await doOne(act);
          }
        },
        undo: async () => {
          for (const u of [...undoChain].reverse()) {
            await u();
          }
        },
      });

      toast.success(`Done — ${summary}`);
    },
    [
      addFieldMut,
      documentId,
      mergedFields,
      isApplyingHistoryRef,
      pushUndo,
      removeFieldMut,
      toast,
      updateFieldMut,
    ],
  );

  const submit = useCallback(async () => {
    if (!canEdit || thinking) return;
    const cmd = input.trim();
    if (!cmd.length) return;

    setClarification(null);
    setThinking(true);
    try {
      const result = await parseCommand({
        documentId,
        command: cmd,
      });

      const actions = coerceActions(
        result.actions as Array<{
          type: ParsedFieldAction["type"];
          payload: Record<string, unknown>;
        }>,
      );

      if (actions.length === 0) {
        setClarification(result.summary);
        return;
      }

      const deleteTargets = actions
        .filter((a): a is ParsedFieldAction & { type: "delete_field" } =>
          a.type === "delete_field",
        )
        .map((a) => mergedFields.find((f) => String(f._id) === a.payload.fieldId))
        .filter((f): f is FieldDoc => f !== undefined);

      const hasDelete = actions.some((a) => a.type === "delete_field");
      if (hasDelete) {
        setPendingDeletes({
          actions,
          summary: result.summary,
          targets: deleteTargets,
        });
        return;
      }

      await runBatch(actions, result.summary);
      setInput("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Command failed");
    } finally {
      setThinking(false);
    }
  }, [
    canEdit,
    thinking,
    input,
    parseCommand,
    documentId,
    mergedFields,
    runBatch,
    toast,
  ]);

  const confirmDeletes = useCallback(async () => {
    if (!pendingDeletes) return;
    setThinking(true);
    try {
      await runBatch(pendingDeletes.actions, pendingDeletes.summary);
      setInput("");
      setPendingDeletes(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Command failed");
    } finally {
      setThinking(false);
    }
  }, [pendingDeletes, runBatch, toast]);

  if (!canEdit) return null;

  const panelBody = (
    <div className="flex flex-col gap-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 lg:px-6 lg:pb-3">
      <div className="flex gap-2 lg:items-center">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="Tell the editor what to do…"
          disabled={thinking}
          className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm outline-none ring-brand-500/30 placeholder:text-neutral-400 focus:border-brand-500 focus:ring-2 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          aria-label="AI field command"
        />
        <button
          type="button"
          disabled={thinking || input.trim().length === 0}
          onClick={() => void submit()}
          className="shrink-0 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-500 dark:hover:bg-brand-600"
        >
          {thinking ? (
            <span className="inline-flex items-center gap-2">
              <span
                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                aria-hidden
              />
              Thinking…
            </span>
          ) : (
            "Run"
          )}
        </button>
      </div>

      {!thinking && input.trim().length === 0 ? (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setInput(s)}
              className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}

      {clarification ? (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <p>{clarification}</p>
          <button
            type="button"
            className="mt-2 text-xs font-semibold text-amber-900 underline dark:text-amber-50"
            onClick={() => setClarification(null)}
          >
            Got it
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      {pendingDeletes ? (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4 dark:bg-black/60"
          onClick={() => setPendingDeletes(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="del-cmd-title"
            className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="del-cmd-title"
              className="text-lg font-semibold text-neutral-900 dark:text-zinc-100"
            >
              Delete fields?
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
              This command will remove{" "}
              {pendingDeletes.targets.length === 0
                ? "fields returned by the assistant."
                : `${pendingDeletes.targets.length} field(s):`}
            </p>
            {pendingDeletes.targets.length > 0 ? (
              <ul className="mt-3 max-h-40 list-inside list-disc overflow-y-auto text-sm text-neutral-800 dark:text-zinc-200">
                {pendingDeletes.targets.map((f) => (
                  <li key={f._id}>
                    {f.type} on page {f.page}
                    {f.recipientId ? ` · assigned` : " · unassigned"}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                onClick={() => setPendingDeletes(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={thinking}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                onClick={() => void confirmDeletes()}
              >
                Delete and continue
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          "fixed inset-0 z-[130] flex flex-col bg-white transition-transform duration-200 dark:bg-zinc-950 lg:hidden",
          expanded ? "translate-y-0" : "pointer-events-none translate-y-full",
        )}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-zinc-800">
          <p className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
            AI field command
          </p>
          <button
            type="button"
            className="rounded-lg px-3 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            onClick={closePanel}
          >
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{panelBody}</div>
      </div>

      <div
        className={cn(
          "pointer-events-none fixed inset-x-0 bottom-0 z-[35] hidden lg:block",
          expanded ? "" : "pointer-events-none opacity-0",
        )}
      >
        <div className="pointer-events-auto mx-auto max-w-5xl border-t border-neutral-200 bg-white/95 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/95">
          {panelBody}
        </div>
      </div>
    </>
  );
}

export function useFieldCommandBarExpanded(): [
  boolean,
  (v: boolean) => void,
] {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(loadExpanded());
  }, []);

  const set = useCallback((v: boolean) => {
    setExpanded(v);
    persistExpanded(v);
  }, []);

  return [expanded, set];
}
