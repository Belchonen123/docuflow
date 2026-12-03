import type { Doc } from "@/convex/_generated/dataModel";

/** Map a key-term / clause reference to a PDF page for navigation + pulse (1-based page). */
export function resolveClauseNavigation(
  analysis: Doc<"documents">["aiAnalysis"],
  rawTerm: string,
  pageCount: number,
): { clauseTitle: string; pdfPage: number } | null {
  const term = rawTerm.trim();
  if (!term || !analysis) return null;
  const pc = Math.max(1, pageCount);
  const lower = term.toLowerCase();

  const risks = analysis.riskItems ?? [];
  for (const r of risks) {
    const ct = r.clauseTitle.trim();
    const ctl = ct.toLowerCase();
    if (
      ctl === lower ||
      lower.includes(ctl) ||
      ctl.includes(lower)
    ) {
      const loc = r.location;
      const pdfPage = loc
        ? Math.min(Math.max(1, Math.floor(loc.page) + 1), pc)
        : 1;
      return { clauseTitle: ct, pdfPage };
    }
  }

  const terms = analysis.keyTerms ?? [];
  for (const k of terms) {
    const kt = k.trim();
    if (kt.toLowerCase() === lower) {
      const hit = risks.find((x) =>
        kt.toLowerCase().includes(x.clauseTitle.trim().toLowerCase()),
      );
      const pdfPage = hit?.location
        ? Math.min(Math.max(1, Math.floor(hit.location.page) + 1), pc)
        : 1;
      return { clauseTitle: kt, pdfPage };
    }
  }

  return null;
}
