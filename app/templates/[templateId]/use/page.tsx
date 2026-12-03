"use client";

import { Button } from "@/app/components/ui/Button";
import { useToast } from "@/app/components/ToastProvider";
import {
  buildSubstitutionMap,
  previewDisplayValues,
  substitute,
  type TemplateVariableSpec,
} from "@/app/lib/variableSubstitution";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

export default function UseTemplatePage() {
  const params = useParams();
  const router = useRouter();
  const toast = useToast();
  const rawId = params.templateId;
  const templateId =
    typeof rawId === "string" ? (rawId as Id<"templates">) : null;

  const data = useQuery(
    api.templates.getTemplate,
    templateId ? { templateId } : "skip",
  );

  const createDoc = useMutation(api.documents.createDocumentFromTemplate);

  const specs = useMemo(
    () => (data?.variables ?? []) as TemplateVariableSpec[],
    [data],
  );

  const [values, setValues] = useState<Record<string, string>>({});
  const [signers, setSigners] = useState<
    Array<{ name: string; email: string; phone: string }>
  >([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    const init: Record<string, string> = {};
    for (const v of specs) {
      init[v.key] = v.defaultValue ?? "";
    }
    setValues(init);
    setSigners(data.roles.map(() => ({ name: "", email: "", phone: "" })));
  }, [data, specs]);

  const previewMap = useMemo(
    () => previewDisplayValues(specs, values),
    [specs, values],
  );

  const previewTitle = useMemo(() => {
    if (!data) return "";
    const unknown = (k: string) =>
      console.warn("[preview] Unknown template variable:", k);
    return substitute(data.name, previewMap, unknown);
  }, [data, previewMap]);

  const previewSnippet = useMemo(() => {
    if (!data) return "";
    const textDefaults = data.fieldDefinitions.filter(
      (f) =>
        f.type === "text" &&
        typeof (f as { defaultValue?: string }).defaultValue === "string" &&
        ((f as { defaultValue?: string }).defaultValue ?? "").includes("{{"),
    );
    if (textDefaults.length === 0) return "";
    const unknown = (k: string) =>
      console.warn("[preview field] Unknown variable:", k);
    const first = textDefaults[0]!;
    const dv = (first as { defaultValue?: string }).defaultValue ?? "";
    return substitute(dv, previewMap, unknown);
  }, [data, previewMap]);

  const submit = async () => {
    if (!data || !templateId) return;
    const { errors } = buildSubstitutionMap(specs, values);
    if (errors.length > 0) {
      toast.warning(errors[0] ?? "Check variable inputs.");
      return;
    }

    for (let i = 0; i < data.roles.length; i++) {
      const row = signers[i];
      if (!row?.name.trim()) {
        toast.warning(`Enter a name for ${data.roles[i]}.`);
        return;
      }
      if (!isValidEmail(row.email)) {
        toast.warning(`Enter a valid email for ${data.roles[i]}.`);
        return;
      }
    }

    setBusy(true);
    try {
      const recipients = data.roles.map((role, i) => ({
        role,
        name: signers[i]!.name.trim(),
        email: signers[i]!.email.trim(),
        phone: signers[i]!.phone.trim() || undefined,
      }));

      const variablePayload: Record<string, string> = {};
      for (const k of Object.keys(values)) {
        variablePayload[k] = values[k] ?? "";
      }

      const documentId = await createDoc({
        templateId,
        variables: variablePayload,
        recipients,
      });

      router.push(`/editor/${documentId}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create document.");
    } finally {
      setBusy(false);
    }
  };

  if (!templateId) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Invalid template.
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
          Template not found or you don&apos;t have access.
        </p>
        <Link href="/templates" className="mt-6 inline-block text-blue-600">
          ← Templates
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link
        href={`/templates/${templateId}`}
        className="text-sm font-medium text-blue-600 hover:underline"
      >
        ← Template detail
      </Link>

      <div className="mt-6 flex gap-4">
        {data.thumbnailUrl ? (
          <div className="relative h-28 w-20 shrink-0 overflow-hidden rounded-lg border border-neutral-200 dark:border-zinc-700">
            <Image
              src={data.thumbnailUrl}
              alt=""
              fill
              className="object-cover object-top"
              sizes="80px"
              unoptimized
            />
          </div>
        ) : null}
        <div>
          <h1 className="text-2xl font-semibold text-neutral-900 dark:text-zinc-100">
            {data.name}
          </h1>
          {data.description?.trim() ? (
            <p className="mt-1 text-sm text-neutral-600 dark:text-zinc-400">
              {data.description}
            </p>
          ) : null}
        </div>
      </div>

      <section className="mt-8 rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950/60">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
          Preview
        </h2>
        <p className="mt-2 text-sm text-neutral-700 dark:text-zinc-300">
          <span className="font-medium text-neutral-500 dark:text-zinc-500">
            Title:
          </span>{" "}
          {previewTitle || "(empty)"}
        </p>
        {previewSnippet ? (
          <p className="mt-2 text-sm text-neutral-700 dark:text-zinc-300">
            <span className="font-medium text-neutral-500 dark:text-zinc-500">
              Sample field:
            </span>{" "}
            {previewSnippet}
          </p>
        ) : null}
      </section>

      <section className="mt-8 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
          Variables
        </h2>
        {specs.length === 0 ? (
          <p className="text-sm text-neutral-600 dark:text-zinc-400">
            This template has no variables.
          </p>
        ) : (
          specs.map((spec) => (
            <VariableInputRow
              key={spec.key}
              spec={spec}
              value={values[spec.key] ?? ""}
              onChange={(v) =>
                setValues((prev) => ({ ...prev, [spec.key]: v }))
              }
            />
          ))
        )}
      </section>

      <section className="mt-10 space-y-4 border-t border-neutral-200 pt-8 dark:border-zinc-800">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
          Recipients
        </h2>
        {data.roles.map((role, i) => (
          <div
            key={`${role}-${i}`}
            className="rounded-lg border border-neutral-100 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <p className="text-xs font-semibold uppercase text-neutral-500 dark:text-zinc-500">
              {role}
            </p>
            <input
              className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder="Full name"
              value={signers[i]?.name ?? ""}
              onChange={(e) =>
                setSigners((prev) => {
                  const next = [...prev];
                  next[i] = { ...next[i]!, name: e.target.value };
                  return next;
                })
              }
            />
            <input
              className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder="Email"
              type="email"
              value={signers[i]?.email ?? ""}
              onChange={(e) =>
                setSigners((prev) => {
                  const next = [...prev];
                  next[i] = { ...next[i]!, email: e.target.value };
                  return next;
                })
              }
            />
            <input
              className="mt-2 w-full rounded border border-neutral-200 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder="Phone (optional)"
              value={signers[i]?.phone ?? ""}
              onChange={(e) =>
                setSigners((prev) => {
                  const next = [...prev];
                  next[i] = { ...next[i]!, phone: e.target.value };
                  return next;
                })
              }
            />
          </div>
        ))}
      </section>

      <div className="mt-10 flex justify-end gap-2">
        <Link
          href="/templates"
          className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
        >
          Cancel
        </Link>
        <Button
          type="button"
          variant="primary"
          disabled={busy}
          loading={busy}
          onClick={() => void submit()}
        >
          Create document
        </Button>
      </div>
    </main>
  );
}

function VariableInputRow({
  spec,
  value,
  onChange,
}: {
  spec: TemplateVariableSpec;
  value: string;
  onChange: (v: string) => void;
}) {
  const label = (
    <span>
      {spec.label}
      {spec.required ? (
        <span className="text-red-600 dark:text-red-400"> *</span>
      ) : null}
    </span>
  );

  const hint =
    spec.description?.trim() ? (
      <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
        {spec.description.trim()}
      </p>
    ) : null;

  if (spec.type === "select") {
    const opts = spec.options ?? [];
    return (
      <label className="block">
        <span className="text-sm font-medium text-neutral-700 dark:text-zinc-300">
          {label}
        </span>
        {hint}
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
        >
          <option value="">Choose…</option>
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const common =
    "mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100";

  if (spec.type === "date") {
    return (
      <label className="block">
        <span className="text-sm font-medium text-neutral-700 dark:text-zinc-300">
          {label}
        </span>
        {hint}
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={common}
        />
      </label>
    );
  }

  const inputType =
    spec.type === "number" || spec.type === "currency" ? "text" : "text";

  return (
    <label className="block">
      <span className="text-sm font-medium text-neutral-700 dark:text-zinc-300">
        {label}
      </span>
      {hint}
      <input
        type={inputType}
        inputMode={
          spec.type === "currency" || spec.type === "number"
            ? "decimal"
            : undefined
        }
        placeholder={
          spec.type === "currency"
            ? "5000 or $5,000"
            : spec.type === "number"
              ? "0"
              : ""
        }
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={common}
      />
    </label>
  );
}
