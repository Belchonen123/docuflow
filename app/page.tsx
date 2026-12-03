"use client";

import { buttonVariants } from "@/app/components/ui/Button";
import { Input } from "@/app/components/ui/Input";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useQuery } from "convex/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ConvexStaleLoadingHint } from "@/app/components/ConvexStaleLoadingHint";
import { DocumentList } from "./components/DocumentList";

type Tab = "all" | "draft" | "sent" | "completed" | "expired";

function matchesTab(doc: Doc<"documents">, tab: Tab): boolean {
  if (tab === "all") return true;
  if (tab === "draft") return doc.status === "draft";
  if (tab === "sent") {
    return doc.status === "sent" || doc.status === "partially_signed";
  }
  if (tab === "completed") return doc.status === "completed";
  if (tab === "expired") return doc.status === "expired";
  return false;
}

function dashboardNextAction(row: {
  document: Doc<"documents">;
  recipients: Doc<"recipients">[];
}): { label: string; detail: string; href: string } {
  const doc = row.document;
  if (doc.status === "draft") {
    return {
      label: "Prepare",
      detail:
        row.recipients.length > 0
          ? `${row.recipients.length} signer${row.recipients.length === 1 ? "" : "s"} added`
          : "Add recipients and fields",
      href: `/editor/${doc._id}`,
    };
  }
  if (doc.status === "sent" || doc.status === "partially_signed") {
    const waiting = row.recipients.find((r) =>
      r.status === "notified" || r.status === "viewed" || r.status === "pending",
    );
    return {
      label: "Track",
      detail: waiting ? `Waiting on ${waiting.name}` : "Review signing status",
      href: `/document/${doc._id}`,
    };
  }
  return {
    label: "Review",
    detail: "Open completed packet",
    href: `/document/${doc._id}`,
  };
}

