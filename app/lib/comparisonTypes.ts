export type ComparisonItem = {
  changeType: "added" | "removed" | "modified" | "cosmetic";
  clauseTitle: string;
  summaryA: string | null;
  summaryB: string | null;
  changeDescription: string;
  severity: "low" | "medium" | "high";
  recommendation: string;
};
