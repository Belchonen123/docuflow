"use client";

import { PDFViewer } from "@/app/components/PdfViewer.lazy";
import {
  TemplateVariablesEditor,
  type TemplateVariableDraft,
} from "@/app/components/TemplateVariablesEditor";
import { RoutingRulesEditor } from "@/app/components/RoutingRulesEditor";
import {
  ReminderScheduleEditor,
  resolveReminderScheduleForm,
  DEFAULT_REMINDER_SCHEDULE_UI,
  type ReminderScheduleValue,
} from "@/app/components/ReminderScheduleEditor";
import { Button } from "@/app/components/ui/Button";
import { useToast } from "@/app/components/ToastProvider";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type FieldDef = Doc<"templates">["fieldDefinitions"][number];

const FIELD_TYPES = [
  "signature",
  "initial",
  "date",
  "text",
  "checkbox",
  "radio",
  "dropdown",
  "attachment",
  "formula",
  "payment",
] as const;

export default function TemplateEditPage() {
  const params = useParams();
  const toast = useToast();
  const raw = params.templateId;
  const templateId =
    typeof raw === "string" ? (raw as Id<"templates">) : null;

  const data = useQuery(
    api.templates.getTemplate,
    templateId ? { templateId } : "skip",
  );

  const smsConfigured = useQuery(api.reminders.isSmsConfigured) ?? false;

  const updateTemplate = useMutation(api.templates.updateTemplate);

  const [name, setName] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [fields, setFields] = useState<FieldDef[]>([]);
  const [variables, setVariables] = useState<TemplateVariableDraft[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [reminderSchedule, setReminderSchedule] =
    useState<ReminderScheduleValue>(DEFAULT_REMINDER_SCHEDULE_UI);

  useEffect(() => {
    if (!data) return;
    setName(data.name);
    setRoles([...data.roles]);
    setFields(data.fieldDefinitions.map((f) => ({ ...f })));
    setVariables((data.variables ?? []) as TemplateVariableDraft[]);
    setReminderSchedule(resolveReminderScheduleForm(data.reminderSchedule));
    setSelectedIdx(null);
  }, [data]);

  const roleRing = useMemo(() => {
    const palette = [
      "border-blue-500/70 bg-blue-500/15",
      "border-amber-500/70 bg-amber-500/15",
      "border-emerald-500/70 bg-emerald-500/15",
      "border-violet-500/70 bg-violet-500/15",
    ];
    const m = new Map<string, string>();
    roles.forEach((r, i) => m.set(r, palette[i % palette.length]!));
    return m;
  }, [roles]);

  const addRole = () => {
    let base = `Signer ${roles.length + 1}`;
    const used = new Set(roles);
    let n = roles.length + 1;
    while (used.has(base)) {
      base = `Signer ${n}`;
      n += 1;
    }
    setRoles([...roles, base]);
  };

  const removeRole = (index: number) => {
    if (roles.length <= 1) {
      toast.warning("Keep at least one role.");
      return;
    }
    const removed = roles[index];
    const fallback = roles[index === 0 ? 1 : 0]!;
    setRoles((r) => r.filter((_, i) => i !== index));
    setFields((fs) =>
      fs.map((f) =>
        f.role === removed ? { ...f, role: fallback } : { ...f },
      ),
    );
  };

  const addField = () => {
    const role = roles[0] ?? "Signer 1";
    const next: FieldDef = {
      type: "signature",
      page: 1,
      x: 25,
      y: 70,
      width: 22,
      height: 10,
      role,
      label: "Signature",
      required: true,
    };
    setFields((fs) => {
      const nf = [...fs, next];
      setSelectedIdx(nf.length - 1);
      return nf;
    });
  };

  const save = async () => {
    if (!templateId) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.warning("Name is required.");
      return;
    }
    const cleanedRoles = roles.map((r) => r.trim()).filter(Boolean);
    if (cleanedRoles.length === 0) {
      toast.warning("Add at least one role.");
      return;
    }
    if (new Set(cleanedRoles).size !== cleanedRoles.length) {
      toast.warning("Roles must be unique.");
      return;
    }
    const keys = variables.map((v) => v.key.trim()).filter(Boolean);
    if (new Set(keys).size !== keys.length) {
      toast.warning("Variable keys must be unique.");
      return;
    }
    setBusy(true);
    try {
      await updateTemplate({
        templateId,
        name: trimmed,
        roles: cleanedRoles,
        fieldDefinitions: fields,
        variables,
        reminderSchedule,
      });
      toast.success("Template saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  if (!templateId) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Invalid template link.
      </div>
    );
  }

  if (data === undefined) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  if (data === null) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-neutral-600 dark:text-zinc-400">
          Template not found or you do not have access.
        </p>
        <Link href="/templates" className="mt-6 inline-block text-blue-600 hover:underline">
          ← Templates
        </Link>
      </main>
    );
  }

  const pdfUrl = data.pdfUrl;
  const selected = selectedIdx !== null ? fields[selectedIdx] : null;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/templates/${templateId}`}
          className="text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
        >
          ← Template
        </Link>
        <Button
          type="button"
          variant="primary"
          loading={busy}
          disabled={busy}
          onClick={() => void save()}
          className="bg-emerald-600 hover:bg-emerald-700"
        >
          Save
        </Button>
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-4">
        <label className="min-w-[220px] flex-1">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-zinc-400">
            Template name
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </label>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <div className="rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <h2 className="text-sm font-semibold text-neutral-800 dark:text-zinc-200">
              PDF & fields
            </h2>
            <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
              Click a field to edit its properties. Coordinates are percentages of
              the page (0–100).
            </p>
            <div className="mt-4 max-h-[72vh] overflow-auto rounded-lg border border-neutral-200 bg-white dark:border-zinc-800">
              {pdfUrl ? (
                <PDFViewer
                  fileUrl={pdfUrl}
                  pageCountHint={data.pageCount}
                  hidePageLabels
                  renderPageOverlay={(pageNumber) => (
                    <div className="relative h-full w-full">
                      {fields.map((f, idx) =>
                        f.page === pageNumber ? (
                          <button
                            key={`f-${idx}`}
                            type="button"
                            title={f.label}
                            onClick={() => setSelectedIdx(idx)}
                            className={`absolute rounded border-2 transition ${
                              selectedIdx === idx
                                ? "border-blue-600 ring-2 ring-blue-400/40"
                                : `${roleRing.get(f.role) ?? "border-neutral-400/80 bg-neutral-400/10"}`
                            }`}
                            style={{
                              left: `${f.x}%`,
                              top: `${f.y}%`,
                              width: `${f.width}%`,
                              height: `${f.height}%`,
                            }}
                          />
                        ) : null,
                      )}
                    </div>
                  )}
                />
              ) : (
                <p className="p-6 text-sm text-neutral-600">PDF unavailable.</p>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={addField}
              className="mt-4 text-sm font-medium text-blue-600 hover:underline"
            >
              + Add field
            </button>
          </div>
        </div>

        <aside className="space-y-6 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
          <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Roles
            </h3>
            <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
              Who signs which fields when this template is used.
            </p>
            <ul className="mt-3 space-y-2">
              {roles.map((role, i) => (
                <li key={`role-${i}`} className="flex gap-2">
                  <input
                    value={role}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value;
                      setRoles((r) => {
                        const copy = [...r];
                        copy[i] = v;
                        return copy;
                      });
                    }}
                    onBlur={(e) => {
                      const nextTrim = e.target.value.trim();
                      setRoles((current) => {
                        const prevTrim = current[i]?.trim() ?? "";
                        if (!nextTrim || prevTrim === nextTrim) return current;
                        const copy = [...current];
                        copy[i] = nextTrim;
                        setFields((fs) =>
                          fs.map((f) =>
                            f.role === prevTrim ? { ...f, role: nextTrim } : f,
                          ),
                        );
                        return copy;
                      });
                    }}
                    className="min-w-0 flex-1 rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeRole(i)}
                    className="shrink-0 text-xs text-red-600 hover:underline dark:text-red-400"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy}
              onClick={addRole}
              className="mt-3 text-sm font-medium text-blue-600 hover:underline"
            >
              + Add role
            </button>
          </section>

          <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Selected field
            </h3>
            {selected ? (
              <div className="mt-3 space-y-3 text-sm">
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Role
                  <select
                    value={selected.role}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFields((fs) =>
                        fs.map((x, i) =>
                          i === selectedIdx ? { ...x, role: v } : x,
                        ),
                      );
                    }}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Label
                  <input
                    value={selected.label}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFields((fs) =>
                        fs.map((x, i) =>
                          i === selectedIdx ? { ...x, label: v } : x,
                        ),
                      );
                    }}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Type
                  <select
                    value={selected.type}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFields((fs) =>
                        fs.map((x, i) =>
                          i === selectedIdx ? { ...x, type: v } : x,
                        ),
                      );
                    }}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {FIELD_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["page", "Page"],
                      ["x", "X %"],
                      ["y", "Y %"],
                      ["width", "W %"],
                      ["height", "H %"],
                    ] as const
                  ).map(([key, lab]) => (
                    <label key={key} className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                      {lab}
                      <input
                        type="number"
                        step={key === "page" ? 1 : 0.1}
                        value={selected[key as keyof FieldDef] as number}
                        disabled={busy}
                        onChange={(e) => {
                          const num = Number(e.target.value);
                          setFields((fs) =>
                            fs.map((x, i) =>
                              i === selectedIdx
                                ? {
                                    ...x,
                                    [key]: Number.isFinite(num)
                                      ? num
                                      : x[key as keyof FieldDef],
                                  }
                                : x,
                            ),
                          );
                        }}
                        className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={selected.required}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setFields((fs) =>
                        fs.map((x, i) =>
                          i === selectedIdx ? { ...x, required: v } : x,
                        ),
                      );
                    }}
                  />
                  Required
                </label>
                {selected.type === "text" ? (
                  <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                    Default / placeholder (supports {"{{variable_key}}"})
                    <input
                      value={selected.defaultValue ?? ""}
                      disabled={busy}
                      onChange={(e) => {
                        const v = e.target.value || undefined;
                        setFields((fs) =>
                          fs.map((x, i) =>
                            i === selectedIdx ? { ...x, defaultValue: v } : x,
                          ),
                        );
                      }}
                      className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 font-mono text-xs dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setFields((fs) => fs.filter((_, i) => i !== selectedIdx));
                    setSelectedIdx(null);
                  }}
                  className="text-sm font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  Delete field
                </button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-neutral-500 dark:text-zinc-500">
                Select a field on the PDF.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <TemplateVariablesEditor
              variables={variables}
              onChange={setVariables}
              disabled={busy}
            />
          </section>

          {templateId ? (
            <ReminderScheduleEditor
              value={reminderSchedule}
              onChange={setReminderSchedule}
              disabled={busy}
              smsConfigured={smsConfigured}
            />
          ) : null}

          {templateId ? (
            <RoutingRulesEditor
              variant="template"
              templateId={templateId}
              roles={roles}
              fieldDefinitions={fields.map((f) => ({
                role: f.role,
                label: f.label,
                type: f.type,
              }))}
              disabled={busy}
            />
          ) : null}
        </aside>
      </div>
    </main>
  );
}
