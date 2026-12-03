import { Fragment, type ReactNode } from "react";
import { TermTooltip } from "@/app/components/TermTooltip";
import { LEGAL_TERM_KEYS_SORTED, LEGAL_TERMS } from "@/app/lib/legalTerms";

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function patternForTerm(term: string): RegExp {
  const words = term.trim().split(/\s+/).filter(Boolean).map(escapeRegex);
  if (words.length === 0) return /^$/;
  if (words.length === 1) {
    return new RegExp(`^${words[0]}\\b`, "i");
  }
  return new RegExp(
    `^\\b${words[0]}\\s+${words.slice(1).join("\\s+")}\\b`,
    "i",
  );
}

/** Match a glossary term at the start of `slice` (case-insensitive). Returns matched length or null. */
function termPrefixLen(slice: string, term: string): number | null {
  const re = patternForTerm(term);
  re.lastIndex = 0;
  const m = re.exec(slice);
  if (!m || m.index !== 0 || !m[0]) return null;
  return m[0].length;
}

/**
 * Wraps the first occurrence of each glossary term in `text` (typically one page).
 * Terms match with word boundaries; multi-word phrases allow flexible whitespace.
 */
export function wrapLegalTermsInPageText(text: string): ReactNode {
  if (!text) return null;
  const keys = LEGAL_TERM_KEYS_SORTED;
  const wrappedTerms = new Set<string>();
  const out: ReactNode[] = [];
  let pos = 0;
  let keyCounter = 0;

  while (pos < text.length) {
    const rest = text.slice(pos);
    let bestTerm: string | null = null;
    let bestLen = 0;

    for (const term of keys) {
      const lk = term.toLowerCase();
      if (wrappedTerms.has(lk)) continue;
      const ln = termPrefixLen(rest, term);
      if (ln !== null && ln > bestLen) {
        bestLen = ln;
        bestTerm = term;
      }
    }

    if (bestTerm !== null && bestLen > 0) {
      const matched = text.slice(pos, pos + bestLen);
      wrappedTerms.add(bestTerm.toLowerCase());
      const def = LEGAL_TERMS[bestTerm.toLowerCase()];
      const kk = `lt-${keyCounter++}`;
      out.push(
        <TermTooltip key={kk} definition={def} termLabel={bestTerm}>
          {matched}
        </TermTooltip>,
      );
      pos += bestLen;
      continue;
    }

    const plainStart = pos;
    pos += 1;
    while (pos < text.length) {
      const tail = text.slice(pos);
      let wouldMatch = false;
      for (const term of keys) {
        const lk = term.toLowerCase();
        if (wrappedTerms.has(lk)) continue;
        const ln = termPrefixLen(tail, term);
        if (ln !== null && ln > 0) {
          wouldMatch = true;
          break;
        }
      }
      if (wouldMatch) break;
      pos += 1;
    }
    out.push(text.slice(plainStart, pos));
  }

  if (out.length === 0) return null;
  return out.length === 1 ? out[0] : <Fragment>{out}</Fragment>;
}
