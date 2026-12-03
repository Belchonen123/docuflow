function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function computeBufferHash(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return bufferToHex(digest);
}

export async function computeFileHash(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  return computeBufferHash(arrayBuffer);
}

export function normalizeKbaAnswer(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

async function sha256HexUtf8(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", enc);
  return bufferToHex(digest);
}

/** SHA-256 hex of normalized KBA answer (matches Convex `convex/lib/kbaHash.ts`). */
export async function hashKbaAnswerForSave(plain: string): Promise<string> {
  return sha256HexUtf8(normalizeKbaAnswer(plain));
}
