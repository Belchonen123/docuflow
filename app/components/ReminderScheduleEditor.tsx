"use client";

import { useCallback, useMemo, useState } from "react";

export type ReminderScheduleValue = {
  enabled: boolean;
  intervals: number[];
  channel: "email" | "sms" | "both";
  stopAfterReminders: number;
};

export const DEFAULT_REMINDER_SCHEDULE_UI: ReminderScheduleValue = {
  enabled: true,
  intervals: [24, 72, 168],
  channel: "email",
  stopAfterReminders: 3,
};

export function resolveReminderScheduleForm(
  rs: ReminderScheduleValue | undefined | null,
): ReminderScheduleValue {
  if (!rs) return { ...DEFAULT_REMINDER_SCHEDULE_UI };
  return {
    enabled: rs.enabled,
    intervals:
      rs.intervals.length > 0 ? [...rs.intervals] : [...DEFAULT_REMINDER_SCHEDULE_UI.intervals],
    channel: rs.channel,
    stopAfterReminders: Math.max(1, rs.stopAfterReminders),
  };
}

type Row = { value: number; unit: "hours" | "days" };

function rowsFromIntervals(intervalsHours: number[]): Row[] {
  if (intervalsHours.length === 0) {
    return [{ value: 24, unit: "hours" }];
  }
  return intervalsHours.map((h) =>
    h % 24 === 0 && h >= 24 ? { value: h / 24, unit: "days" as const } : { value: h, unit: "hours" as const },
  );
}

function intervalsFromRows(rows: Row[]): number[] {
  return rows.map((row) => {
    const v = Math.max(1, Math.round(row.value));
    return row.unit === "days" ? v * 24 : v;
  });
}

function formatIntervalPhrase(hours: number): string {
  if (hours % 24 === 0 && hours >= 24) {
    const d = hours / 24;
    return `${d} day${d === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function previewSummary(intervals: number[], maxPerRecipient: number): string {
  if (!intervals.length) return "Add at least one interval.";
  const parts = intervals.map(formatIntervalPhrase);
  let list: string;
  if (parts.length === 1) list = parts[0]!;
  else if (parts.length === 2) list = `${parts[0]} and ${parts[1]}`;
  else list = `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;

  return `Reminders will be sent ${list} after the document is sent (UTC). Maximum ${maxPerRecipient} reminder${maxPerRecipient === 1 ? "" : "s"} per recipient.`;
}

export function ReminderScheduleEditor({
  value,
  onChange,
  disabled,
  smsConfigured,
}: {
  value: ReminderScheduleValue;
  onChange: (next: ReminderScheduleValue) => void;
  disabled?: boolean;
  smsConfigured: boolean;
}) {
  const [open, setOpen] = useState(false);

  const rows = useMemo(() => rowsFromIntervals(value.intervals), [value.intervals]);

  const emit = useCallback(
    (partial: Partial<ReminderScheduleValue>) => {
      onChange({ ...value, ...partial });
    },
    [onChange, value],
  );

  const updateRows = useCallback(
    (nextRows: Row[]) => {
      emit({ intervals: intervalsFromRows(nextRows) });
    },
    [emit],
  );

  const preview = useMemo(
    () => previewSummary(value.intervals, value.stopAfterReminders),
    [value.intervals, value.stopAfterReminders],
  );

  const smsBlocked = !smsConfigured;

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className="rounded-xl border border-neutral-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <summary className="cursor-pointer select-none list-none px-4 py-3 text-sm font-semibold text-neutral-900 marker:content-none dark:text-zinc-100 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <span className="text-neutral-400">▸</span>
          Automatic reminders
        </span>
      </summary>

      <div className="space-y-4 border-t border-neutral-100 px-4 pb-4 pt-2 dark:border-zinc-800">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-800 dark:text-zinc-200">
          <input
            type="checkbox"
            checked={value.enabled}
            disabled={disabled}
            onChange={(e) => emit({ enabled: e.target.checked })}
            className="rounded border-neutral-300 text-blue-600 focus:ring-blue-500 dark:border-zinc-600"
          />
          Send automatic reminders
        </label>

        <div className={value.enabled ? "" : "pointer-events-none opacity-50"}>
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
            Reminder intervals
          </p>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-500">
            Hours after the document is sent (UTC). Compare each reminder against send time.
          </p>
          <ul className="mt-2 space-y-2">
            {rows.map((row, idx) => (
              <li key={idx} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-neutral-600 dark:text-zinc-400">After</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  disabled={disabled}
                  value={row.value}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    const copy = [...rows];
                    copy[idx] = {
                      ...row,
                      value: Number.isFinite(n) ? n : 1,
                    };
                    updateRows(copy);
                  }}
                  className="w-20 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
                <select
                  disabled={disabled}
                  value={row.unit}
                  onChange={(e) => {
                    const unit = e.target.value === "days" ? "days" : "hours";
                    const copy = [...rows];
                    copy[idx] = { ...row, unit };
                    updateRows(copy);
                  }}
                  className="rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="hours">hours</option>
                  <option value="days">days</option>
                </select>
                <button
                  type="button"
                  disabled={disabled || rows.length <= 1}
                  onClick={() => updateRows(rows.filter((_, i) => i !== idx))}
                  className="text-xs font-medium text-red-600 hover:underline disabled:opacity-40 dark:text-red-400"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={disabled}
            onClick={() => updateRows([...rows, { value: 24, unit: "hours" }])}
            className="mt-2 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            + Add interval
          </button>

          <fieldset className="mt-4">
            <legend className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
              Channel
            </legend>
            <div className="mt-2 flex flex-col gap-2 text-sm text-neutral-800 dark:text-zinc-200">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="reminder-channel"
                  checked={value.channel === "email"}
                  disabled={disabled}
                  onChange={() => emit({ channel: "email" })}
                  className="text-blue-600"
                />
                Email
              </label>
              <label
                className={`flex cursor-pointer items-center gap-2 ${smsBlocked ? "opacity-50" : ""}`}
              >
                <input
                  type="radio"
                  name="reminder-channel"
                  checked={value.channel === "sms"}
                  disabled={disabled || smsBlocked}
                  onChange={() => emit({ channel: "sms" })}
                  className="text-blue-600"
                />
                SMS
                {smsBlocked ? (
                  <span className="text-xs text-neutral-500">(SMS not configured)</span>
                ) : null}
              </label>
              <label
                className={`flex cursor-pointer items-center gap-2 ${smsBlocked ? "opacity-50" : ""}`}
              >
                <input
                  type="radio"
                  name="reminder-channel"
                  checked={value.channel === "both"}
                  disabled={disabled || smsBlocked}
                  onChange={() => emit({ channel: "both" })}
                  className="text-blue-600"
                />
                Both email and SMS
                {smsBlocked ? (
                  <span className="text-xs text-neutral-500">(SMS not configured)</span>
                ) : null}
              </label>
            </div>
          </fieldset>

          <label className="mt-4 flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
              Stop after N reminders
            </span>
            <input
              type="number"
              min={1}
              step={1}
              disabled={disabled}
              value={value.stopAfterReminders}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                emit({
                  stopAfterReminders: Number.isFinite(n) ? Math.max(1, n) : 1,
                });
              }}
              className="max-w-[120px] rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-zinc-400">{preview}</p>
      </div>
    </details>
  );
}