export default function HomePage() {
  const viewer = useQuery(api.viewer.viewer);

  const rows = useQuery(api.documents.listDashboardDocuments, {});

  const pendingRedlineCounts = useQuery(
    api.redlines.pendingCountsForCreator,
    {},
  );

  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (!matchesTab(row.document, tab)) return false;
      if (!q) return true;
      return row.document.title.toLowerCase().includes(q);
    });
  }, [rows, tab, search]);

  const stats = useMemo(() => {
    const documents = rows?.map((row) => row.document) ?? [];
    const inFlight = documents.filter(
      (doc) => doc.status === "sent" || doc.status === "partially_signed",
    ).length;

    return {
      total: documents.length,
      draft: documents.filter((doc) => doc.status === "draft").length,
      inFlight,
      completed: documents.filter((doc) => doc.status === "completed").length,
      expired: documents.filter((doc) => doc.status === "expired").length,
      needsAction: documents.filter(
        (doc) => doc.status === "draft" || doc.status === "sent" || doc.status === "partially_signed",
      ).length,
    };
  }, [rows]);

  const actionQueue = useMemo(() => {
    if (!rows) return [];
    return rows
      .filter((row) =>
        row.document.status === "draft" ||
        row.document.status === "sent" ||
        row.document.status === "partially_signed",
      )
      .slice(0, 3);
  }, [rows]);

  if (viewer === undefined) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Loading...
      </div>
    );
  }

  const chip = creatorDisplayLabel(viewer?.email);

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "all", label: "All", count: stats.total },
    { id: "draft", label: "Draft", count: stats.draft },
    { id: "sent", label: "Sent", count: stats.inFlight },
    { id: "completed", label: "Completed", count: stats.completed },
    { id: "expired", label: "Expired", count: stats.expired },
  ];

  const statTiles = [
    {
      label: "Needs action",
      value: stats.needsAction,
      tone: "border-sky-200 bg-sky-50 text-sky-950",
    },
    {
      label: "Total",
      value: stats.total,
      tone: "border-neutral-200 bg-white text-neutral-950",
    },
    {
      label: "Drafts",
      value: stats.draft,
      tone: "border-amber-200 bg-amber-50 text-amber-950",
    },
    {
      label: "In flight",
      value: stats.inFlight,
      tone: "border-indigo-200 bg-indigo-50 text-indigo-950",
    },
    {
      label: "Completed",
      value: stats.completed,
      tone: "border-emerald-200 bg-emerald-50 text-emerald-950",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8 lg:py-10">
      <header className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-[0_18px_55px_rgba(15,23,42,0.08)]">
        <div className="relative border-b border-neutral-100 bg-neutral-950 p-4 text-white sm:p-6">
          <div className="absolute right-6 top-6 hidden h-24 w-24 rounded-full border border-white/10 lg:block" aria-hidden />
          <div className="absolute bottom-5 right-20 hidden h-12 w-12 rounded-full border border-emerald-300/25 lg:block" aria-hidden />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-300 sm:text-xs">
              {chip}
            </p>
            <h1 className="mt-2 max-w-xl text-2xl font-semibold tracking-tight text-white sm:text-4xl">
              Document command center
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-neutral-300 sm:text-base">
              Prepare, route, and track signature packets from one focused
              workspace.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-3 lg:flex lg:flex-wrap">
            <Link
              href="/templates"
              className={buttonVariants({
                variant: "secondary",
                size: "md",
                className:
                  "w-full justify-center border-white/15 bg-white/10 text-white hover:bg-white/15 sm:h-auto sm:w-auto",
              })}
            >
              Templates
            </Link>
            <Link
              href="/draft"
              className={buttonVariants({
                variant: "secondary",
                size: "md",
                className:
                  "w-full justify-center border-amber-200/40 bg-amber-300 text-neutral-950 hover:bg-amber-200 sm:h-auto sm:w-auto",
              })}
            >
              Draft with AI
            </Link>
            <Link
              href="/upload"
              className="inline-flex min-h-[44px] w-full min-w-[10.5rem] items-center justify-center gap-2 rounded-lg border border-sky-300 bg-sky-100 px-4 py-2.5 text-sm font-semibold text-sky-950 shadow-sm transition-colors hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-neutral-950 sm:w-auto md:min-h-10 md:px-3 md:py-2"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden
              >
                <path
                  d="M12 5v10m0-10 4 4m-4-4-4 4M5 19h14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Upload PDF
            </Link>
          </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 bg-neutral-50 p-3 sm:grid-cols-5 sm:p-4">
          {statTiles.map((tile) => (
            <div
              key={tile.label}
              className={`rounded-lg border p-3 sm:p-4 ${tile.tone}`}
            >
              <p className="text-xs font-semibold uppercase tracking-wide opacity-70">
                {tile.label}
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums sm:text-3xl">
                {tile.value}
              </p>
            </div>
          ))}
        </div>
      </header>

      <section className="mt-6 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-card sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Start fast
              </p>
              <h2 className="mt-1 text-base font-semibold text-neutral-950">
                Pick the shortest path into a packet
              </h2>
            </div>
            <Link
              href="/upload"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              Upload PDF
            </Link>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              {
                title: "Templates",
                copy: "Reuse a common form or a saved packet.",
                href: "/templates",
                tone: "bg-neutral-950 text-white",
                secondary: "Library",
              },
              {
                title: "Draft with AI",
                copy: "Generate a fresh agreement from a plain-English brief.",
                href: "/draft",
                tone: "bg-amber-100 text-neutral-950",
                secondary: "AI",
              },
              {
                title: "Upload a PDF",
                copy: "Start from an existing file and place fields directly.",
                href: "/upload",
                tone: "bg-sky-100 text-sky-950",
                secondary: "File",
              },
            ].map((card) => (
              <Link
                key={card.title}
                href={card.href}
                className="group rounded-lg border border-neutral-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md"
              >
                <span
                  className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${card.tone}`}
                >
                  {card.secondary}
                </span>
                <p className="mt-3 text-sm font-semibold text-neutral-950">
                  {card.title}
                </p>
                <p className="mt-1 text-sm leading-6 text-neutral-600">
                  {card.copy}
                </p>
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-card sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Keep moving
              </p>
              <h2 className="mt-1 text-base font-semibold text-neutral-950">
                Active work
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setTab("sent")}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              In flight
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {actionQueue.length > 0 ? (
              actionQueue.map((row) => {
                const action = dashboardNextAction(row);
                return (
                  <Link
                    key={row.document._id}
                    href={action.href}
                    className="group flex items-start justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 transition hover:border-neutral-300 hover:bg-white"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-neutral-950">
                        {row.document.title}
                      </p>
                      <p className="mt-1 text-sm text-neutral-600">
                        {action.detail}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-neutral-950 px-2.5 py-1 text-xs font-semibold text-white">
                      {action.label}
                    </span>
                  </Link>
                );
              })
            ) : (
              <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">
                Nothing is waiting right now. Start a new packet from the left.
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="mt-6 flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-3 shadow-card lg:flex-row lg:items-center lg:justify-between">
        <div
          className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-neutral-100 p-1"
          role="tablist"
          aria-label="Filter by status"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={
                tab === t.id
                  ? buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className:
                        "shrink-0 rounded-md bg-white text-neutral-900 shadow-sm ring-0 hover:bg-white",
                    })
                  : buttonVariants({
                      variant: "ghost",
                      size: "sm",
                      className:
                        "shrink-0 rounded-md text-neutral-600 hover:bg-transparent hover:text-neutral-900",
                    })
              }
            >
              <span>{t.label}</span>
              <span className="rounded-full bg-current/10 px-1.5 py-0.5 text-[11px] leading-none">
                {t.count}
              </span>
            </button>
          ))}
        </div>
        <Input
          type="search"
          placeholder="Search by title..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full lg:w-72"
          inputClassName="w-full lg:max-w-none"
          leadingIcon={
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="m21 21-4.3-4.3M10.8 18a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          }
        />
      </div>

      <div className="mt-6">
        {rows === undefined ? (
          <div className="rounded-lg border border-neutral-200 bg-white py-12 text-center shadow-card">
            <p className="text-sm text-neutral-500">Loading documents...</p>
            <div className="mx-auto max-w-md">
              <ConvexStaleLoadingHint active />
            </div>
          </div>
        ) : (
          <DocumentList
            rows={filtered}
            creatorEmail={viewer?.email ?? ""}
            pendingRedlineCounts={pendingRedlineCounts}
          />
        )}
      </div>
    </div>
  );
}
