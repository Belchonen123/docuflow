/**
 * Shell visibility is driven by pathname in {@link AppShell}
 * (`pathnameHidesShell` — signing flows under `/sign/…`).
 */

/** Routes that render the desktop sidebar (md+). */
const SIDEBAR_PREFIXES = [
  "/templates",
  "/upload",
  "/compare",
  "/verify",
  "/document",
  "/editor",
] as const;

export function pathnameHidesShell(pathname: string): boolean {
  return /^\/sign(\/|$)/.test(pathname);
}

export function pathnameShowsSidebar(pathname: string): boolean {
  if (pathnameHidesShell(pathname)) return false;
  if (pathname === "/") return true;
  return SIDEBAR_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
