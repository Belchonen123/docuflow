"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Input } from "@/app/components/ui/Input";
import { Modal } from "@/app/components/ui/Modal";
import { hashKbaAnswerForSave } from "@/app/lib/hash";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { generateAccessToken } from "@/app/lib/token";
import { useUndoStack } from "@/app/lib/undoStack";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useState } from "react";

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

type VerificationChoice = "none" | "sms" | "kba";

type Props = {
  documentId: Id<"documents">;
  open: boolean;
  onClose: () => void;
};

export function AddRecipientModal({ documentId, open, onClose }: Props) {
  const toast = useToast();
  const addRecipient = useMutation(api.documents.addRecipient);
  const removeRecipient = useMutation(api.documents.removeRecipient);
  const smsStatus = useQuery(api.identityVerification.smsConfigurationStatus);
  const { push: pushUndo } = useUndoStack();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [verification, setVerification] = useState<VerificationChoice>("none");
  const [kbaQuestion, setKbaQuestion] = useState("");
  const [kbaAnswer, setKbaAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setName("");
    setEmail("");
    setPhone("");
    setVerification("none");
    setKbaQuestion("");
    setKbaAnswer("");
    setError(null);
  }, []);

  const handleClose = useCallback(() => {
    if (!submitting) {
      reset();
      onClose();
    }
  }, [onClose, reset, submitting]);

  const smsOk = smsStatus?.configured ?? false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setError("Name is required.");
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (verification === "sms") {
      if (!trimmedPhone) {
        setError("SMS verification requires a phone number.");
        return;
      }
      if (!smsOk) {
        setError("SMS is not configured for this project.");
        return;
      }
    }
    if (verification === "kba") {
      const q = kbaQuestion.trim();
      const a = kbaAnswer.trim();
      if (!q || !a) {
        setError("Enter both a security question and answer.");
        return;
      }
    }

    setSubmitting(true);
    let newRecipientId: Id<"recipients"> | null = null;
    try {
      let verificationKbaAnswerHash: string | undefined;
      if (verification === "kba") {
        verificationKbaAnswerHash = await hashKbaAnswerForSave(
          kbaAnswer.trim(),
        );
      }

      await pushUndo({
        label: "Add recipient",
        do: async () => {
          newRecipientId = await addRecipient({
            documentId,
            name: trimmedName,
            email: trimmedEmail,
            phone: trimmedPhone || undefined,
            accessToken: generateAccessToken(),
            ...(verification === "none"
              ? {}
              : verification === "sms"
                ? {
                    verificationMethod: "sms" as const,
                  }
                : {
                    verificationMethod: "kba" as const,
                    verificationKbaQuestion: kbaQuestion.trim(),
                    verificationKbaAnswerHash: verificationKbaAnswerHash!,
                  }),
          });
          reset();
          onClose();
        },
        undo: async () => {
          if (newRecipientId) {
            await removeRecipient({ recipientId: newRecipientId });
          }
        },
      });
    } catch (err) {
      toast.error(
        err instanceof Error
          ? (err.message ?? "Something went wrong")
          : "Could not add recipient.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      titleId="add-recipient-title"
      closeOnOverlayClick={!submitting}
      panelClassName="max-w-md p-6"
    >
      <h2
        id="add-recipient-title"
        className="text-lg font-semibold tracking-tight text-neutral-900"
      >
        Add recipient
      </h2>
      <p className="mt-1 prose-tight">
        Signers are notified in order when you send the document.
      </p>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
        <Input
          label="Name"
          required
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={submitting}
          autoComplete="name"
        />
        <Input
          label="Email"
          required
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={submitting}
        />
        <Input
          label={
            <>
              Phone{" "}
              <span className="font-normal text-neutral-500">
                {verification === "sms" ? "(required)" : "(optional)"}
              </span>
            </>
          }
          type="tel"
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={submitting}
        />

        <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
            Verification
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Require this signer to verify identity before opening the signing
            session.
          </p>
          <div className="mt-3 space-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="add-verif"
                checked={verification === "none"}
                onChange={() => setVerification("none")}
                disabled={submitting}
              />
              None (default)
            </label>
            <label
              className={`flex cursor-pointer items-center gap-2 text-sm ${!smsOk ? "opacity-60" : ""}`}
              title={!smsOk ? "Configure SMS to enable" : undefined}
            >
              <input
                type="radio"
                name="add-verif"
                checked={verification === "sms"}
                onChange={() => setVerification("sms")}
                disabled={submitting || !smsOk}
              />
              SMS code {!smsOk ? "(SMS not configured)" : ""}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="add-verif"
                checked={verification === "kba"}
                onChange={() => setVerification("kba")}
                disabled={submitting}
              />
              Security question
            </label>
          </div>

          {verification === "kba" ? (
            <div className="mt-4 space-y-3 border-t border-neutral-200 pt-3">
              <Input
                label="Question"
                value={kbaQuestion}
                onChange={(e) => setKbaQuestion(e.target.value)}
                disabled={submitting}
              />
              <Input
                label="Answer"
                type="password"
                value={kbaAnswer}
                onChange={(e) => setKbaAnswer(e.target.value)}
                disabled={submitting}
                autoComplete="new-password"
              />
              <p className="text-[11px] text-neutral-500">
                The answer is stored only as a hash; plaintext is never saved.
              </p>
            </div>
          ) : null}
        </div>

        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={handleClose}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            disabled={submitting}
          >
            {submitting ? "Adding…" : "Add recipient"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
