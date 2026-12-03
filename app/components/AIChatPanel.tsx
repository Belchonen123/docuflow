"use client";

import { Modal } from "@/app/components/ui/Modal";
import { useToast } from "@/app/components/ToastProvider";
import { cn } from "@/app/lib/cn";
import { resolveClauseNavigation } from "@/app/lib/clauseNavigation";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import ReactMarkdown from "react-markdown";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const STARTERS = [
  "Summarize the key terms",
  "What are the biggest risks?",
  "Are there any unusual clauses?",
  "Walk me through the obligations",
] as const;

type Props = {
  documentId: Id<"documents">;
  document: Doc<"documents">;
  viewerEmail: string;
  signingRecipientId?: Id<"recipients">;
  signingToken?: string;
  onNavigateToClause?: (clauseTitle: string, pdfPage: number) => void;
  variant?: "sidebar" | "drawer";
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  className?: string;
};

export function AIChatPanel({
  documentId,
  document,
  viewerEmail,
  signingRecipientId,
  signingToken,
  onNavigateToClause,
  variant = "sidebar",
  drawerOpen = true,
  onCloseDrawer,
  className,
}: Props) {
  const toast = useToast();
  const messages = useQuery(api.chat.listAiChatMessages, {
    documentId,
    viewerEmail,
    signingRecipientId,
  });

  const quotaCreator = useQuery(api.documents.getRewriteQuota, {
    documentId,
  });

  const quotaSigner = useQuery(api.documents.getAiUsageBudget, {
    documentId,
    viewerEmail,
    signingRecipientId,
  });

  const quota = signingRecipientId === undefined ? quotaCreator : quotaSigner;

  const sendChat = useAction(api.aiChat.sendChatMessage);
  const clearMut = useMutation(api.chat.clearAiChatConversation);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const keyTerms = document.aiAnalysis?.keyTerms ?? [];
  const pageCount = document.pageCount ?? 1;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages?.length, busy]);

  const handleSend = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || busy) return;
      if (quota !== undefined && quota !== null && quota.remaining <= 0) {
        toast.error("Daily AI budget reached (50 ops/doc, UTC day).");
        return;
      }

      setBusy(true);
      setInput("");
      try {
        const out = await sendChat({
          documentId,
          content: t,
          authorEmail: viewerEmail,
          authorRecipientId: signingRecipientId,
          signingToken,
        });

        if (!out.ok) {
          if (out.error === "quota") {
            toast.error("Daily AI budget reached (50 ops/doc, UTC day).");
          } else if (out.error === "unauthorized") {
            toast.error("You’re not allowed to post here.");
          } else {
            toast.error(out.message ?? "Could not send message.");
          }
          return;
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Chat failed.");
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      documentId,
      quota,
      sendChat,
      signingRecipientId,
      signingToken,
      toast,
      viewerEmail,
    ],
  );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSend(input);
  };

  const doClear = async () => {
    try {
      await clearMut({
        documentId,
        viewerEmail,
        signingRecipientId,
      });
      setConfirmClear(false);
      toast.success("Conversation cleared.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not clear.");
    }
  };

  const inner = (
    <div
      className={cn(
        "flex min-h-0 flex-col bg-white dark:bg-zinc-950",
        variant === "drawer" ? "max-h-[calc(90vh-52px)]" : "h-full",
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
            Ask about this document
          </h3>
          <p className="text-[11px] text-neutral-500 dark:text-zinc-500">
            {quota === undefined || quota === null
              ? "…"
              : `${quota.count}/${quota.limit} AI ops today (shared)`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded-md px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            onClick={() => setConfirmClear(true)}
          >
            Clear
          </button>
          {variant === "drawer" ? (
            <button
              type="button"
              className="rounded-md px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-zinc-400 dark:hover:bg-zinc-800 md:hidden"
              onClick={() => onCloseDrawer?.()}
              aria-label="Close chat"
            >
              ✕
            </button>
          ) : null}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3"
      >
        {messages === undefined ? (
          <p className="text-xs text-neutral-500">Loading messages…</p>
        ) : messages.length === 0 && !busy ? (
          <div className="space-y-2">
            <p className="text-xs text-neutral-600 dark:text-zinc-400">
              Ask anything about this agreement — answers use the stored document
              text and AI analysis.
            </p>
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void handleSend(s)}
                  className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-medium text-neutral-800 transition-colors hover:bg-neutral-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages?.map((m) => {
          const isUser = m.role === "user";

          return (
            <div
              key={m._id}
              className={cn(
                "flex w-full",
                isUser ? "justify-end" : "justify-start",
              )}
            >
              <div
                className={cn(
                  "max-w-[95%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                  isUser
                    ? "bg-blue-50 text-neutral-900 dark:bg-blue-950/50 dark:text-zinc-100"
                    : "border border-neutral-100 bg-neutral-50 text-neutral-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100",
                )}
              >
                {isUser ? (
                  <p className="whitespace-pre-wrap">{m.content}</p>
                ) : (
                  <div className="text-sm text-neutral-800 dark:text-zinc-100 [&_p]:my-1.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:mb-2 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_strong]:font-semibold [&_em]:italic">
                    <ReactMarkdown
                      components={{
                        code(props) {
                          const { children } = props;
                          return (
                            <span className="rounded bg-neutral-200/80 px-1 text-[0.85em] dark:bg-zinc-800">
                              {children}
                            </span>
                          );
                        },
                        pre({ children }) {
                          return <div className="text-sm">{children}</div>;
                        },
                      }}
                    >
                      {m.content}
                    </ReactMarkdown>
                  </div>
                )}
                {!isUser ? (
                  <ClauseChips
                    content={m.content}
                    keyTerms={keyTerms}
                    analysis={document.aiAnalysis}
                    pageCount={pageCount}
                    onPick={(title, page) => onNavigateToClause?.(title, page)}
                  />
                ) : null}
              </div>
            </div>
          );
        })}

        {busy ? (
          <div className="flex justify-start">
            <div className="rounded-2xl border border-neutral-100 bg-neutral-50 px-3 py-2 text-xs text-neutral-500 dark:border-zinc-800 dark:bg-zinc-900">
              Thinking…
            </div>
          </div>
        ) : null}
      </div>

      <form
        onSubmit={onSubmit}
        className="shrink-0 border-t border-neutral-200 bg-white px-3 py-3 pb-[max(env(safe-area-inset-bottom),env(keyboard-inset-height,0px))] dark:border-zinc-800 dark:bg-zinc-950"
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about this document…"
            className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none ring-brand-500 focus:ring-2 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            disabled={busy}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="shrink-0 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-500 dark:hover:bg-brand-600"
          >
            Send
          </button>
        </div>
      </form>

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        titleId="clear-chat-title"
        panelClassName="max-w-md p-6"
      >
          <h2
            id="clear-chat-title"
            className="text-lg font-semibold text-neutral-900 dark:text-zinc-100"
          >
            Clear conversation?
          </h2>
          <p className="mt-2 text-sm text-neutral-600 dark:text-zinc-400">
            This removes all messages in this thread for this document. This
            cannot be undone.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              onClick={() => void doClear()}
            >
              Clear
            </button>
          </div>
        </Modal>
    </div>
  );

  if (variant === "drawer") {
    if (!drawerOpen) return null;
    return (
      <>
        <button
          type="button"
          className="fixed inset-0 z-[120] bg-black/40"
          aria-label="Dismiss chat"
          onClick={() => onCloseDrawer?.()}
        />
        <div
          className={cn(
            "fixed inset-x-0 bottom-0 z-[130] flex max-h-[90vh] flex-col rounded-t-2xl border border-neutral-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950",
            className,
          )}
        >
          <button
            type="button"
            className="flex min-h-[44px] shrink-0 cursor-grab touch-manipulation items-center justify-center border-b border-neutral-100 bg-neutral-50 py-2 dark:border-zinc-800 dark:bg-zinc-900"
            onClick={() => onCloseDrawer?.()}
            aria-label="Close chat drawer"
          >
            <span className="h-1 w-10 shrink-0 rounded-full bg-neutral-300 dark:bg-zinc-600" />
          </button>
          <div className="min-h-0 flex-1 overflow-hidden">{inner}</div>
        </div>
      </>
    );
  }

  return <div className={cn("flex min-h-0 flex-col", className)}>{inner}</div>;
}

function ClauseChips({
  content,
  keyTerms,
  analysis,
  pageCount,
  onPick,
}: {
  content: string;
  keyTerms: string[];
  analysis: Doc<"documents">["aiAnalysis"];
  pageCount: number;
  onPick: (title: string, page: number) => void;
}) {
  const hits = useMemo(() => {
    const lower = content.toLowerCase();
    const out: string[] = [];
    for (const kt of keyTerms) {
      const t = kt.trim();
      if (t.length < 2) continue;
      if (lower.includes(t.toLowerCase())) out.push(t);
    }
    return out.slice(0, 8);
  }, [content, keyTerms]);

  if (hits.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-neutral-200/80 pt-2 dark:border-zinc-700">
      <span className="w-full text-[10px] font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
        Jump to clause
      </span>
      {hits.map((t, idx) => (
        <button
          key={`${t}-${idx}`}
          type="button"
          onClick={() => {
            const nav = resolveClauseNavigation(analysis, t, pageCount);
            if (nav) onPick(nav.clauseTitle, nav.pdfPage);
          }}
          className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-900 hover:bg-brand-100 dark:bg-brand-950/60 dark:text-brand-100 dark:hover:bg-brand-900/80"
        >
          {t}
        </button>
      ))}
    </div>
  );
}
