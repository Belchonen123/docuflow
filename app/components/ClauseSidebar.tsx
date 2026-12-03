"use client";

import { Button } from "@/app/components/ui/Button";
import { Input } from "@/app/components/ui/Input";
import type { DraftEditorHandle } from "@/app/components/draftEditorHandle";
import {
  CLAUSE_LIBRARY,
  SAVE_CATEGORY_OPTIONS,
  clausesByCategory,
  extractVariableTokens,
  type ClauseEntry,
} from "@/app/lib/clauseLibrary";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  useCallback,
  useMemo,
  useState,
} from "react";

type SavedClauseId = Id<"savedClauses">;

function tokenLabel(token: string): string {
  const inner = token.replace(/^\{|\}$/g, "");
  const spaced = inner.replace(/([A-Z])/g, " $1").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function tokenKey(token: string): string {
  return token.replace(/^\{|\}$/g, "");
}

function substituteVariables(
  body: string,
  values: Record<string, string>,
): string {
  let out = body;
  for (const [key, val] of Object.entries(values)) {
    const token = key.startsWith("{") ? key : `{${key}}`;
    out = out.split(token).join(val);
  }
  return out;
}

function previewOneLine(text: string, maxLen = 72): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= maxLen) return t;
  return `${t.slice(0, maxLen)}…`;
}

function htmlToPlainContext(html: string, maxLen: number): string {
  if (typeof document === "undefined") return "";
  const d = document.createElement("div");
  d.innerHTML = html;
  const t = (d.innerText || "").replace(/\s+/g, " ").trim();
  return t.slice(0, maxLen);
}

export type ClauseSidebarProps = {
  editorRef: React.RefObject<DraftEditorHandle | null>;
  userEmail: string;
  defaultVariableValues?: Record<string, string>;
};

type TabId = "library" | "saved" | "generate";

