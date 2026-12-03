"use client";

import Link from "next/link";
import { useEffect } from "react";

type Props = {
  open: boolean;
  onClose: () => void;
  creatorEmail: string;
};

const FAQ = [
  {
    q: "What does it mean to e-sign?",
    a: "E-signing means you consent using electronic symbols or clicks tied to this document and your identity, instead of ink on paper.",
  },
  {
    q: "Is my e-signature legally binding?",
    a: "In many jurisdictions electronic signatures can carry the same legal effect as handwritten ones when requirements are met — but specific matters depend on local law and how this envelope was sent.",
  },
  {
    q: "Can I decline?",
    a: "Yes. If you do not agree with the terms or cannot complete the fields, use Decline or close the page without submitting.",
  },
  {
    q: "Who can see my signature?",
    a: "Usually the document creator and parties named in the workflow can view submissions; internal handling follows the sender’s privacy practices.",
  },
  {
    q: "What if I find a mistake?",
    a: "Stop before submitting and contact the sender to fix the document. After signing, changes typically require a new version from the sender.",
  },
  {
    q: "How do I save a copy?",
    a: "After you finish, download the signed PDF from the confirmation page if offered. You can also save the email link only if that remains valid.",
  },
] as const;

export function SignerHelpDrawer({ open, onClose, creatorEmail }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-[130] bg-black/30 backdrop-blur-[1px]"
        aria-label="Close help"
        onClick={onClose}
      />
      <aside
        className="fixed right-0 top-0 z-[131] flex h-full w-[min(22rem,96vw)] flex-col border-l border-neutral-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="signer-help-title"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
          <h2 id="signer-help-title" className="text-base font-semibold text-neutral-900">
            Help & FAQs
          </h2>
          <button
            type="button"
            className="rounded-lg px-2 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <dl className="space-y-5 text-sm text-neutral-700">
            {FAQ.map((item) => (
              <div key={item.q}>
                <dt className="font-semibold text-neutral-900">{item.q}</dt>
                <dd className="mt-1 leading-relaxed">{item.a}</dd>
              </div>
            ))}
            <div>
              <dt className="font-semibold text-neutral-900">
                Who do I contact about this document?
              </dt>
              <dd className="mt-1 leading-relaxed">
                Reach out to the person who sent this envelope:{" "}
                <Link
                  className="font-medium text-blue-700 underline hover:text-blue-800"
                  href={`mailto:${encodeURIComponent(creatorEmail)}`}
                >
                  {creatorEmail}
                </Link>
                .
              </dd>
            </div>
          </dl>
        </div>
      </aside>
    </>
  );
}
