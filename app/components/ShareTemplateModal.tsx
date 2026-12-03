"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Modal } from "@/app/components/ui/Modal";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";

function appBaseUrl(): string {
  if (typeof window !== "undefined") {
    return window.location.origin.replace(/\/$/, "");
  }
  return (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
}

type Props = {
  open: boolean;
  onClose: () => void;
  templateId: Id<"templates"> | null;
};

export function ShareTemplateModal({ open, onClose, templateId }: Props) {
  const toast = useToast();
  const detail = useQuery(
    api.templates.getTemplate,
    open && templateId ? { templateId } : "skip",
  );
  const shareTemplate = useMutation(api.templates.shareTemplate);
  const revokeShare = useMutation(api.templates.revokeShare);
  const setShareLinkEnabled = useMutation(api.templates.setShareLinkEnabled);
  const appendSharedEmails = useMutation(api.templates.appendSharedEmails);

  const [token, setToken] = useState<string | null>(null);
  const [linkEnabled, setLinkEnabled] = useState(true);
  const [emailInput, setEmailInput] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !templateId) return;
    const tid = templateId;

    let cancelled = false;

    async function ensureToken() {
      if (detail === undefined) return;
      if (detail === null) {
        setToken(null);
        return;
      }
      setLinkEnabled(detail.shareLinkEnabled !== false);
      if (detail.shareToken?.trim()) {
        setToken(detail.shareToken.trim());
        return;
      }
      setBusy(true);
      try {
        const r = await shareTemplate({ templateId: tid });
        if (!cancelled) setToken(r.token);
      } catch (e) {
        if (!cancelled) {
          toast.error(
            e instanceof Error ? e.message : "Could not enable sharing.",
          );
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    }

    void ensureToken();
    return () => {
      cancelled = true;
    };
  }, [open, templateId, detail, shareTemplate, toast]);

  const fullLink =
    token && appBaseUrl()
      ? `${appBaseUrl()}/templates/shared/${encodeURIComponent(token)}`
      : "";

  const copyLink = useCallback(async () => {
    if (!fullLink) return;
    try {
      await navigator.clipboard.writeText(fullLink);
      toast.success("Link copied.");
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  }, [fullLink, toast]);

  const togglePublic = async (enabled: boolean) => {
    if (!templateId) return;
    setBusy(true);
    try {
      await setShareLinkEnabled({ templateId, enabled });
      setLinkEnabled(enabled);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!templateId) return;
    if (
      !window.confirm(
        "Revoke the share link? Anyone with the old link will no longer have access.",
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await revokeShare({ templateId });
      setToken(null);
      onClose();
      toast.success("Share link revoked.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not revoke.");
    } finally {
      setBusy(false);
    }
  };

  const addEmails = async () => {
    if (!templateId || !emailInput.trim()) return;
    const parts = emailInput
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setBusy(true);
    try {
      await appendSharedEmails({ templateId, emails: parts });
      setEmailInput("");
      toast.success("Emails saved for reference.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save emails.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open && templateId !== null}
      onClose={() => !busy && onClose()}
      titleId="share-template-title"
      closeOnOverlayClick={!busy}
      panelClassName="max-w-lg overflow-y-auto p-6 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <h2
        id="share-template-title"
        className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-zinc-100"
      >
        Share template
      </h2>
      <p className="mt-1 text-sm text-neutral-600 dark:text-zinc-400">
        Anyone with the link can preview this template. Creating documents still
        requires signing in.
      </p>

      <div className="mt-6 space-y-4">
        <div>
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Public link
          </span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={busy && !fullLink ? "Generating…" : fullLink}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <Button
              type="button"
              variant="secondary"
              disabled={busy || !fullLink}
              onClick={() => void copyLink()}
            >
              Copy
            </Button>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-neutral-200 p-3 dark:border-zinc-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={linkEnabled}
            disabled={busy || !token}
            onChange={(e) => void togglePublic(e.target.checked)}
          />
          <span className="text-sm text-neutral-800 dark:text-zinc-200">
            Allow anyone with the link to view this template
          </span>
        </label>

        <div>
          <span className="mb-1 block text-sm font-medium text-neutral-700 dark:text-zinc-300">
            Colleague emails (optional)
          </span>
          <p className="mb-2 text-xs text-neutral-500 dark:text-zinc-500">
            Stored for your records only — permissions are not enforced yet.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="name@company.com"
              disabled={busy}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addEmails();
                }
              }}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void addEmails()}
            >
              Add
            </Button>
          </div>
          {detail?.sharedWithEmails && detail.sharedWithEmails.length > 0 ? (
            <ul className="mt-2 text-xs text-neutral-600 dark:text-zinc-400">
              {detail.sharedWithEmails.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-neutral-100 pt-4 dark:border-zinc-700">
        <Button
          type="button"
          variant="ghost"
          className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          disabled={busy}
          onClick={() => void revoke()}
        >
          Revoke link
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}
