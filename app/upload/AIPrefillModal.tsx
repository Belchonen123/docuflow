"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Modal } from "@/app/components/ui/Modal";
import { api } from "@/convex/_generated/api";
import { useAction } from "convex/react";
import { useCallback, useState } from "react";

/** Matches normalized shape returned by Convex `prefillFromContext`. */
export type AIPrefillApplyResult = {
  title: string | null;
  recipients: Array<{
    name: string;
    email: string;
    phone: string | null;
    role: string;
  }>;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onApply: (result: AIPrefillApplyResult) => void;
};

export function AIPrefillModal({ open, onClose, onApply }: Props) {
  const toast = useToast();
  const prefillFromContext = useAction(api.aiPrefill.prefillFromContext);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setText("");
    setError(null);
    setBusy(false);
  }, []);

  const handleClose = useCallback(() => {
    if (!busy) {
      reset();
      onClose();
    }
  }, [busy, onClose, reset]);

  const submit = async () => {
    const trimmed = text.trim();
    if (trimmed.length < 12) {
      setError("Add a bit more context so we can infer names and emails.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await prefillFromContext({ context: trimmed });
      if (!result || (!result.title && result.recipients.length === 0)) {
        toast.warning(
          "We couldn't pull a title or recipients from that. Try adding names and email addresses explicitly.",
        );
        return;
      }
      onApply(result);
      reset();
      onClose();
    } catch (e) {
      toast.error(
        e instanceof Error
          ? (e.message ?? "Something went wrong")
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      titleId="ai-prefill-title"
      closeOnOverlayClick={!busy}
      overlayClassName="backdrop-blur-[1px]"
      panelClassName="max-w-xl flex-col rounded-2xl border-violet-100 p-6"
    >
      <h2
        id="ai-prefill-title"
        className="text-lg font-semibold tracking-tight text-neutral-900"
      >
        Pre-fill from context
      </h2>
      <p className="mt-1 prose-tight">
        Paste background — we&apos;ll suggest a document title and who should
        sign. You can edit everything before you send.
      </p>

      <label className="mt-5 flex min-h-0 flex-1 flex-col gap-2">
        <span className="text-sm font-medium text-neutral-700">Context</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
          rows={12}
          placeholder="Paste an email thread, meeting notes, or describe what you're sending..."
          className="min-h-[220px] w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50/80 px-3 py-2 text-sm text-neutral-900 outline-none ring-violet-600 placeholder:text-neutral-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 disabled:opacity-60"
        />
      </label>

      {error ? (
        <p
          className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex justify-end gap-2 border-t border-neutral-100 pt-4">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={handleClose}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          className="bg-violet-600 hover:bg-violet-700 active:bg-violet-800 focus-visible:ring-violet-500"
          loading={busy}
          disabled={busy}
          onClick={() => void submit()}
        >
          Generate suggestions
        </Button>
      </div>
    </Modal>
  );
}
