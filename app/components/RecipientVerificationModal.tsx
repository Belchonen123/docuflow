"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Input } from "@/app/components/ui/Input";
import { Modal } from "@/app/components/ui/Modal";
import { hashKbaAnswerForSave } from "@/app/lib/hash";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";

type RecipientDoc = Doc<"recipients">;

type Props = {
  recipient: RecipientDoc | null;
  open: boolean;
  onClose: () => void;
};

export function RecipientVerificationModal({
  recipient,
  open,
  onClose,
}: Props) {
  const toast = useToast();
  const smsStatus = useQuery(api.identityVerification.smsConfigurationStatus);
  const updateSettings = useMutation(
    api.identityVerification.updateRecipientVerificationByCreator,
  );
  const unlockMut = useMutation(
    api.identityVerification.unlockRecipientVerification,
  );

  const [method, setMethod] = useState<"none" | "sms" | "kba">("none");
  const [phone, setPhone] = useState("");
  const [kbaQ, setKbaQ] = useState("");
  const [kbaPlain, setKbaPlain] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !recipient) return;
    const m = recipient.verificationMethod ?? "none";
    if (m === "sms") setMethod("sms");
    else if (m === "kba") setMethod("kba");
    else setMethod("none");
    setPhone(recipient.phone ?? "");
    setKbaQ(recipient.verificationKbaQuestion ?? "");
    setKbaPlain("");
  }, [open, recipient]);

  const handleClose = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  const handleUnlock = async () => {
    if (!recipient) return;
    setBusy(true);
    try {
      await unlockMut({ recipientId: recipient._id });
      toast.success("Verification unlocked.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not unlock.");
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient) return;
    setBusy(true);
    try {
      if (method === "none") {
        await updateSettings({
          recipientId: recipient._id,
          verificationMethod: "none",
        });
      } else if (method === "sms") {
        const p = phone.trim();
        if (!p) {
          toast.error("Phone number is required for SMS verification.");
          setBusy(false);
          return;
        }
        await updateSettings({
          recipientId: recipient._id,
          verificationMethod: "sms",
          phone: p,
        });
      } else {
        const q = kbaQ.trim();
        let hash = recipient.verificationKbaAnswerHash;
        if (kbaPlain.trim()) {
          hash = await hashKbaAnswerForSave(kbaPlain);
        }
        if (!q || !hash) {
          toast.error("Enter a security question and answer.");
          setBusy(false);
          return;
        }
        await updateSettings({
          recipientId: recipient._id,
          verificationMethod: "kba",
          verificationKbaQuestion: q,
          verificationKbaAnswerHash: hash,
        });
      }
      toast.success("Verification settings saved.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const smsOk = smsStatus?.configured ?? false;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      titleId="recipient-verify-modal-title"
      closeOnOverlayClick={!busy}
      panelClassName="max-w-md p-6"
    >
      <h2
        id="recipient-verify-modal-title"
        className="text-lg font-semibold text-neutral-900"
      >
        Identity verification
      </h2>
      <p className="mt-1 text-sm text-neutral-600">
        {recipient?.name} — require this signer to verify before signing.
      </p>

      {recipient?.verificationLocked ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p>This recipient is locked after failed attempts.</p>
          <Button
            type="button"
            variant="secondary"
            className="mt-2"
            loading={busy}
            onClick={() => void handleUnlock()}
          >
            Unlock verification
          </Button>
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSave(e)} className="mt-6 space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            Method
          </legend>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="radio"
              name="vmethod"
              checked={method === "none"}
              onChange={() => setMethod("none")}
              disabled={busy}
            />
            None
          </label>
          <label
            className={`flex cursor-pointer items-center gap-2 text-sm ${!smsOk ? "opacity-60" : ""}`}
            title={!smsOk ? "Configure SMS to enable" : undefined}
          >
            <input
              type="radio"
              name="vmethod"
              checked={method === "sms"}
              onChange={() => setMethod("sms")}
              disabled={busy || !smsOk}
            />
            SMS code {!smsOk ? "(SMS not configured)" : ""}
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="radio"
              name="vmethod"
              checked={method === "kba"}
              onChange={() => setMethod("kba")}
              disabled={busy}
            />
            Security question
          </label>
        </fieldset>

        {method === "sms" ? (
          <Input
            label="Phone (E.164 recommended)"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={busy}
            autoComplete="tel"
          />
        ) : null}

        {method === "kba" ? (
          <>
            <Input
              label="Question"
              value={kbaQ}
              onChange={(e) => setKbaQ(e.target.value)}
              disabled={busy}
            />
            <Input
              label={
                recipient?.verificationKbaAnswerHash
                  ? "Answer (leave blank to keep current)"
                  : "Answer"
              }
              type="password"
              value={kbaPlain}
              onChange={(e) => setKbaPlain(e.target.value)}
              disabled={busy}
              autoComplete="new-password"
            />
          </>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={handleClose}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
