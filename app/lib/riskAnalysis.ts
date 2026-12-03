import type { Doc } from "@/convex/_generated/dataModel";

export type RiskSeverity = "low" | "medium" | "high";

export type MergedRiskItem = {
  clauseTitle: string;
  severity: RiskSeverity;
  description: string;
  mitigation?: string;
  location?: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

export type AnalysisSlice = NonNullable<Doc<"documents">["aiAnalysis"]>;

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function clampPageIdx(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.max(0, Math.floor(p));
}

/** Prefer structured riskItems; fall back to legacy string risks as medium-severity items without locations. */
export function mergedRiskItems(
  analysis: AnalysisSlice | undefined | null,
): MergedRiskItem[] {
  if (!analysis) return [];

  const structured = analysis.riskItems;
  if (structured && structured.length > 0) {
    return structured.map((r, i) => ({
      clauseTitle: r.clauseTitle.trim() || `Clause risk ${i + 1}`,
      severity:
        r.severity === "low" || r.severity === "high"
          ? r.severity
          : "medium",
      description:
        r.description.trim() || r.clauseTitle.trim() || "Flagged clause.",
      mitigation: r.mitigation?.trim() || undefined,
      ...(r.location
        ? {
            location: {
              page: clampPageIdx(r.location.page),
              x: clampPct(r.location.x),
              y: clampPct(r.location.y),
              width: clampPct(r.location.width || 5),
              height: clampPct(r.location.height || 5),
            },
          }
        : {}),
    }));
  }

  const legacy = analysis.risks ?? [];
  return legacy.map((text, i) => ({
    clauseTitle: text.trim().slice(0, 200) || `Risk ${i + 1}`,
    severity: "medium" as const,
    description: text.trim(),
    mitigation: undefined,
    location: undefined,
  }));
}

export function countHighSeverityRisks(
  analysis: AnalysisSlice | undefined | null,
): number {
  return mergedRiskItems(analysis).filter((r) => r.severity === "high")
    .length;
}

/** Pull a paragraph-ish excerpt for rewrite given analysis metadata + body text. */
export function clauseSnippetForRewrite(
  clauseTitle: string,
  description: string,
  extractedFullText: string,
): string {
  const full = extractedFullText.trim();
  const title = clauseTitle.trim();
  const desc = description.trim();

  if (!full) {
    return desc.length >= 3 ? desc : title;
  }

  const needles = [
    title.slice(0, Math.min(120, title.length)),
    title.slice(0, 40),
  ].filter((s) => s.length >= 6);

  for (const needle of needles) {
    let idx = full.indexOf(needle);
    if (idx < 0) {
      idx = full.toLowerCase().indexOf(needle.toLowerCase());
    }
    if (idx >= 0) {
      const span = 1400;
      const start = Math.max(0, idx - 80);
      const end = Math.min(full.length, idx + span);
      return full.slice(start, end).trim();
    }
  }

  if (desc.length >= 20) return desc;
  return title.length >= 3 ? title : desc;
}

const STORAGE_PREFIX = "editor.riskReviewedTitles:";

export function loadRiskReviewedTitles(documentId: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + documentId);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

export function persistRiskReviewedTitles(
  documentId: string,
  titles: Set<string>,
): void {
  try {
    sessionStorage.setItem(
      STORAGE_PREFIX + documentId,
      JSON.stringify([...titles]),
    );
  } catch {
    /* ignore */
  }
}

const SHOW_RISKS_KEY = "editor.showRiskOverlays";

export function loadShowRiskOverlaysDefault(): boolean {
  try {
    const raw = localStorage.getItem(SHOW_RISKS_KEY);
    if (raw === null) return true;
    return raw === "1" || raw === "true";
  } catch {
    return true;
  }
}

export function persistShowRiskOverlays(value: boolean): void {
  try {
    localStorage.setItem(SHOW_RISKS_KEY, value ? "1" : "0");
  } catch {
    /* ignore */
  }
}
