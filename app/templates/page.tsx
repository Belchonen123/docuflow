"use client";

import { ShareTemplateModal } from "@/app/components/ShareTemplateModal";
import { TemplateCard } from "@/app/components/TemplateCard";
import type { TemplateListRow } from "@/app/components/TemplateCard";
import { ConvexStaleLoadingHint } from "@/app/components/ConvexStaleLoadingHint";
import { useToast } from "@/app/components/ToastProvider";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useMemo, useState } from "react";

type TemplateDoc = Doc<"templates">;

type SortMode = "recent" | "az" | "usage" | "newest";

type CommonForm = {
  id: string;
  name: string;
  category: string;
  description: string;
  fields: string[];
  signers: string;
  prompt: string;
};

const COMMON_FORMS: CommonForm[] = [
  {
    id: "mutual-nda",
    name: "Mutual NDA",
    category: "Legal",
    description: "Protect confidential information before calls, pilots, or partner reviews.",
    fields: ["2 signatures", "effective date", "company names"],
    signers: "2 parties",
    prompt:
      "Draft a mutual non-disclosure agreement for two companies. Include confidential information definition, exclusions, permitted use, return or destruction of materials, term, remedies, governing law, and signature blocks.",
  },
  {
    id: "independent-contractor",
    name: "Independent Contractor Agreement",
    category: "HR",
    description: "Define scope, payment, IP ownership, confidentiality, and contractor status.",
    fields: ["signature", "start date", "rate"],
    signers: "company + contractor",
    prompt:
      "Draft an independent contractor agreement. Include services, deliverables, payment terms, expenses, confidentiality, IP ownership, independent contractor status, termination, governing law, and signature blocks.",
  },
  {
    id: "w9-request",
    name: "W-9 Request Packet",
    category: "Finance",
    description: "Collect vendor tax details and a signed certification before first payment.",
    fields: ["tax name", "TIN", "signature"],
    signers: "vendor",
    prompt:
      "Draft a vendor W-9 request cover packet. Include instructions for legal name, business name, tax classification, address, taxpayer identification number, signed certification, return deadline, and contact details.",
  },
  {
    id: "offer-letter",
    name: "Employment Offer Letter",
    category: "HR",
    description: "Send a polished offer with role, compensation, start date, and acceptance.",
    fields: ["candidate signature", "start date", "salary"],
    signers: "candidate",
    prompt:
      "Draft an employment offer letter. Include position title, reporting manager, start date, compensation, benefits summary, at-will language, contingencies, acceptance deadline, and candidate signature.",
  },
  {
    id: "service-agreement",
    name: "Service Agreement",
    category: "Sales",
    description: "Package service terms, fees, responsibilities, renewal, and signatures.",
    fields: ["2 signatures", "term", "fee"],
    signers: "provider + client",
    prompt:
      "Draft a service agreement between a provider and a client. Include scope of services, responsibilities, fees, invoices, term, renewal, confidentiality, limitation of liability, termination, and signature blocks.",
  },
  {
    id: "statement-of-work",
    name: "Statement of Work",
    category: "Sales",
    description: "Turn a project into milestones, deliverables, acceptance criteria, and pricing.",
    fields: ["approval", "budget", "timeline"],
    signers: "client approver",
    prompt:
      "Draft a statement of work. Include project overview, deliverables, milestones, acceptance criteria, client responsibilities, fees, payment schedule, change control, assumptions, and signature approval.",
  },
  {
    id: "sales-proposal",
    name: "Sales Proposal",
    category: "Sales",
    description: "Create a client-ready proposal with pricing, terms, and acceptance.",
    fields: ["signature", "accepted total", "date"],
    signers: "buyer",
    prompt:
      "Draft a sales proposal with executive summary, client goals, recommended solution, scope, pricing table, timeline, assumptions, terms, expiration date, and acceptance signature.",
  },
  {
    id: "lease-agreement",
    name: "Residential Lease",
    category: "Real Estate",
    description: "Prepare core lease terms for rent, deposit, occupancy, and signatures.",
    fields: ["tenant signature", "rent", "move-in date"],
    signers: "landlord + tenant",
    prompt:
      "Draft a residential lease agreement. Include parties, property address, term, rent, deposit, utilities, maintenance, occupancy rules, default, notices, governing law, and signature blocks.",
  },
  {
    id: "consent-release",
    name: "Consent and Release",
    category: "Operations",
    description: "Capture permission, acknowledgement, release language, and signer details.",
    fields: ["signature", "printed name", "date"],
    signers: "participant",
    prompt:
      "Draft a consent and release form. Include activity description, consent, assumption of risk, release of claims, media permission optional language, emergency contact, date, and signature.",
  },
  {
    id: "intake-form",
    name: "Client Intake Form",
    category: "Operations",
    description: "Collect client details, preferences, consent, and onboarding information.",
    fields: ["text fields", "checkboxes", "signature"],
    signers: "client",
    prompt:
      "Draft a client intake form. Include contact information, service needs, preferences, billing contact, consent acknowledgements, communication preferences, notes, and client signature.",
  },
  {
    id: "ach-authorization",
    name: "ACH Authorization",
    category: "Finance",
    description: "Authorize recurring or one-time bank payments with required account details.",
    fields: ["routing number", "account number", "signature"],
    signers: "payer",
    prompt:
      "Draft an ACH authorization form. Include payer information, bank name, routing number, account number, account type, one-time or recurring authorization, revocation instructions, date, and signature.",
  },
  {
    id: "change-order",
    name: "Change Order",
    category: "Operations",
    description: "Document scope, schedule, and price changes with approval.",
    fields: ["change total", "approval", "date"],
    signers: "client approver",
    prompt:
      "Draft a change order form. Include original agreement reference, change description, impact on timeline, added or reduced fees, assumptions, approvals, and signature blocks.",
  },
  {
    id: "home-care-timesheet",
    name: "Home Care Timesheet",
    category: "Healthcare",
    description: "Track care tasks, hours, authorizations, client acknowledgement, and approval.",
    fields: ["task checkboxes", "hours", "client signature"],
    signers: "caregiver + client",
    prompt:
      "Draft a home care timesheet and task verification form. Include client details, caregiver details, service dates, task checklist, time in and out, total hours, notes, client acknowledgement, and signatures.",
  },
  {
    id: "medical-release",
    name: "Medical Records Release",
    category: "Healthcare",
    description: "Collect authorization to release records with purpose, dates, and expiration.",
    fields: ["patient signature", "DOB", "expiration date"],
    signers: "patient",
    prompt:
      "Draft a medical records release authorization. Include patient details, recipient, records authorized, purpose, date range, expiration, revocation rights, sensitive information acknowledgement, and signature.",
  },
];

