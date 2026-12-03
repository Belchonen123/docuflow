/** Tailwind bg classes — cycle by recipient index (sorted order). */
export const RECIPIENT_DOT_CLASSES = [
  "bg-blue-600",
  "bg-emerald-600",
  "bg-violet-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-cyan-600",
] as const;

export const RECIPIENT_RING_CLASSES = [
  "ring-blue-600",
  "ring-emerald-600",
  "ring-violet-600",
  "ring-amber-600",
  "ring-rose-600",
  "ring-cyan-600",
] as const;

export const RECIPIENT_BORDER_CLASSES = [
  "border-blue-600",
  "border-emerald-600",
  "border-violet-600",
  "border-amber-600",
  "border-rose-600",
  "border-cyan-600",
] as const;

/** Text color matching recipient stripe (editor field tokens). */
export const RECIPIENT_TEXT_CLASSES = [
  "text-blue-800",
  "text-emerald-800",
  "text-violet-800",
  "text-amber-900",
  "text-rose-800",
  "text-cyan-900",
] as const;

/** Accent styling when no recipient is assigned yet. */
export const UNASSIGNED_FIELD_CLASSES = {
  border: "border-neutral-400",
  ring: "ring-neutral-400",
  text: "text-neutral-600",
  dot: "bg-neutral-500",
} as const;

export function colorIndexForRecipient(
  sortedRecipients: { _id: string }[],
  recipientId: string | undefined,
): number {
  if (recipientId === undefined) return -1;
  const idx = sortedRecipients.findIndex((r) => r._id === recipientId);
  return idx >= 0 ? idx % RECIPIENT_DOT_CLASSES.length : -1;
}
