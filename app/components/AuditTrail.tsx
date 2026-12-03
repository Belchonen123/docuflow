"use client";

import { formatRelativeTime } from "@/app/lib/time";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useState } from "react";

const KNOWN_EVENTS: Record<string, string> = {
  "document.created": "Document created",
  "document.created_via_ai_draft": "Created via AI draft",
  "document.sent": "Document sent",
  "document.signing_mode_changed": "Signing mode changed",
  "document.completed": "Document completed",
  "document.downloaded": "Document downloaded",
  "document.voided": "Document voided",
  "certificate.generated": "Certificate generated",
  "certificate.regenerated": "Certificate regenerated",
  "certificate.downloaded": "Certificate downloaded",
  "recipient.added": "Recipient added",
  "recipient.notified": "Signing invitation sent",
  "recipient.sms_notified": "SMS notification sent",
  "recipient.viewed": "Recipient opened document",
  "recipient.signed": "Recipient signed",
  "recipient.reminder_sent": "Signing reminder sent",
  "field.removed": "Field removed",
};

function humanizeEvent(raw: string): string {
  return (
    KNOWN_EVENTS[raw] ??
    raw
      .replace(/\./g, " / ")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function truncateIp(ip?: string): string | undefined {
  if (!ip || ip.length === 0) return undefined;
  return ip.length <= 14 ? ip : `${ip.slice(0, 12)}...`;
}

export function AuditTrail({
  events,
  recipientNameById,
  creatorLabel,
}: {
  events: Doc<"auditLog">[];
  recipientNameById: Map<string, string>;
  creatorLabel: string;
}) {
  const [open, setOpen] = useState(false);

  if (events.length === 0) {
    return null;
  }

  return (
    <section className="mt-10 rounded-xl border border-neutral-200 bg-white shadow-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Activity
        <svg
          className={`h-5 w-5 shrink-0 text-neutral-500 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open ? (
        <ul className="divide-y divide-neutral-100 border-t border-neutral-100 px-4 py-2">
          {events.map((e) => {
            const actor = e.recipientId
              ? recipientNameById.get(String(e.recipientId)) ?? "Recipient"
              : creatorLabel;
            const ip = truncateIp(e.ipAddress);

            return (
              <li key={e._id} className="py-3 text-sm">
                <p className="font-medium text-neutral-900">
                  {humanizeEvent(e.event)}
                </p>
                <p className="mt-0.5 text-xs text-neutral-600">
                  <span>{actor}</span>
                  <span className="text-neutral-400"> · </span>
                  <time dateTime={new Date(e.timestamp).toISOString()}>
                    {formatRelativeTime(e.timestamp)}
                  </time>
                  {ip ? (
                    <>
                      <span className="text-neutral-400"> · </span>
                      <span className="font-mono text-neutral-500" title={e.ipAddress}>
                        {ip}
                      </span>
                    </>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
