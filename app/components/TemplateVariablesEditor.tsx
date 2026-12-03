"use client";

import { Button } from "@/app/components/ui/Button";
import {
  labelToVariableKey,
  type TemplateVariableSpec,
} from "@/app/lib/variableSubstitution";
import { useCallback } from "react";

export type TemplateVariableDraft = TemplateVariableSpec;

type Props = {
  variables: TemplateVariableDraft[];
  onChange: (next: TemplateVariableDraft[]) => void;
  disabled?: boolean;
};

const SELECT_FALLBACK = ["California", "New York", "Texas"];

export function TemplateVariablesEditor({
  variables,
  onChange,
  disabled,
}: Props) {
  const move = useCallback(
    (index: number, dir: -1 | 1) => {
      const j = index + dir;
      if (j < 0 || j >= variables.length) return;
      const next = [...variables];
      const tmp = next[index]!;
      next[index] = next[j]!;
      next[j] = tmp;
      onChange(next);
    },
    [variables, onChange],
  );

  const patchRow = (index: number, patch: Partial<TemplateVariableDraft>) => {
    const next = [...variables];
    const prev = next[index]!;
    next[index] = {
      ...prev,
      ...patch,
      ...(prev.aiSuggested === true ? { aiSuggested: false } : {}),
    };
    onChange(next);
  };

  const addRow = () => {
    onChange([
      ...variables,
      {
        key: `variable_${variables.length + 1}`,
        label: "New variable",
        type: "text",
        required: false,
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-neutral-800 dark:text-zinc-200">
          Variables
        </p>
        <Button type="button" variant="secondary" disabled={disabled} onClick={addRow}>
          Add variable
        </Button>
      </div>
      <p className="text-xs text-neutral-500 dark:text-zinc-500">
        Use{" "}
        <code className="rounded bg-neutral-100 px-1 dark:bg-zinc-800">
          {"{{your_key}}"}
        </code>{" "}
        in the template name or text field defaults.
      </p>

      {variables.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-200 px-4 py-6 text-center text-sm text-neutral-500 dark:border-zinc-700 dark:text-zinc-400">
          No variables yet.
        </p>
      ) : (
        <ul className="space-y-4">
          {variables.map((row, i) => (
            <li
              key={`${row.key}-${i}`}
              className="rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-zinc-700 dark:bg-zinc-900/40"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 pb-3 dark:border-zinc-800">
                <span className="text-xs font-semibold text-neutral-500 dark:text-zinc-500">
                  #{i + 1}
                </span>
                {row.aiSuggested ? (
                  <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-800 dark:bg-violet-950/80 dark:text-violet-200">
                    Suggested by AI
                  </span>
                ) : null}
                <button
                  type="button"
                  disabled={disabled || i === 0}
                  onClick={() => move(i, -1)}
                  className="rounded border border-neutral-200 px-2 py-0.5 text-xs disabled:opacity-40 dark:border-zinc-600"
                >
                  Up
                </button>
                <button
                  type="button"
                  disabled={disabled || i === variables.length - 1}
                  onClick={() => move(i, 1)}
                  className="rounded border border-neutral-200 px-2 py-0.5 text-xs disabled:opacity-40 dark:border-zinc-600"
                >
                  Down
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    onChange(variables.filter((_, idx) => idx !== i))
                  }
                  className="ml-auto text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  Remove
                </button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Label *
                  <input
                    value={row.label}
                    disabled={disabled}
                    onChange={(e) => {
                      const label = e.target.value;
                      patchRow(i, {
                        label,
                        key: labelToVariableKey(label),
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Key *
                  <input
                    value={row.key}
                    disabled={disabled}
                    onChange={(e) =>
                      patchRow(i, {
                        key: e.target.value
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9_]/g, "_"),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 font-mono text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Type
                  <select
                    value={row.type}
                    disabled={disabled}
                    onChange={(e) => {
                      const t = e.target.value as TemplateVariableDraft["type"];
                      patchRow(i, {
                        type: t,
                        options:
                          t === "select"
                            ? row.options?.length
                              ? row.options
                              : SELECT_FALLBACK
                            : undefined,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="date">Date</option>
                    <option value="currency">Currency (USD)</option>
                    <option value="select">Select</option>
                  </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 pt-6 text-sm text-neutral-800 dark:text-zinc-200">
                  <input
                    type="checkbox"
                    checked={row.required}
                    disabled={disabled}
                    onChange={(e) =>
                      patchRow(i, { required: e.target.checked })
                    }
                  />
                  Required
                </label>
              </div>
              <label className="mt-3 block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                Default hint (optional)
                <input
                  value={row.defaultValue ?? ""}
                  disabled={disabled}
                  onChange={(e) =>
                    patchRow(i, { defaultValue: e.target.value || undefined })
                  }
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>
              <label className="mt-3 block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                Description (optional)
                <textarea
                  value={row.description ?? ""}
                  disabled={disabled}
                  rows={2}
                  onChange={(e) =>
                    patchRow(i, { description: e.target.value || undefined })
                  }
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>
              {row.type === "select" ? (
                <label className="mt-3 block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  Options (one per line)
                  <textarea
                    value={(row.options ?? []).join("\n")}
                    disabled={disabled}
                    rows={4}
                    onChange={(e) =>
                      patchRow(i, {
                        options: e.target.value
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 font-mono text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </label>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
