/**
 * Word-level diff for inline highlighting (modified text).
 * Tokens are whitespace-separated words.
 */

export type WordDiffSegment =
  | { type: "equal"; text: string }
  | { type: "del"; text: string }
  | { type: "ins"; text: string };

function tokenizeWords(s: string): string[] {
  const t = s.trim();
  if (!t) return [];
  return t.split(/\s+/).filter(Boolean);
}

/** Myers-style backtracking over LCS table for word arrays. */
export function diffWords(a: string, b: string): WordDiffSegment[] {
  const wa = tokenizeWords(a);
  const wb = tokenizeWords(b);
  const n = wa.length;
  const m = wb.length;
  if (n === 0 && m === 0) return [];
  if (n === 0) {
    return wb.map((w) => ({ type: "ins" as const, text: w }));
  }
  if (m === 0) {
    return wa.map((w) => ({ type: "del" as const, text: w }));
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array(m + 1).fill(0),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (wa[i - 1] === wb[j - 1]) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
  }

  const raw: Array<{ op: "same" | "del" | "ins"; w: string }> = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && wa[i - 1] === wb[j - 1]) {
      raw.push({ op: "same", w: wa[i - 1]! });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i]![j - 1]! >= dp[i - 1]![j]!)) {
      raw.push({ op: "ins", w: wb[j - 1]! });
      j--;
    } else if (i > 0) {
      raw.push({ op: "del", w: wa[i - 1]! });
      i--;
    }
  }
  raw.reverse();

  const out: WordDiffSegment[] = [];
  for (const row of raw) {
    const seg =
      row.op === "same"
        ? ({ type: "equal", text: row.w } as const)
        : row.op === "del"
          ? ({ type: "del", text: row.w } as const)
          : ({ type: "ins", text: row.w } as const);
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.type === seg.type &&
      (seg.type === "equal" || seg.type === "del" || seg.type === "ins")
    ) {
      prev.text += " " + seg.text;
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}
