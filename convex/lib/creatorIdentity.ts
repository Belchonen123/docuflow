/**
 * Creator id for ownership when email/password sign-in is disabled.
 * Optional Convex env `MVP_CREATOR_ID` overrides the default (Settings → Environment Variables).
 */
export function creatorIdentityForConvex(): string {
  const raw = process.env.MVP_CREATOR_ID?.trim();
  if (raw && raw.length > 0) {
    return raw;
  }
  return "__mvp_local_creator__";
}
