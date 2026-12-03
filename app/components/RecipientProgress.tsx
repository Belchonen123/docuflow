"use client";

import { formatRelativeTime } from "@/app/lib/time";
import type { Doc, Id } from "@/convex/_generated/dataModel";

function StatusGlyph({
  status,
}: {
  status: Doc<"recipients">["status"];
}) {
  switch (status) {
    case "signed":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 ring-2 ring-white">
          <svg
            className="h-5 w-5 text-emerald-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </span>
      );
    case "declined":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 ring-2 ring-white">
          <svg
            className="h-5 w-5 text-red-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" d="M8 8l8 8M16 8l-8 8" />
          </svg>
        </span>
      );
    case "viewed":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 ring-2 ring-white">
          <svg
            className="h-5 w-5 text-violet-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
            />
          </svg>
        </span>
      );
    case "notified":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 ring-2 ring-white">
          <svg
            className="h-5 w-5 text-blue-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
            />
          </svg>
        </span>
      );
    case "skipped":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 ring-2 ring-white">
          <span
            className="text-[13px] font-semibold leading-none text-neutral-500"
            title="Skipped"
          >
            —
          </span>
        </span>
      );
    case "pending":
    default:
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 ring-2 ring-white">
          <span className="h-2.5 w-2.5 rounded-full bg-neutral-400" />
        </span>
      );
  }
}

export function RecipientProgress({
  recipients,
  signingMode = "sequential",
  onResendPending,
  resendBusyId,
  onSendReminder,
  reminderBusyId,
  onToggleRecipientRemindersStopped,
  recipientReminderStopBusyId,
}: {
  recipients: Doc<"recipients">[];
  /** Parallel signing does not imply signer order in messaging. */
  signingMode?: "sequential" | "parallel";
  onResendPending?: (recipientId: Id<"recipients">) => void | Promise<void>;
  resendBusyId?: Id<"recipients"> | null;
  onSendReminder?: (recipientId: Id<"recipients">) => void | Promise<void>;
  reminderBusyId?: Id<"recipients"> | null;
  onToggleRecipientRemindersStopped?: (
    recipientId: Id<"recipients">,
    stopped: boolean,
  ) => void | Promise<void>;
  recipientReminderStopBusyId?: Id<"recipients"> | null;
}) {
  const sorted = [...recipients].sort((a, b) => a.order - b.order);
  const parallelMode = signingMode === "parallel";
  const signedCount = sorted.filter(
    (r) => r.status === "signed" || r.status === "skipped",
  ).length;

  const currentIdx = parallelMode
    ? -1
    : sorted.findIndex(
        (r) =>
          r.status !== "signed" &&
          r.status !== "declined" &&
          r.status !== "skipped",
      );

  return (
    <div>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
        Signers
      </h2>
      {parallelMode ? (
        <p className="mt-1 text-xs text-neutral-600">
          Parallel signing — {signedCount} of {sorted.length} signed (no fixed
          order).
        </p>
      ) : null}
      <ol className="relative mt-4 border-l border-neutral-200 pl-8">
        {sorted.map((r, i) => {
          const isCurrent = currentIdx >= 0 && i === currentIdx;
          const showResend =
            r.status === "pending" && typeof onResendPending === "function";
          const reminderEligible =
            r.status === "pending" ||
            r.status === "notified" ||
            r.status === "viewed";
          const showReminder =
            reminderEligible && typeof onSendReminder === "function";

          const showReminderControls =
            typeof onToggleRecipientRemindersStopped === "function";

          return (
            <li
              key={r._id}
              className={`relative pb-10 last:pb-2 ${isCurrent ? "rounded-r-lg ring-2 ring-blue-400/50 ring-offset-2 animate-pulse" : ""}`}
            >
              <div className="absolute -left-[21px] top-0 flex items-start">
                <StatusGlyph status={r.status} />
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-medium text-neutral-900">{r.name}</p>
                  <p className="text-sm text-neutral-600">{r.email}</p>
                  <p className="mt-1 text-xs capitalize text-neutral-500">
                    {r.status.replace(/_/g, " ")}
                    {r.signedAt != null
                      ? ` · signed ${formatRelativeTime(r.signedAt)}`
                      : null}
                  </p>
                  {showReminder ||
                  (showReminderControls && reminderEligible) ? (
                    <div className="mt-2 space-y-1 text-xs text-neutral-500">
                      {r.lastReminderAt != null ? (
                        <p>
                          Last reminder {formatRelativeTime(r.lastReminderAt)}
                        </p>
                      ) : null}
                      {showReminderControls && reminderEligible ? (
                        <button
                          type="button"
                          disabled={
                            recipientReminderStopBusyId === r._id
                          }
                          onClick={() =>
                            void onToggleRecipientRemindersStopped?.(
                              r._id,
                              !r.remindersStopped,
                            )
                          }
                          className="font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-2 hover:text-neutral-900 disabled:opacity-50 dark:text-zinc-300 dark:hover:text-zinc-100"
                        >
                          {recipientReminderStopBusyId === r._id
                            ? "Updating…"
                            : r.remindersStopped
                              ? "Resume reminders for this person"
                              : "Stop reminders for this person"}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-shrink-0 flex-wrap justify-end gap-2">
                  {showResend ? (
                    <button
                      type="button"
                      disabled={resendBusyId === r._id}
                      onClick={() => void onResendPending?.(r._id)}
                      className="mt-2 shrink-0 rounded-md border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 disabled:opacity-60 sm:mt-0"
                    >
                      {resendBusyId === r._id ? "Sending…" : `Resend to ${r.name.split(/\s+/)[0] ?? "recipient"}`}
                    </button>
                  ) : null}
                  {showReminder ? (
                    <button
                      type="button"
                      disabled={reminderBusyId === r._id}
                      onClick={() => void onSendReminder?.(r._id)}
                      className="mt-2 shrink-0 rounded-md border border-amber-200 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-60 sm:mt-0"
                    >
                      {reminderBusyId === r._id
                        ? "Sending…"
                        : "Send reminder now"}
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
