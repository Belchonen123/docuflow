"use client";

import {
  RECIPIENT_DOT_CLASSES,
  colorIndexForRecipient,
} from "@/app/lib/recipientColors";
import type { Doc, Id } from "@/convex/_generated/dataModel";

type RecipientDoc = Doc<"recipients">;

type Props = {
  recipients: RecipientDoc[];
  selectedRecipientId: Id<"recipients"> | null;
  onSelectRecipient: (id: Id<"recipients"> | null) => void;
  recipientFieldCounts?: Record<string, number>;
  unassignedFieldCount?: number;
  /** Snap-to-grid overlay on PDF pages */
  gridEnabled?: boolean;
  onToggleGrid?: () => void;
  /** Opens keyboard shortcuts cheatsheet */
  onOpenShortcuts?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  undoTooltip?: string;
  redoTooltip?: string;
  undoDisabled?: boolean;
  redoDisabled?: boolean;
  disabled?: boolean;
  /** Mobile-only: opens AI rewrite fullscreen drawer */
  onMobileOpenAiRewrite?: () => void;
  /** Natural-language field commands (creator). */
  fieldCommandToggleVisible?: boolean;
  fieldCommandExpanded?: boolean;
  onToggleFieldCommand?: () => void;
  /** Toggle clause-risk highlights on the PDF (creator analysis). */
  showRiskOverlays?: boolean;
  onToggleRiskOverlays?: () => void;
  riskOverlayToggleVisible?: boolean;
  showRedlineOverlays?: boolean;
  onToggleRedlineOverlays?: () => void;
  redlineOverlayToggleVisible?: boolean;
};

