/**
 * Plain-language definitions adapted from public legal education sources.
 *
 * Primary reference: Cornell Law School — Legal Information Institute (LII) WEX,
 * https://www.law.cornell.edu/wex — United States legal definitions (general reference).
 */

export const LEGAL_TERMS: Record<string, string> = {
  indemnification:
    "Indemnification means one party agrees to cover certain losses, damages, or legal costs if a specified problem arises. Read carefully what triggers payment and what is excluded.",
  "force majeure":
    "Force majeure refers to unexpected events outside a party’s reasonable control (such as natural disasters or widespread outages) that can delay or excuse performance when the contract says so.",
  severability:
    "Severability means if one part of the agreement is invalid or unenforceable, the rest of the contract can still remain in effect.",
  arbitration:
    "Arbitration is a private dispute process outside regular courts where an arbitrator (or panel) hears both sides and issues a binding decision, usually faster but with limited appeal rights.",
  jurisdiction:
    "Jurisdiction identifies which courts may hear a dispute or exercise authority over the parties or subject matter described in the contract.",
  "governing law":
    "Governing law is the set of laws (often a specific state’s statutes and cases) used to interpret the agreement and resolve disputes.",
  assignment:
    "Assignment is transferring rights or obligations under the contract to someone else; many contracts restrict assignment without consent.",
  counterparts:
    "Counterparts means the agreement may be signed in separate copies that together form one binding contract, including electronic signatures.",
  "integration clause":
    "An integration clause (sometimes called an entire agreement clause) states the written contract is the full deal and overrides earlier informal promises not included in it.",
  "liquidated damages":
    "Liquidated damages are a preset amount of damages agreed in advance if a breach occurs, meant to estimate harm—not always enforceable if treated as a penalty.",
  mutual:
    "Mutual usually means something applies both ways—both parties share the same obligation, benefit, or consent requirement.",
  unilateral:
    "Unilateral means only one side undertakes an obligation or only one side must take action under that clause.",
  confidentiality:
    "Confidentiality requires protecting shared non-public information and limiting how it can be used or disclosed.",
  warranty:
    "A warranty is a promise about quality, condition, or facts; remedies if the promise is broken depend on the wording.",
  limitation:
    "A limitation of liability caps how much money one party may owe the other for certain claims—often subject to negotiation and sometimes law.",
  liability:
    "Liability is legal responsibility for losses or damages; contracts often carve out limits or exceptions.",
  sublicense:
    "To sublicense means granting permission you received to another party under rules set by the original license.",
  waiver:
    "Waiver means giving up a known right or claim; many contracts say occasional failures to enforce a term are not a waiver of future enforcement.",
  amendment:
    "An amendment is a formal change to an existing agreement; contracts often require signatures or notices for amendments to count.",
  "confidentiality agreement":
    "A confidentiality agreement restricts how sensitive business information may be shared or used by the recipient.",
  nondisclosure:
    "A nondisclosure obligation restricts revealing specified information except as the contract allows.",
  representations:
    "Representations are factual statements a party asserts as true at signing; inaccurate representations can trigger remedies.",
  covenant:
    "A covenant is an ongoing promise to do or not do something during the term of the agreement.",
};

/** Longest phrases first so multi-word matches win over shorter overlaps. */
export const LEGAL_TERM_KEYS_SORTED: string[] = Object.keys(LEGAL_TERMS).sort(
  (a, b) => b.length - a.length,
);
