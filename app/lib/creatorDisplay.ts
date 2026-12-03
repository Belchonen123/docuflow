/** UI label for viewer identity when the backend uses a non-email creator id. */
export function creatorDisplayLabel(raw: string | undefined): string {
  const t = raw?.trim() ?? "";
  if (t.length === 0) {
    return "Workspace";
  }
  if (t.includes("@")) {
    return t;
  }
  return "Workspace";
}