export function ClauseSidebar({
  editorRef,
  userEmail,
  defaultVariableValues = {},
}: ClauseSidebarProps) {
  const savedList = useQuery(
    api.clauses.listSavedClauses,
    userEmail.trim()
      ? { userEmail: userEmail.trim() }
      : "skip",
  );

  const saveClause = useMutation(api.clauses.saveClause);
  const deleteSavedClause = useMutation(api.clauses.deleteSavedClause);
  const incrementClauseUsage = useMutation(api.clauses.incrementClauseUsage);
  const generateCustomClause = useAction(api.clauseGeneration.generateCustomClause);

  const [tab, setTab] = useState<TabId>("library");
  const [search, setSearch] = useState("");
  const [openCats, setOpenCats] = useState<Record<string, boolean>>(() => {
    const o: Record<string, boolean> = {};
    for (const c of clausesByCategory().keys()) o[c] = true;
    return o;
  });
  const [expandedLibId, setExpandedLibId] = useState<string | null>(null);
  const [expandedSavedId, setExpandedSavedId] = useState<
    SavedClauseId | null
  >(null);

  const [genDesc, setGenDesc] = useState("");
  const [genBusy, setGenBusy] = useState(false);
  const [genResult, setGenResult] = useState<string | null>(null);

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [varModal, setVarModal] = useState<{
    tokens: string[];
    values: Record<string, string>;
    bodyTemplate: string;
    category?: string;
    savedClauseId?: SavedClauseId;
    afterInsert?: () => void;
  } | null>(null);

  const [saveModal, setSaveModal] = useState<{
    title: string;
    category: string;
    body: string;
  } | null>(null);

  const filteredLibrary = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CLAUSE_LIBRARY;
    return CLAUSE_LIBRARY.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.body.toLowerCase().includes(q),
    );
  }, [search]);

  const groupedFiltered = useMemo(() => {
    const map = new Map<string, ClauseEntry[]>();
    for (const c of filteredLibrary) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return map;
  }, [filteredLibrary]);

  const closeMobileAfterInsert = useCallback(() => {
    setMobileDrawerOpen(false);
  }, []);

  const beginInsert = useCallback(
    (
      bodyTemplate: string,
      category: string | undefined,
      savedClauseId?: SavedClauseId,
      afterInsert?: () => void,
    ) => {
      const fromBody = extractVariableTokens(bodyTemplate);
      const merged = [...fromBody];
      const vals: Record<string, string> = {};
      for (const tok of merged) {
        const k = tokenKey(tok);
        vals[tok] =
          defaultVariableValues[k] ??
          defaultVariableValues[tok] ??
          "";
      }
      if (merged.length === 0) {
        const resolved = substituteVariables(bodyTemplate, vals);
        editorRef.current?.insertClause(resolved, { category });
        if (savedClauseId) void incrementClauseUsage({ id: savedClauseId });
        afterInsert?.();
        closeMobileAfterInsert();
        return;
      }
      setVarModal({
        tokens: merged,
        values: vals,
        bodyTemplate,
        category,
        savedClauseId,
        afterInsert,
      });
    },
    [
      closeMobileAfterInsert,
      defaultVariableValues,
      editorRef,
      incrementClauseUsage,
    ],
  );

  const confirmVariables = useCallback(() => {
    if (!varModal) return;
    const mergedVals: Record<string, string> = {};
    for (const tok of varModal.tokens) {
      mergedVals[tok] = varModal.values[tok] ?? "";
    }
    const resolved = substituteVariables(varModal.bodyTemplate, mergedVals);
    editorRef.current?.insertClause(resolved, {
      category: varModal.category,
    });
    if (varModal.savedClauseId) {
      void incrementClauseUsage({ id: varModal.savedClauseId });
    }
    varModal.afterInsert?.();
    setVarModal(null);
    closeMobileAfterInsert();
  }, [closeMobileAfterInsert, editorRef, incrementClauseUsage, varModal]);

  const openSaveModal = useCallback((title: string, category: string, body: string) => {
    const email = userEmail.trim();
    if (!email) {
      window.alert("Enter your creator email at the top of the page to save clauses.");
      return;
    }
    setSaveModal({
      title: title || "Saved clause",
      category: category || "General",
      body,
    });
  }, [userEmail]);

  const confirmSaveClause = useCallback(async () => {
    if (!saveModal) return;
    const email = userEmail.trim();
    if (!email) return;
    try {
      await saveClause({
        userEmail: email,
        title: saveModal.title.trim() || "Saved clause",
        category: saveModal.category.trim() || "General",
        body: saveModal.body.trim(),
      });
      setSaveModal(null);
    } catch (e) {
      console.error("[saveClause]", e);
      window.alert(e instanceof Error ? e.message : "Could not save clause.");
    }
  }, [saveClause, saveModal, userEmail]);

  const runGenerate = useCallback(async () => {
    const desc = genDesc.trim();
    if (!desc) return;
    const html = editorRef.current?.getHtml() ?? "";
    const ctx = htmlToPlainContext(html, 8000);
    setGenBusy(true);
    setGenResult(null);
    try {
      const { text } = await generateCustomClause({
        description: desc,
        documentContext: ctx,
      });
      setGenResult(text);
    } catch (e) {
      console.error("[generateCustomClause]", e);
      window.alert(
        e instanceof Error ? e.message : "Could not generate clause.",
      );
    } finally {
      setGenBusy(false);
    }
  }, [editorRef, generateCustomClause, genDesc]);

  const sidebarInner = (
    <div className="flex h-full min-h-0 flex-col rounded-lg border border-neutral-200 bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900/50">
      <div className="border-b border-neutral-200 p-2 dark:border-zinc-700">
        <Input
          type="search"
          placeholder="Search clauses…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full"
          inputClassName="text-sm"
        />
      </div>

      <div className="flex shrink-0 border-b border-neutral-200 dark:border-zinc-700">
        {(
          [
            ["library", "Library"],
            ["saved", "Saved"],
            ["generate", "Generate"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={
              tab === id
                ? "flex-1 border-b-2 border-brand-600 px-2 py-2 text-xs font-semibold text-brand-700 dark:text-brand-400"
                : "flex-1 px-2 py-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {tab === "library" ? (
          <div className="space-y-2">
            {[...groupedFiltered.entries()].map(([cat, clauses]) => (
              <div key={cat} className="rounded-md border border-neutral-200 dark:border-zinc-700">
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-2 py-1.5 text-left text-xs font-semibold text-neutral-800 dark:text-zinc-200"
                  onClick={() =>
                    setOpenCats((o) => ({ ...o, [cat]: !o[cat] }))
                  }
                >
                  {cat}
                  <span aria-hidden>{openCats[cat] !== false ? "−" : "+"}</span>
                </button>
                {openCats[cat] !== false ? (
                  <ul className="space-y-1 border-t border-neutral-200 px-1 py-1 dark:border-zinc-700">
                    {clauses.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="w-full rounded px-1 py-1 text-left text-xs hover:bg-neutral-100 dark:hover:bg-zinc-800"
                          onClick={() =>
                            setExpandedLibId((id) =>
                              id === c.id ? null : c.id,
                            )
                          }
                        >
                          <span className="font-medium text-neutral-900 dark:text-zinc-100">
                            {c.title}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-neutral-500 dark:text-zinc-500">
                            {previewOneLine(c.body)}
                          </span>
                        </button>
                        {expandedLibId === c.id ? (
                          <div className="mb-2 rounded border border-neutral-200 bg-white px-2 py-2 text-[11px] leading-relaxed dark:border-zinc-600 dark:bg-zinc-950">
                            {c.notes ? (
                              <p className="mb-1 italic text-neutral-500 dark:text-zinc-500">
                                {c.notes}
                              </p>
                            ) : null}
                            <pre className="mb-2 whitespace-pre-wrap font-sans text-neutral-800 dark:text-zinc-300">
                              {c.body}
                            </pre>
                            <div className="flex flex-wrap gap-1">
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                className="text-xs"
                                onClick={() =>
                                  beginInsert(
                                    c.body,
                                    c.category,
                                    undefined,
                                    undefined,
                                  )
                                }
                              >
                                Insert
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="text-xs"
                                onClick={() =>
                                  openSaveModal(c.title, c.category, c.body)
                                }
                              >
                                Save to my library
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {tab === "saved" ? (
          <div className="space-y-2">
            {!userEmail.trim() ? (
              <p className="text-xs text-neutral-500 dark:text-zinc-500">
                Enter your creator email at the top of the page to load saved
                clauses.
              </p>
            ) : savedList === undefined ? (
              <p className="text-xs text-neutral-500">Loading…</p>
            ) : savedList.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No saved clauses yet. Save one from the Library or Generate
                tab.
              </p>
            ) : (
              savedList.map((row: Doc<"savedClauses">) => (
                <div
                  key={row._id}
                  className="rounded-md border border-neutral-200 dark:border-zinc-700"
                >
                  <button
                    type="button"
                    className="w-full px-2 py-1.5 text-left text-xs font-medium hover:bg-neutral-100 dark:hover:bg-zinc-800"
                    onClick={() =>
                      setExpandedSavedId((id) =>
                        id === row._id ? null : row._id,
                      )
                    }
                  >
                    <span className="text-neutral-900 dark:text-zinc-100">
                      {row.title}
                    </span>
                    <span className="block text-[10px] text-neutral-500">
                      {row.category} · used {row.usageCount}x
                    </span>
                  </button>
                  {expandedSavedId === row._id ? (
                    <div className="border-t border-neutral-200 px-2 py-2 text-[11px] dark:border-zinc-700">
                      <pre className="mb-2 max-h-40 overflow-y-auto whitespace-pre-wrap font-sans">
                        {row.body}
                      </pre>
                      <div className="flex flex-wrap gap-1">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="text-xs"
                          onClick={() =>
                            beginInsert(
                              row.body,
                              row.category,
                              row._id,
                              undefined,
                            )
                          }
                        >
                          Insert
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          className="text-xs"
                          onClick={() => {
                            if (
                              !window.confirm(
                                "Delete this saved clause permanently?",
                              )
                            )
                              return;
                            void deleteSavedClause({
                              id: row._id,
                              userEmail: userEmail.trim(),
                            });
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}

        {tab === "generate" ? (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-neutral-800 dark:text-zinc-200">
              Describe the clause you need
            </label>
            <textarea
              rows={5}
              className="w-full rounded-md border border-neutral-300 px-2 py-1.5 text-xs dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
              placeholder="e.g. Mutual indemnification for third-party IP claims, capped at fees paid in the prior 12 months."
              value={genDesc}
              onChange={(e) => setGenDesc(e.target.value)}
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="w-full text-xs"
              disabled={genBusy || !genDesc.trim()}
              onClick={() => void runGenerate()}
            >
              {genBusy ? "Generating…" : "Generate"}
            </Button>
            {genResult ? (
              <div className="rounded-md border border-neutral-200 bg-white px-2 py-2 dark:border-zinc-600 dark:bg-zinc-950">
                <pre className="mb-2 max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-[11px]">
                  {genResult}
                </pre>
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="text-xs"
                    onClick={() =>
                      beginInsert(
                        genResult,
                        "General",
                        undefined,
                        undefined,
                      )
                    }
                  >
                    Insert
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="text-xs"
                    onClick={() =>
                      openSaveModal(
                        "Custom clause",
                        "General",
                        genResult,
                      )
                    }
                  >
                    Save to my library
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      <div className="hidden md:block">{sidebarInner}</div>

      <button
        type="button"
        className="fixed bottom-4 right-4 z-40 rounded-full bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-lg md:hidden"
        onClick={() => setMobileDrawerOpen(true)}
      >
        Clauses
      </button>

      {mobileDrawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40 md:hidden"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div
            className="max-h-[85vh] overflow-hidden rounded-t-xl bg-neutral-50 shadow-xl dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2 dark:border-zinc-700">
              <span className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
                Clauses
              </span>
              <button
                type="button"
                className="rounded px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
                onClick={() => setMobileDrawerOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="max-h-[calc(85vh-48px)] overflow-y-auto p-2">
              {sidebarInner}
            </div>
          </div>
        </div>
      ) : null}

      {varModal ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
            role="dialog"
            aria-modal
          >
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Fill in placeholders
            </h3>
            <div className="mt-3 space-y-2">
              {varModal.tokens.map((tok) => (
                <Input
                  key={tok}
                  label={tokenLabel(tok)}
                  value={varModal.values[tok] ?? ""}
                  onChange={(e) =>
                    setVarModal((vm) =>
                      vm
                        ? {
                            ...vm,
                            values: {
                              ...vm.values,
                              [tok]: e.target.value,
                            },
                          }
                        : null,
                    )
                  }
                />
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setVarModal(null)}
              >
                Cancel
              </Button>
              <Button type="button" variant="primary" onClick={confirmVariables}>
                Insert
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {saveModal ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-neutral-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
              Save to my library
            </h3>
            <div className="mt-3 space-y-2">
              <Input
                label="Title"
                value={saveModal.title}
                onChange={(e) =>
                  setSaveModal((m) =>
                    m ? { ...m, title: e.target.value } : null,
                  )
                }
              />
              <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
                Category
              </label>
              <select
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
                value={
                  SAVE_CATEGORY_OPTIONS.includes(saveModal.category)
                    ? saveModal.category
                    : "Other"
                }
                onChange={(e) =>
                  setSaveModal((m) =>
                    m ? { ...m, category: e.target.value } : null,
                  )
                }
              >
                {SAVE_CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSaveModal(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => void confirmSaveClause()}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
