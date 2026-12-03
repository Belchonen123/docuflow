/** Normalize KBA answers: lowercase, trim, collapse internal whitespace (matches client `app/lib/hash.ts`). */
export function normalizeKbaAnswer(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256HexUtf8(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", enc);
  return bufferToHex(digest);
}

export async function hashKbaAnswer(plain: string): Promise<string> {
  return sha256HexUtf8(normalizeKbaAnswer(plain));
}

/** Hash raw OTP digits (no normalization). */
export async function hashOtpCode(code: string): Promise<string> {
  return sha256HexUtf8(code.trim());
}
