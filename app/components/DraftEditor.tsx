"use client";

import { ClauseSidebar } from "@/app/components/ClauseSidebar";
import type { DraftEditorHandle } from "@/app/components/draftEditorHandle";
import { clausePlainTextToHtml, escapeHtml } from "@/app/lib/draftHtml";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from "react";

export type { DraftEditorHandle };

type Props = {
  initialArticleHtml: string;
  sidebarDescription: string;
  defaultVariableValues?: Record<string, string>;
  userEmail: string;
};

function maxSectionNumber(html: string): number {
  if (typeof document === "undefined") return 0;
  const div = document.createElement("div");
  div.innerHTML = html;
  let max = 0;
  for (const el of div.querySelectorAll("h2, h3")) {
    const raw = (el.textContent || "").trim();
    const m = raw.match(/^(\d+)\s*[\.)]\s*/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

function categoryHeadingPresent(html: string, category: string): boolean {
  const words = category.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  if (typeof document === "undefined") return false;
  const div = document.createElement("div");
  div.innerHTML = html;
  for (const el of div.querySelectorAll("h2, h3")) {
    const t = (el.textContent || "").toUpperCase();
    if (words.every((w) => t.includes(w.toUpperCase()))) return true;
  }
  return false;
}

function insertHtmlIntoEditable(editor: HTMLElement, html: string): void {
  editor.focus();
  const sel = window.getSelection();
  if (!sel) return;

  let range: Range;
  if (
    sel.rangeCount === 0 ||
    !editor.contains(sel.anchorNode)
  ) {
    const article = editor.querySelector("article");
    const anchor = article ?? editor;
    range = document.createRange();
    range.selectNodeContents(anchor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) {
      const article = editor.querySelector("article");
      const anchor = article ?? editor;
      range = document.createRange();
      range.selectNodeContents(anchor);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  const succeeded = document.execCommand("insertHTML", false, html);
  if (!succeeded) {
    range.deleteContents();
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    range.insertNode(tpl.content);
  }
}

export const DraftEditor = forwardRef<DraftEditorHandle, Props>(
  function DraftEditor(
    {
      initialArticleHtml,
      sidebarDescription,
      defaultVariableValues = {},
      userEmail,
    },
    ref,
  ) {
    const editorRef = useRef<HTMLDivElement>(null);
    const [descOpen, setDescOpen] = useState(true);

    const insertClauseImpl = useCallback(
      (plainText: string, opts?: { category?: string }) => {
        const editor = editorRef.current;
        if (!editor) return;
        const trimmed = plainText.trim();
        if (!trimmed) return;

        const inner = editor.innerHTML;
        let prefix = "";
        const spacer = "<p><br></p>";
        const cat = opts?.category?.trim();
        if (cat && !categoryHeadingPresent(inner, cat)) {
          const n = maxSectionNumber(inner) + 1;
          const label = cat.toUpperCase();
          prefix = `${spacer}<h2>${n}. ${escapeHtml(label)}</h2>`;
        }

        const clauseHtml = clausePlainTextToHtml(trimmed);
        insertHtmlIntoEditable(editor, prefix + clauseHtml);
      },
      [],
    );

    useImperativeHandle(ref, () => ({
      getHtml: () => editorRef.current?.innerHTML ?? "",
      insertClause: insertClauseImpl,
    }));

    useEffect(() => {
      if (!editorRef.current) return;
      editorRef.current.innerHTML = initialArticleHtml;
    }, [initialArticleHtml]);

    const runFormat = (cmd: string, val?: string) => {
      editorRef.current?.focus();
      document.execCommand(cmd, false, val);
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        runFormat("bold");
      } else if (mod && e.key.toLowerCase() === "i") {
        e.preventDefault();
        runFormat("italic");
      }
    };

    return (
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
        <div className="min-w-0 flex-1 flex flex-col">
          <div className="mb-3 flex flex-wrap gap-2 border-b border-neutral-200 pb-3 dark:border-zinc-700">
            <button
              type="button"
              className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold dark:border-zinc-600 dark:bg-zinc-900"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("bold")}
            >
              Bold
            </button>
            <button
              type="button"
              className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold dark:border-zinc-600 dark:bg-zinc-900"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("italic")}
            >
              Italic
            </button>
            <button
              type="button"
              className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold dark:border-zinc-600 dark:bg-zinc-900"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("insertUnorderedList")}
            >
              Bullets
            </button>
            <button
              type="button"
              className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold dark:border-zinc-600 dark:bg-zinc-900"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("insertOrderedList")}
            >
              Numbered
            </button>
            <span className="ml-auto text-[11px] text-neutral-500 dark:text-zinc-500">
              ⌘B bold · ⌘I italic
            </span>
          </div>
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onKeyDown={onKeyDown}
            className="draft-editor-surface max-h-[min(70vh,720px)] min-h-[420px] overflow-y-auto rounded-lg border border-neutral-200 bg-white px-10 py-12 shadow-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>

        <div className="flex w-full shrink-0 flex-col gap-4 xl:w-[300px] xl:max-w-[300px]">
          <aside className="min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 dark:border-zinc-700 dark:bg-zinc-900/50">
            <button
              type="button"
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-semibold text-neutral-800 dark:text-zinc-200"
              onClick={() => setDescOpen((o) => !o)}
            >
              Your description
              <span aria-hidden>{descOpen ? "−" : "+"}</span>
            </button>
            {descOpen ? (
              <div className="max-h-[min(40vh,320px)] overflow-y-auto border-t border-neutral-200 px-3 py-3 text-sm leading-relaxed text-neutral-700 dark:border-zinc-700 dark:text-zinc-300">
                {sidebarDescription || "—"}
              </div>
            ) : null}
          </aside>

          <ClauseSidebar
            editorRef={ref as RefObject<DraftEditorHandle | null>}
            userEmail={userEmail}
            defaultVariableValues={defaultVariableValues}
          />
        </div>
      </div>
    );
  },
);