export function FieldToolbar({
  recipients,
  selectedRecipientId,
  onSelectRecipient,
  recipientFieldCounts,
  unassignedFieldCount = 0,
  gridEnabled,
  onToggleGrid,
  onOpenShortcuts,
  onUndo,
  onRedo,
  undoTooltip,
  redoTooltip,
  undoDisabled,
  redoDisabled,
  disabled,
  onMobileOpenAiRewrite,
  fieldCommandToggleVisible,
  fieldCommandExpanded,
  onToggleFieldCommand,
  showRiskOverlays,
  onToggleRiskOverlays,
  riskOverlayToggleVisible,
  showRedlineOverlays,
  onToggleRedlineOverlays,
  redlineOverlayToggleVisible,
}: Props) {
  const showHistory = onUndo !== undefined && onRedo !== undefined;

  return (
    <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-neutral-200 bg-white px-2 py-2 lg:z-auto lg:flex-row lg:flex-wrap lg:items-center lg:gap-4 lg:px-4 lg:py-3">
      <div className="flex min-w-0 flex-col gap-1.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-2">
        <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-neutral-500">
          Who fills this out?
        </span>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 lg:mx-0 lg:flex-wrap lg:gap-2 lg:overflow-visible lg:pb-0">
          <button
            type="button"
            disabled={disabled}
            title="Place fields without choosing a signer yet"
            onClick={() => onSelectRecipient(null)}
            className={`flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors touch-manipulation lg:min-h-0 lg:py-1.5 ${
              selectedRecipientId === null
                ? "border-neutral-900 bg-neutral-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-500"
            } disabled:opacity-50`}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-current bg-transparent" />
            <span className="max-w-[8rem] truncate">No one yet</span>
            {unassignedFieldCount > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  selectedRecipientId === null
                    ? "bg-white/20 text-current"
                    : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
                }`}
              >
                {unassignedFieldCount}
              </span>
            ) : null}
          </button>
          {recipients.map((r) => {
            const idx = colorIndexForRecipient(recipients, r._id);
            const dot = RECIPIENT_DOT_CLASSES[idx];
            const active = selectedRecipientId === r._id;
            const count = recipientFieldCounts?.[r._id as string] ?? 0;
            return (
              <button
                key={r._id}
                type="button"
                disabled={disabled}
                title={r.email}
                onClick={() => onSelectRecipient(r._id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors touch-manipulation lg:min-h-0 lg:py-1.5 ${
                  active
                    ? "border-blue-600 bg-blue-50 text-blue-900"
                    : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-400"
                } disabled:opacity-50`}
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
                <span className="max-w-[12rem] truncate">{r.name}</span>
                {count > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      active
                        ? "bg-blue-100 text-blue-900"
                        : "bg-neutral-100 text-neutral-700 dark:bg-zinc-800 dark:text-zinc-200"
                    }`}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {recipients.length === 0 ? (
          <span className="text-sm text-neutral-500 lg:hidden">
            Fields placed now can be assigned later.
          </span>
        ) : null}
        {recipients.length === 0 ? (
          <span className="hidden text-sm text-neutral-500 lg:inline">
            Add people when you are ready to choose who fills fields.
          </span>
        ) : null}
      </div>

      {(showHistory ||
        onToggleGrid !== undefined ||
        onOpenShortcuts !== undefined ||
        onMobileOpenAiRewrite !== undefined ||
        (fieldCommandToggleVisible &&
          onToggleFieldCommand !== undefined) ||
        (riskOverlayToggleVisible &&
          showRiskOverlays !== undefined &&
          onToggleRiskOverlays !== undefined) ||
        (redlineOverlayToggleVisible &&
          showRedlineOverlays !== undefined &&
          onToggleRedlineOverlays !== undefined)) ? (
        <div className="-mx-1 flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-neutral-200 px-1 pt-2 lg:mx-0 lg:gap-2 lg:overflow-visible lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          {showHistory ? (
            <>
              <button
                type="button"
                disabled={undoDisabled === true}
                aria-label={undoTooltip ?? "Undo"}
                title={undoTooltip ?? "Undo"}
                onClick={() => onUndo?.()}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-neutral-200 bg-white p-2 text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50 touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 disabled:opacity-50"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="h-5 w-5"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 15 4 9m0 0 5-6M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"
                  />
                </svg>
              </button>
              <button
                type="button"
                disabled={redoDisabled === true}
                aria-label={redoTooltip ?? "Redo"}
                title={redoTooltip ?? "Redo"}
                onClick={() => onRedo?.()}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-neutral-200 bg-white p-2 text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50 touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 disabled:opacity-50"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="h-5 w-5"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m15 15 5-6m0 0-5-6m5 6H9.5A5.5 5.5 0 0 0 4 14.5v0a5.5 5.5 0 0 0 5.5 5.5H13"
                  />
                </svg>
              </button>
            </>
          ) : null}
          {fieldCommandToggleVisible && onToggleFieldCommand !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={
                fieldCommandExpanded
                  ? "Hide AI field command bar"
                  : "Show AI field command bar"
              }
              aria-pressed={fieldCommandExpanded === true}
              title="Describe field changes in plain language"
              onClick={() => onToggleFieldCommand()}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2 transition-colors touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 ${
                fieldCommandExpanded
                  ? "border-violet-600 bg-violet-50 text-violet-900 dark:border-violet-500 dark:bg-violet-950/50 dark:text-violet-100"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              } disabled:opacity-50`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-5 w-5"
                aria-hidden
              >
                <path
                  fillRule="evenodd"
                  d="M9 4.5a.75.75 0 01.721.545l2.846 10.634a.75.75 0 01-1.442.39L9 15.904l-.813 2.846a.75.75 0 01-1.442-.39l2.846-10.634A.75.75 0 019 4.5zm8.38 2.804a.75.75 0 01.387.993l-1.036 2.598 2.598 1.036a.75.75 0 01-.38 1.443l-2.598-1.036-1.036 2.598a.75.75 0 01-1.388 0l-1.036-2.598-2.598 1.036a.75.75 0 01-.38-1.443l2.598-1.036-1.036-2.598a.75.75 0 01.993-.387l2.598 1.036 1.036-2.598a.75.75 0 011.001-.387z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          ) : null}
          {riskOverlayToggleVisible &&
          showRiskOverlays !== undefined &&
          onToggleRiskOverlays !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={
                showRiskOverlays ? "Hide clause risk highlights" : "Show clause risk highlights"
              }
              aria-pressed={showRiskOverlays === true}
              title="Show clause risk highlights on the PDF"
              onClick={() => onToggleRiskOverlays()}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2 transition-colors touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 ${
                showRiskOverlays
                  ? "border-rose-600 bg-rose-50 text-rose-900"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:bg-neutral-50"
              } disabled:opacity-50`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                className="h-5 w-5"
                aria-hidden
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </button>
          ) : null}
          {redlineOverlayToggleVisible &&
          showRedlineOverlays !== undefined &&
          onToggleRedlineOverlays !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={
                showRedlineOverlays ? "Hide AI redline highlights" : "Show AI redline highlights"
              }
              aria-pressed={showRedlineOverlays === true}
              title="AI redline highlights on the PDF"
              onClick={() => onToggleRedlineOverlays()}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2 transition-colors touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 ${
                showRedlineOverlays
                  ? "border-fuchsia-600 bg-fuchsia-50 text-fuchsia-900"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:bg-neutral-50"
              } disabled:opacity-50`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                className="h-5 w-5"
                aria-hidden
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 6h16M4 12h10M4 18h16"
                />
                <path strokeLinecap="round" d="M17 9l3 3-3 3" />
              </svg>
            </button>
          ) : null}
          {onToggleGrid !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={gridEnabled ? "Hide alignment grid" : "Show alignment grid"}
              aria-pressed={gridEnabled === true}
              title="Snap fields to a 5% grid when placing or dragging"
              onClick={() => onToggleGrid()}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2 transition-colors touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 ${
                gridEnabled
                  ? "border-blue-600 bg-blue-50 text-blue-800"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:bg-neutral-50"
              } disabled:opacity-50`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                className="h-5 w-5"
                aria-hidden
              >
                <path d="M4 4h16v16H4V4z" />
                <path d="M4 12h16M12 4v16" strokeDasharray="2 3" />
                <path d="M8 4v16M16 4v16M4 8h16M4 16h16" strokeOpacity="0.35" />
              </svg>
            </button>
          ) : null}
          {onOpenShortcuts !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={() => onOpenShortcuts()}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-neutral-200 bg-white p-2 text-base font-semibold leading-none text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50 touch-manipulation lg:min-h-0 lg:min-w-0 lg:p-1.5 lg:text-sm disabled:opacity-50"
            >
              ?
            </button>
          ) : null}
          {onMobileOpenAiRewrite !== undefined ? (
            <button
              type="button"
              disabled={disabled}
              aria-label="AI clause rewrite"
              title="AI clause rewrite"
              onClick={() => onMobileOpenAiRewrite()}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-brand-200 bg-brand-50 px-2 py-2 text-xs font-bold leading-none text-brand-900 transition-colors hover:bg-brand-100 touch-manipulation lg:hidden lg:min-h-0 lg:min-w-0 lg:p-1.5 disabled:opacity-50"
            >
              AI
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
