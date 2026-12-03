"use client";

import {
  pathnameHidesShell,
  pathnameShowsSidebar,
} from "@/app/lib/appShell";
import { cn } from "@/app/lib/cn";
import { creatorDisplayLabel } from "@/app/lib/creatorDisplay";
import { api } from "@/convex/_generated/api";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "convex/react";
import { buttonVariants } from "./ui/Button";

const DRAWER_NAV = [
  { href: "/", label: "Dashboard", short: "Home" },
  { href: "/templates", label: "Templates", short: "Templates" },
  { href: "/compare", label: "Compare", short: "Compare" },
  { href: "/verify", label: "Verify Document", short: "Verify" },
] as const;

const SIDEBAR_NAV = [
  ...DRAWER_NAV,
  { href: "/upload", label: "Upload", short: "Upload" },
] as const;

function navGlyph(label: string) {
  const common = "h-4 w-4 shrink-0";

  if (label === "Dashboard") {
    return (
      <svg width="16" height="16" className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M4 5h7v6H4V5Zm9 0h7v4h-7V5ZM4 13h7v6H4v-6Zm9-2h7v8h-7v-8Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    );
  }

  if (label === "Templates") {
    return (
      <svg width="16" height="16" className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M7 3h7l4 4v14H7V3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M14 3v5h5M9 12h6M9 16h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (label === "Compare") {
    return (
      <svg width="16" height="16" className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M7 4v16M17 4v16M4 8h6M14 16h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (label === "Verify Document") {
    return (
      <svg width="16" height="16" className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M12 3 5 6v5c0 4.6 2.9 8.3 7 10 4.1-1.7 7-5.4 7-10V6l-7-3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="m8.8 12 2 2 4.4-4.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg width="16" height="16" className={common} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function navLinkClass(active: boolean, compact = false): string {
  return cn(
    "flex items-center gap-3 rounded-lg text-sm font-medium transition-colors focus-ring",
    compact ? "min-h-[40px] px-3 py-2" : "min-h-[44px] px-4 py-2.5 md:min-h-0 md:px-3 md:py-2",
    active
      ? "bg-neutral-950 text-white shadow-sm"
      : "text-neutral-700 hover:bg-neutral-100 active:bg-neutral-200",
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const drawerPanelId = useId();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const openDrawer = useCallback(() => setMobileDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setMobileDrawerOpen(false), []);

  const viewer = useQuery(api.viewer.viewer);
  const email =
    viewer === undefined
      ? null
      : creatorDisplayLabel(viewer?.email);

  const hideShell = pathnameHidesShell(pathname);
  const showSidebar = pathnameShowsSidebar(pathname);

  useEffect(() => {
    closeDrawer();
  }, [pathname, closeDrawer]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileDrawerOpen, closeDrawer]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileDrawerOpen]);

  const drawerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mobileDrawerOpen || !drawerRef.current) return;
    const first = drawerRef.current.querySelector<HTMLElement>(
      'a[href], button:not([disabled])',
    );
    queueMicrotask(() => first?.focus());
  }, [mobileDrawerOpen]);

  if (hideShell) {
    return <>{children}</>;
  }

  const pathActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  const chipInner =
    viewer === undefined ? (
      <span className="text-neutral-400">...</span>
    ) : (
      <span className="truncate">{email ?? "Workspace"}</span>
    );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-neutral-200/80 bg-white/90 pt-safe shadow-[0_1px_0_rgba(15,23,42,0.03)] backdrop-blur supports-[backdrop-filter]:bg-white/75">
        <div className="mx-auto max-w-[1600px] px-3 py-2 md:px-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-2 text-base font-semibold tracking-tight text-neutral-950 hover:bg-neutral-100 md:px-3"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-950 text-sm font-bold text-white">
                S
              </span>
              <span>Sign</span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
              {DRAWER_NAV.map(({ href, label, short }) => (
                <Link
                  key={href}
                  href={href}
                  className={navLinkClass(pathActive(href), true)}
                  aria-current={pathActive(href) ? "page" : undefined}
                >
                  {navGlyph(label)}
                  <span>{short}</span>
                </Link>
              ))}
            </nav>

            <div className="min-w-0 flex-1" />

            <Link
              href="/upload"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "hidden md:inline-flex",
              })}
            >
              {navGlyph("Upload")}
              Upload
            </Link>

            <div
              className="hidden max-w-xs min-h-[40px] min-w-0 items-center truncate rounded-full border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700 md:flex"
              title={email ?? undefined}
            >
              {chipInner}
            </div>

            <button
              type="button"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-800 shadow-sm hover:bg-neutral-50 md:hidden"
              aria-expanded={mobileDrawerOpen}
              aria-controls={drawerPanelId}
              onClick={openDrawer}
            >
              <span className="sr-only">Open menu</span>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden
              >
                <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {showSidebar ? (
          <aside
            className={cn(
              "relative hidden shrink-0 border-r border-neutral-200/80 bg-white/70 transition-[width] duration-150 md:flex md:flex-col",
              sidebarCollapsed ? "w-16" : "w-60",
            )}
          >
            <nav className="sticky top-16 flex flex-col gap-1 p-3">
              <div
                className={cn(
                  "flex items-center gap-2 pb-2 pt-1",
                  sidebarCollapsed ? "justify-center px-0" : "justify-between px-3",
                )}
              >
                {sidebarCollapsed ? null : (
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                    Workspace
                  </p>
                )}
                <button
                  type="button"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950"
                  aria-label={
                    sidebarCollapsed
                      ? "Expand workspace navigation"
                      : "Collapse workspace navigation"
                  }
                  title={
                    sidebarCollapsed
                      ? "Expand navigation"
                      : "Collapse navigation"
                  }
                  onClick={() => setSidebarCollapsed((v) => !v)}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden
                  >
                    {sidebarCollapsed ? (
                      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    ) : (
                      <path d="m15 6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                  </svg>
                </button>
              </div>
              {SIDEBAR_NAV.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  className={cn(
                    navLinkClass(pathActive(href)),
                    sidebarCollapsed && "justify-center px-0",
                  )}
                  aria-current={pathActive(href) ? "page" : undefined}
                  title={sidebarCollapsed ? label : undefined}
                >
                  {navGlyph(label)}
                  {sidebarCollapsed ? null : <span>{label}</span>}
                </Link>
              ))}
            </nav>
          </aside>
        ) : null}

        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {mobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-neutral-950/45"
            aria-label="Close menu"
            onClick={closeDrawer}
          />
          <div
            ref={drawerRef}
            id={drawerPanelId}
            role="dialog"
            aria-modal="true"
            aria-label="Main navigation"
            className="absolute inset-y-0 right-0 flex w-[min(100vw-1rem,22rem)] flex-col border-l border-neutral-200 bg-white pb-safe pt-safe shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-neutral-900">Menu</p>
                <p className="truncate text-xs text-neutral-500">{chipInner}</p>
              </div>
              <button
                type="button"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100"
                onClick={closeDrawer}
                aria-label="Close menu"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <nav className="flex flex-col gap-1 p-3">
              <Link
                href="/upload"
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "mb-2 w-full",
                })}
                onClick={closeDrawer}
              >
                {navGlyph("Upload")}
                Upload PDF
              </Link>
              <div className="mb-2 grid grid-cols-2 gap-2">
                <Link
                  href="/templates"
                  onClick={closeDrawer}
                  className="rounded-lg border border-neutral-200 bg-white px-3 py-3 text-left text-sm font-medium text-neutral-900 hover:bg-neutral-50"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Library
                  </p>
                  <p className="mt-1">Templates</p>
                </Link>
                <Link
                  href="/draft"
                  onClick={closeDrawer}
                  className="rounded-lg border border-neutral-200 bg-white px-3 py-3 text-left text-sm font-medium text-neutral-900 hover:bg-neutral-50"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    AI
                  </p>
                  <p className="mt-1">Draft</p>
                </Link>
                <Link
                  href="/compare"
                  onClick={closeDrawer}
                  className="rounded-lg border border-neutral-200 bg-white px-3 py-3 text-left text-sm font-medium text-neutral-900 hover:bg-neutral-50"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Docs
                  </p>
                  <p className="mt-1">Compare</p>
                </Link>
                <Link
                  href="/verify"
                  onClick={closeDrawer}
                  className="rounded-lg border border-neutral-200 bg-white px-3 py-3 text-left text-sm font-medium text-neutral-900 hover:bg-neutral-50"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Trust
                  </p>
                  <p className="mt-1">Verify</p>
                </Link>
              </div>
              {DRAWER_NAV.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  className={navLinkClass(pathActive(href))}
                  aria-current={pathActive(href) ? "page" : undefined}
                  onClick={closeDrawer}
                >
                  {navGlyph(label)}
                  <span>{label}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>
      ) : null}
    </div>
  );
}
