"use client";

import { DraftEditor, type DraftEditorHandle } from "@/app/components/DraftEditor";
import { Button } from "@/app/components/ui/Button";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import { plainTextDraftToArticleHtml } from "@/app/lib/draftHtml";
import { computeBufferHash } from "@/app/lib/hash";
import { getPageCount } from "@/app/lib/pdf";
import { extractTextFromPdfBuffer } from "@/app/lib/pdfText";
import { htmlArticleToPdfBytes } from "@/app/lib/textToPdf";
import { US_STATE_LABELS } from "@/app/lib/usStates";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const DOC_PRESETS = [
  "NDA",
  "Employment Agreement",
  "Independent Contractor Agreement",
  "Service Agreement",
  "Lease",
  "Sales Agreement",
  "Letter of Intent",
  "Custom",
] as const;

type ToneId = "professional" | "plain" | "strict";

function tonePrompt(id: ToneId): string {
  switch (id) {
    case "plain":
      return "Plain language — readable by non-lawyers without sacrificing enforceability.";
    case "strict":
      return "Strict legal drafting — formal terminology and maximal precision.";
    default:
      return "Professional business legal tone.";
  }
}

function toneAuditLabel(id: ToneId): string {
  switch (id) {
    case "plain":
      return "Plain language";
    case "strict":
      return "Strict legal";
    default:
      return "Professional";
  }
}

function uploadPdfBlob(
  uploadUrl: string,
  blob: Blob,
): Promise<{ storageId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", uploadUrl);
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const body = xhr.response as { storageId?: string };
        if (!body?.storageId) {
          reject(new Error("Upload response missing storage id"));
          return;
        }
        resolve({ storageId: body.storageId });
        return;
      }
      reject(new Error(`Upload failed (${xhr.status})`));
    });
    xhr.addEventListener("error", () =>
      reject(new Error("Network error while uploading")),
    );
    xhr.send(blob);
  });
}

