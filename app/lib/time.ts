/** Relative time using Intl (Convex `_creationTime` ms). */
export function formatRelativeTime(ms: number): string {
  const diffMs = Date.now() - ms;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  const divisions: { unit: Intl.RelativeTimeFormatUnit; ms: number }[] = [
    { unit: "year", ms: 31536000000 },
    { unit: "month", ms: 2592000000 },
    { unit: "week", ms: 604800000 },
    { unit: "day", ms: 86400000 },
    { unit: "hour", ms: 3600000 },
    { unit: "minute", ms: 60000 },
    { unit: "second", ms: 1000 },
  ];

  for (const { unit, ms: msUnit } of divisions) {
    if (unit === "second" || Math.abs(diffMs) >= msUnit) {
      const value = Math.round(diffMs / msUnit);
      return rtf.format(-value, unit);
    }
  }

  return rtf.format(0, "second");
}
