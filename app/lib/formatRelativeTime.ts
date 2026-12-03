/** Short relative time for UI (e.g. "3 days ago"). */
export function formatRelativeTime(ts: number | undefined): string {
  if (ts === undefined) return "Never";
  const delta = Date.now() - ts;
  const sec = Math.floor(delta / 1000);
  if (sec < 60) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 14) return `${day} day${day === 1 ? "" : "s"} ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
}