export function DraftClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewer = useQuery(api.viewer.viewer);

  const editorRef = useRef<DraftEditorHandle>(null);
  const generateDraft = useAction(api.aiDraft.generateDraft);
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const createDocumentFromDraft = useMutation(api.documents.createDocumentFromDraft);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [documentPreset, setDocumentPreset] =
    useState<(typeof DOC_PRESETS)[number]>("NDA");
  const [customDocLabel, setCustomDocLabel] = useState("");
  const [description, setDescription] = useState("");
  const [parties, setParties] = useState<{ name: string; role: string }[]>([
    { name: "", role: "" },
    { name: "", role: "" },
  ]);
  const [jurisdictionState, setJurisdictionState] = useState("");
  const [jurisdictionOther, setJurisdictionOther] = useState("");
  const [tone, setTone] = useState<ToneId>("professional");

  /** Latest HTML for the draft editor and for PDF generation after leaving step 2. */
  const [editedArticleHtml, setEditedArticleHtml] = useState("");
  const [draftNonce, setDraftNonce] = useState(0);

  const [drafting, setDrafting] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState(
    "Understanding your description…",
  );
  const [pdfBusy, setPdfBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const prefillAppliedRef = useRef(false);

  const creatorEmail = viewer?.email ?? "";

  useEffect(() => {
    if (prefillAppliedRef.current) return;
    prefillAppliedRef.current = true;

    const title = searchParams.get("title")?.trim();
    const prompt = searchParams.get("prompt")?.trim();
    if (title) {
      const preset = DOC_PRESETS.find(
        (p) => p.toLowerCase() === title.toLowerCase(),
      );
      if (preset) {
        setDocumentPreset(preset);
      } else {
        setDocumentPreset("Custom");
        setCustomDocLabel(title.slice(0, 80));
      }
    }
    if (prompt) {
      setDescription(prompt);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!drafting) return;
    const phases = [
      "Understanding your description…",
      "Drafting clauses…",
      "Polishing language…",
    ];
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setPhaseLabel(phases[i % phases.length] ?? phases[0]);
    }, 4200);
    return () => window.clearInterval(id);
  }, [drafting]);

  const documentTypeLabel = useMemo(() => {
    if (documentPreset === "Custom") {
      const c = customDocLabel.trim();
      return c.length > 0 ? c : "Custom Agreement";
    }
    return documentPreset;
  }, [customDocLabel, documentPreset]);

  const jurisdictionForAi = useMemo(() => {
    if (!jurisdictionState) return undefined;
    if (jurisdictionState === "Other") {
      const o = jurisdictionOther.trim();
      return o.length > 0 ? `Other (${o})` : "Other";
    }
    return jurisdictionState;
  }, [jurisdictionOther, jurisdictionState]);

  /** Prefills `{state}`, `{noticePeriod}`, etc. in clause inserts from draft step 1. */
  const clauseVariableDefaults = useMemo(() => {
    const out: Record<string, string> = {
      noticePeriod: "30",
      currency: "USD",
      percent: "1.5",
      months: "12",
      radius: "50",
      forum: "",
    };
    if (jurisdictionState === "Other") {
      const o = jurisdictionOther.trim();
      if (o) out.state = o;
    } else if (jurisdictionState) {
      out.state = jurisdictionState;
    }
    return out;
  }, [jurisdictionOther, jurisdictionState]);

  const runDraft = useCallback(async () => {
    const desc = description.trim();
    if (desc.length < 30) {
      setError("Please enter at least 30 characters describing the agreement.");
      return;
    }
    const namedParties = parties.filter((p) => p.name.trim().length > 0);
    if (namedParties.length === 0) {
      setError("Add at least one party with a name.");
      return;
    }
    if (!creatorEmail.trim()) {
      setError("Enter your email at the top — same as on the dashboard.");
      return;
    }

    setError(null);
    setDrafting(true);
    setPhaseLabel("Understanding your description…");
    try {
      const result = await generateDraft({
        documentType: documentTypeLabel,
        description: desc,
        parties: namedParties.map((p) => ({
          name: p.name.trim(),
          role: p.role.trim(),
        })),
        jurisdiction: jurisdictionForAi,
        tone: tonePrompt(tone),
      });
      const text = result.text.trim();
      const html = plainTextDraftToArticleHtml(text);
      setEditedArticleHtml(html);
      setDraftNonce((n) => n + 1);
      setStep(2);
    } catch (e) {
      console.error("[aiDraft]", e);
      setError(
        e instanceof Error
          ? e.message
          : "We couldn’t generate a draft. Please try again.",
      );
    } finally {
      setDrafting(false);
    }
  }, [
    creatorEmail,
    description,
    documentTypeLabel,
    generateDraft,
    jurisdictionForAi,
    parties,
    tone,
  ]);

  const finalizePdf = useCallback(async () => {
    const html = editedArticleHtml.trim();
    if (!html) {
      setError("Editor is empty.");
      return;
    }
    if (!creatorEmail.trim()) {
      setError("Sign in again to continue.");
      return;
    }

    setError(null);
    setPdfBusy(true);
    try {
      const bytes = await htmlArticleToPdfBytes(html);
      const buf = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const documentHash = await computeBufferHash(buf);
      const [
        { text: extractedFullText, pageTexts: extractedPageTexts },
        pageCount,
      ] = await Promise.all([
        extractTextFromPdfBuffer(buf),
        getPageCount(buf),
      ]);

      const uploadUrl = await generateUploadUrl();
      const pdfBlob = new Blob([buf], { type: "application/pdf" });
      const file = new File(
        [pdfBlob],
        `${sanitizeFilename(documentTypeLabel)}.pdf`,
        { type: "application/pdf" },
      );
      const { storageId } = await uploadPdfBlob(uploadUrl, file);

      const namedParties = parties.filter((p) => p.name.trim().length > 0);

      const documentId = await createDocumentFromDraft({
        title: `${documentTypeLabel} (draft)`,
        originalFilename: file.name,
        storageId: storageId as Id<"_storage">,
        documentHash,
        pageCount,
        extractedFullText,
        extractedPageTexts,
        generatedText: html,
        parties: namedParties.map((p) => ({
          name: p.name.trim(),
          role: p.role.trim(),
        })),
        auditMeta: {
          documentType: documentTypeLabel,
          descriptionLength: description.trim().length,
          jurisdiction: jurisdictionForAi,
          tone: toneAuditLabel(tone),
        },
      });

      router.push(`/editor/${documentId}`);
    } catch (e) {
      console.error("[finalizePdf]", e);
      setError(
        e instanceof Error ? e.message : "Could not create the PDF document.",
      );
    } finally {
      setPdfBusy(false);
    }
  }, [
    createDocumentFromDraft,
    creatorEmail,
    description,
    documentTypeLabel,
    editedArticleHtml,
    generateUploadUrl,
    jurisdictionForAi,
    parties,
    router,
    tone,
  ]);

  const snapshotHtmlAndGoToPdfStep = useCallback(() => {
    const html = editorRef.current?.getHtml() ?? "";
    const t = html.trim();
    if (!t) {
      setError("Editor is empty.");
      return;
    }
    setError(null);
    setEditedArticleHtml(html);
    setStep(3);
  }, []);

  const stepper = (
    <div className="mb-10 flex flex-wrap items-center justify-center gap-2 text-sm font-medium text-neutral-600">
      {[
        { n: 1, label: "Describe" },
        { n: 2, label: "Edit" },
        { n: 3, label: "Generate PDF" },
      ].map((s, idx) => (
        <div key={s.n} className="flex items-center gap-2">
          {idx > 0 ? (
            <span className="text-neutral-300 dark:text-zinc-600">→</span>
          ) : null}
          <span
            className={
              step >= s.n
                ? "rounded-full bg-brand-600 px-3 py-1 text-white"
                : "rounded-full bg-neutral-200 px-3 py-1 dark:bg-zinc-700"
            }
          >
            {s.n}. {s.label}
          </span>
        </div>
      ))}
    </div>
  );

  if (viewer === undefined) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          ← Documents
        </Link>
        <p className="text-sm text-neutral-600 dark:text-zinc-400">
          Workspace:{" "}
          <span className="font-medium text-neutral-800 dark:text-zinc-200">
            {creatorDisplayLabel(creatorEmail)}
          </span>
        </p>
      </div>

      <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-zinc-100">
        Draft with AI
      </h1>
      <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
        Describe your agreement, refine the text, then generate a PDF and place
        signature fields.
      </p>

      {stepper}

      {error ? (
        <div
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100"
          role="alert"
        >
          <p>{error}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {step === 3 ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pdfBusy}
                  onClick={() => void finalizePdf()}
                >
                  Try again
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setStep(2)}
                >
                  Back to editor
                </Button>
              </>
            ) : step === 2 ? (
              <Button type="button" variant="ghost" onClick={() => setError(null)}>
                Dismiss
              </Button>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={() => runDraft()}>
                  Try again
                </Button>
                <Button type="button" variant="ghost" onClick={() => setStep(1)}>
                  Edit description
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-neutral-800 dark:text-zinc-200">
              Document type
            </label>
            <div className="mt-1 flex flex-wrap gap-2">
              <select
                className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                value={documentPreset}
                onChange={(e) =>
                  setDocumentPreset(e.target.value as (typeof DOC_PRESETS)[number])
                }
              >
                {DOC_PRESETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {documentPreset === "Custom" ? (
                <input
                  type="text"
                  className="min-w-[12rem] flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  placeholder="Custom document title"
                  value={customDocLabel}
                  onChange={(e) => setCustomDocLabel(e.target.value)}
                />
              ) : null}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-neutral-800 dark:text-zinc-200">
              Description <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              minLength={30}
              rows={10}
              className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm leading-relaxed dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder='Describe the agreement in plain English. Mention the parties, the term, key obligations, jurisdiction, and anything else important.'
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <p className="mt-1 text-xs text-neutral-500">
              Minimum 30 characters ({description.trim().length}/30)
            </p>
          </div>

          <div>
            <p className="text-sm font-medium text-neutral-800 dark:text-zinc-200">
              Parties (optional rows — at least one name required)
            </p>
            <div className="mt-2 space-y-2">
              {parties.map((row, i) => (
                <div key={i} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Name"
                    className="min-w-[10rem] flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    value={row.name}
                    onChange={(e) => {
                      const next = [...parties];
                      next[i] = { ...next[i], name: e.target.value };
                      setParties(next);
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Role (e.g. Employer)"
                    className="min-w-[10rem] flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    value={row.role}
                    onChange={(e) => {
                      const next = [...parties];
                      next[i] = { ...next[i], role: e.target.value };
                      setParties(next);
                    }}
                  />
                  {parties.length > 1 ? (
                    <button
                      type="button"
                      className="rounded-lg border border-neutral-300 px-2 py-1 text-xs dark:border-zinc-600"
                      onClick={() =>
                        setParties((prev) => prev.filter((_, j) => j !== i))
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              ))}
              <button
                type="button"
                className="text-sm font-medium text-brand-600 hover:text-brand-700"
                onClick={() =>
                  setParties((prev) => [...prev, { name: "", role: "" }])
                }
              >
                + Add party
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-neutral-800 dark:text-zinc-200">
                Jurisdiction (optional)
              </label>
              <select
                className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                value={jurisdictionState}
                onChange={(e) => setJurisdictionState(e.target.value)}
              >
                <option value="">Not specified</option>
                {US_STATE_LABELS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="Other">Other</option>
              </select>
              {jurisdictionState === "Other" ? (
                <input
                  type="text"
                  className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  placeholder="Describe jurisdiction"
                  value={jurisdictionOther}
                  onChange={(e) => setJurisdictionOther(e.target.value)}
                />
              ) : null}
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-800 dark:text-zinc-200">
                Preferred tone (optional)
              </label>
              <select
                className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                value={tone}
                onChange={(e) => setTone(e.target.value as ToneId)}
              >
                <option value="professional">Professional</option>
                <option value="plain">Plain language</option>
                <option value="strict">Strict legal</option>
              </select>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            disabled={drafting}
            onClick={() => void runDraft()}
          >
            {drafting ? "Drafting…" : "Draft document"}
          </Button>

          {drafting ? (
            <div className="flex items-center gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900/60">
              <span
                className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-neutral-300 border-t-brand-600"
                aria-hidden
              />
              <span className="text-sm text-neutral-700 dark:text-zinc-300">
                {phaseLabel}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(1)}>
              ← Back to description
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => snapshotHtmlAndGoToPdfStep()}
            >
              Continue → Generate PDF
            </Button>
          </div>
          <DraftEditor
            key={draftNonce}
            ref={editorRef}
            initialArticleHtml={editedArticleHtml}
            sidebarDescription={description}
            userEmail={creatorEmail}
            defaultVariableValues={clauseVariableDefaults}
          />
        </div>
      ) : null}

      {step === 3 ? (
        <div className="space-y-4">
          <Button type="button" variant="secondary" onClick={() => setStep(2)}>
            ← Back to editing
          </Button>
          <p className="text-sm text-neutral-600 dark:text-zinc-400">
            We&apos;ll upload your PDF to secure storage, create the document, seed
            recipients from your parties list, and open the field editor.
          </p>
          <Button
            type="button"
            variant="primary"
            disabled={pdfBusy}
            onClick={() => void finalizePdf()}
          >
            {pdfBusy ? "Working…" : "Generate PDF and open editor"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function sanitizeFilename(raw: string): string {
  const t = raw.trim().replace(/[^a-zA-Z0-9._\- ]+/g, "_").slice(0, 80);
  return t.length > 0 ? t : "draft";
}