function draftHref(form: CommonForm): string {
  const params = new URLSearchParams({
    title: form.name,
    prompt: form.prompt,
  });
  return `/draft?${params.toString()}`;
}

export default function TemplatesPage() {
  const toast = useToast();
  const viewer = useQuery(api.viewer.viewer);

  const rows = useQuery(api.templates.listTemplates, {});

  const removeTemplate = useMutation(api.templates.deleteTemplate);
  const duplicateTemplate = useMutation(api.templates.duplicateTemplate);
  const toggleFavoriteMut = useMutation(api.templates.toggleFavorite);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("__all__");
  const [sort, setSort] = useState<SortMode>("recent");
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [shareTemplateId, setShareTemplateId] = useState<Id<"templates"> | null>(
    null,
  );

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const form of COMMON_FORMS) {
      set.add(form.category);
    }
    for (const t of rows ?? []) {
      const c = t.category?.trim();
      if (c) set.add(c);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filteredCommonForms = useMemo(() => {
    if (favoritesOnly) return [];
    let list = [...COMMON_FORMS];
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((form) => {
        const haystack = [
          form.name,
          form.category,
          form.description,
          form.fields.join(" "),
          form.signers,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
    }
    if (categoryFilter !== "__all__") {
      list = list.filter((form) => form.category === categoryFilter);
    }
    return list;
  }, [categoryFilter, favoritesOnly, search]);

  const filteredTemplates = useMemo(() => {
    let list: TemplateListRow[] = [...(rows ?? [])];
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => {
        const title = t.name.toLowerCase();
        const desc = (t.description ?? "").toLowerCase();
        return title.includes(q) || desc.includes(q);
      });
    }
    if (categoryFilter !== "__all__") {
      list = list.filter(
        (t) => (t.category?.trim() ?? "") === categoryFilter,
      );
    }
    if (favoritesOnly) {
      list = list.filter((t) => t.isFavorite === true);
    }

    const next = [...list];
    switch (sort) {
      case "recent":
        next.sort(
          (a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0),
        );
        break;
      case "az":
        next.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case "usage":
        next.sort((a, b) => b.usageCount - a.usageCount);
        break;
      case "newest":
        next.sort((a, b) => b._creationTime - a._creationTime);
        break;
      default:
        break;
    }
    return next;
  }, [rows, search, categoryFilter, favoritesOnly, sort]);

  const confirmDelete = async (t: TemplateDoc) => {
    if (
      !window.confirm(
        `Delete template “${t.name}”? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      await removeTemplate({ templateId: t._id });
      toast.success("Template deleted.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not delete template.",
      );
    }
  };

  const duplicate = async (t: TemplateDoc) => {
    const suggestion = `${t.name} copy`;
    const name =
      typeof window !== "undefined"
        ? window.prompt("Name for the duplicate", suggestion)
        : suggestion;
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.warning("Enter a name.");
      return;
    }
    try {
      await duplicateTemplate({ templateId: t._id, newName: trimmed });
      toast.success("Template duplicated.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Duplicate failed.");
    }
  };

  const starToggle = async (id: Id<"templates">) => {
    try {
      await toggleFavoriteMut({ templateId: id });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update.");
    }
  };

  if (viewer === undefined) {
    return (
      <div className="px-4 py-24 text-center text-sm text-neutral-500">
        Loading…
      </div>
    );
  }

  const email = creatorDisplayLabel(viewer?.email);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <header className="flex flex-col gap-6 border-b border-neutral-200 pb-10 dark:border-zinc-800">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 dark:text-zinc-100">
              Templates
            </h1>
            <p className="mt-1 text-sm text-neutral-500 dark:text-zinc-400">
              {email}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/"
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Home
            </Link>
            <Link
              href="/templates/new"
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              New template
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
          <label className="min-w-[200px] flex-1">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
              Search
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Title or description…"
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </label>
          <label className="w-full min-w-[160px] lg:w-48">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
              Category
            </span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="__all__">All categories</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="w-full min-w-[180px] lg:w-52">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-zinc-500">
              Sort
            </span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="recent">Recently used</option>
              <option value="az">A–Z</option>
              <option value="usage">Most used</option>
              <option value="newest">Newest</option>
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-2">
            <input
              type="checkbox"
              checked={favoritesOnly}
              onChange={(e) => setFavoritesOnly(e.target.checked)}
              className="rounded border-neutral-300 dark:border-zinc-600"
            />
            <span className="text-sm text-neutral-700 dark:text-zinc-300">
              Favorites only
            </span>
          </label>
        </div>
      </header>

      <section className="mt-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
              Starter library
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">
              Common forms
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">
              Start from a practical business form, generate the draft with AI,
              then place signature and fillable fields in the editor.
            </p>
          </div>
          <Link
            href="/draft"
            className="inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-900 shadow-sm hover:bg-neutral-50"
          >
            Draft custom form
          </Link>
        </div>

        {filteredCommonForms.length === 0 ? (
          <div className="mt-6 rounded-xl border border-neutral-200 bg-white px-4 py-8 text-center text-sm text-neutral-600">
            No common forms match your filters.{" "}
            <button
              type="button"
              className="font-medium text-blue-600 hover:underline"
              onClick={() => {
                setSearch("");
                setCategoryFilter("__all__");
                setFavoritesOnly(false);
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredCommonForms.map((form) => (
              <article
                key={form.id}
                className="flex min-h-[18rem] flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
                      {form.category}
                    </span>
                    <h3 className="mt-3 text-lg font-semibold text-neutral-950">
                      {form.name}
                    </h3>
                  </div>
                  <span className="rounded-full border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600">
                    {form.signers}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-neutral-600">
                  {form.description}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {form.fields.map((field) => (
                    <span
                      key={field}
                      className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-700"
                    >
                      {field}
                    </span>
                  ))}
                </div>
                <div className="mt-auto grid gap-2 pt-5 sm:grid-cols-2">
                  <Link
                    href={draftHref(form)}
                    className="inline-flex items-center justify-center rounded-lg bg-neutral-950 px-3 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
                  >
                    Use template
                  </Link>
                  <Link
                    href="/templates/new"
                    className="inline-flex items-center justify-center rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
                  >
                    Upload PDF
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-12 border-t border-neutral-200 pt-10">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Workspace
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">
              Saved templates
            </h2>
          </div>
          <Link
            href="/templates/new"
            className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            New saved template
          </Link>
        </div>

      <div className="mt-6">
        {rows === undefined ? (
          <div>
            <p className="text-sm text-neutral-500">Loading templates…</p>
            <ConvexStaleLoadingHint active />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="mb-6 text-neutral-400 dark:text-zinc-600" aria-hidden>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 120 120"
                className="mx-auto h-28 w-28"
                fill="none"
              >
                <rect
                  x="18"
                  y="24"
                  width="84"
                  height="72"
                  rx="8"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-neutral-300 dark:text-zinc-700"
                />
                <path
                  d="M38 44h44M38 58h32M38 72h40"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="text-neutral-300 dark:text-zinc-700"
                />
                <circle
                  cx="78"
                  cy="82"
                  r="18"
                  fill="currentColor"
                  className="text-blue-500/20"
                />
                <path
                  d="M72 82l4 4 8-10"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="text-blue-600"
                />
              </svg>
            </div>
            <p className="max-w-sm text-sm text-neutral-600 dark:text-zinc-400">
              Save a draft as a template from the editor, or start from a new PDF
              — then your library will show previews here.
            </p>
            <Link
              href="/templates/new"
              className="mt-6 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              Create your first template
            </Link>
          </div>
        ) : filteredTemplates.length === 0 ? (
          <p className="rounded-xl border border-neutral-200 bg-white px-4 py-8 text-center text-sm text-neutral-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            No templates match your filters.{" "}
            <button
              type="button"
              className="font-medium text-blue-600 hover:underline"
              onClick={() => {
                setSearch("");
                setCategoryFilter("__all__");
                setFavoritesOnly(false);
              }}
            >
              Clear filters
            </button>
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {filteredTemplates.map((t) => (
              <TemplateCard
                key={t._id}
                template={t}
                useHref={`/templates/${t._id}/use`}
                onDuplicate={() => void duplicate(t)}
                onShare={() => setShareTemplateId(t._id)}
                onDelete={() => void confirmDelete(t)}
                onToggleFavorite={() => void starToggle(t._id)}
              />
            ))}
          </div>
        )}
      </div>
      </section>

      <ShareTemplateModal
        open={shareTemplateId !== null}
        templateId={shareTemplateId}
        onClose={() => setShareTemplateId(null)}
      />

    </main>
  );
}
