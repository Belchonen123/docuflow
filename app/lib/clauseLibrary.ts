/** Static clause templates for the draft clause sidebar. */

export type ClauseEntry = {
  id: string;
  category: string;
  title: string;
  body: string;
  requiredVariables: string[];
  notes?: string;
};

export const CLAUSE_CATEGORIES = [
  "Confidentiality",
  "Intellectual Property",
  "Termination",
  "Payment",
  "Dispute Resolution",
  "General",
  "Employment-specific",
  "Privacy",
] as const;

export const SAVE_CATEGORY_OPTIONS: string[] = [...CLAUSE_CATEGORIES, "Other"];

export const CLAUSE_LIBRARY: ClauseEntry[] = [
  {
    id: "conf-mutual-nda",
    category: "Confidentiality",
    title: "Mutual NDA clause",
    body: `Each party (as a "Receiving Party") acknowledges that it may receive Confidential Information from the other party (as a "Disclosing Party"). Receiving Party shall: (a) use Confidential Information solely for the purposes of this Agreement; (b) protect Confidential Information using at least the same degree of care it uses for its own similar information, but no less than reasonable care; (c) not disclose Confidential Information to third parties except to representatives who need to know and who are bound by obligations no less protective than this Section; and (d) promptly notify Disclosing Party of any unauthorized use or disclosure. Confidential Information does not include information that Receiving Party can demonstrate was publicly known, independently developed, or rightfully received without restriction.`,
    requiredVariables: [],
    notes: "Balanced mutual confidentiality suitable for many commercial NDAs.",
  },
  {
    id: "conf-one-way-nda",
    category: "Confidentiality",
    title: "One-way NDA clause",
    body: `Recipient agrees that all non-public information disclosed by Owner, whether marked confidential or reasonably understood to be confidential ("Confidential Information"), shall be held in strict confidence. Recipient shall use Confidential Information solely to evaluate or perform under this Agreement and shall not disclose Confidential Information to any third party without Owner's prior written consent. Recipient shall protect Confidential Information using reasonable safeguards and shall return or destroy Confidential Information upon Owner's request or upon termination of this Agreement, except one archival copy for legal compliance.`,
    requiredVariables: [],
    notes: "Protects only one side’s disclosures.",
  },
  {
    id: "conf-trade-secrets",
    category: "Confidentiality",
    title: "Trade secrets clause",
    body: `Each party acknowledges that certain Confidential Information may constitute trade secrets under applicable law. The receiving party shall not reverse engineer, disassemble, or attempt to derive source information from such materials and shall limit internal access to personnel with a legitimate need to know. If legally compelled to disclose trade secrets, the receiving party shall (to the extent legally permissible) provide prompt notice so the disclosing party may seek protective relief.`,
    requiredVariables: [],
  },
  {
    id: "ip-work-for-hire",
    category: "Intellectual Property",
    title: "Work-for-hire assignment",
    body: `Contractor agrees that all Work Product (including inventions, designs, code, documentation, and materials) created in the course of services under this Agreement shall be the sole and exclusive property of Company. To the extent any Work Product does not qualify as a "work made for hire," Contractor hereby assigns to Company all right, title, and interest in such Work Product, including all intellectual property rights. Contractor shall execute documents reasonably requested to perfect Company's ownership.`,
    requiredVariables: [],
  },
  {
    id: "ip-license-grant",
    category: "Intellectual Property",
    title: "IP license grant",
    body: `Licensor grants Licensee a non-exclusive, non-transferable, royalty-free license during the Term to use the Licensed Materials solely for Licensee's internal business purposes in connection with this Agreement. Licensee shall not sublicense, sell, or distribute the Licensed Materials except as expressly permitted. All improvements and derivative works shall remain owned by Licensor unless otherwise agreed in writing.`,
    requiredVariables: [],
  },
  {
    id: "ip-oss-carveout",
    category: "Intellectual Property",
    title: "Open-source carve-out",
    body: `Deliverables may incorporate third-party open-source components only if disclosed in writing and approved by Customer. Provider represents that use of such components will not subject Customer to copyleft obligations beyond internal use, unless Customer expressly agrees in writing. Provider shall maintain a current bill of materials listing major open-source licenses upon request.`,
    requiredVariables: [],
  },
  {
    id: "term-cause",
    category: "Termination",
    title: "Termination for cause",
    body: `Either party may terminate this Agreement immediately upon written notice if the other party materially breaches this Agreement and fails to cure such breach within {noticePeriod} calendar days after receipt of written notice describing the breach in reasonable detail.`,
    requiredVariables: ["{noticePeriod}"],
    notes: "Use noticePeriod as number of days (e.g. 30).",
  },
  {
    id: "term-convenience",
    category: "Termination",
    title: "Termination for convenience",
    body: `Either party may terminate this Agreement for any reason or no reason upon not less than {noticePeriod} days' prior written notice to the other party. Termination shall not relieve either party of obligations accrued prior to the effective date of termination.`,
    requiredVariables: ["{noticePeriod}"],
  },
  {
    id: "term-notice-period",
    category: "Termination",
    title: "Notice period clause",
    body: `Except for termination for material breach, any notice of termination under this Agreement shall be effective no earlier than {noticePeriod} days after delivery of such notice, unless the parties agree otherwise in writing.`,
    requiredVariables: ["{noticePeriod}"],
  },
  {
    id: "pay-net-30",
    category: "Payment",
    title: "Net-30 payment terms",
    body: `Fees are invoiced monthly in arrears unless otherwise stated. Customer shall pay undisputed invoices within thirty (30) days of the invoice date by ACH or wire unless another method is specified. Payments shall be made in {currency} unless otherwise agreed.`,
    requiredVariables: ["{currency}"],
    notes: "Set currency (e.g. USD).",
  },
  {
    id: "pay-late-fee",
    category: "Payment",
    title: "Late fee clause",
    body: `Amounts not paid when due may incur interest at the lesser of {percent}% per month or the maximum rate permitted by applicable law, calculated from the due date until paid. If collection is necessary, the non-paying party shall reimburse reasonable attorneys' fees and costs.`,
    requiredVariables: ["{percent}"],
  },
  {
    id: "pay-invoice-procedure",
    category: "Payment",
    title: "Invoice procedure",
    body: `Vendor shall submit invoices electronically to the billing contact designated by Customer. Each invoice shall reference the applicable purchase order number and describe services performed with reasonable detail. Customer may withhold payment of disputed amounts pending good-faith resolution; undisputed portions remain due as scheduled.`,
    requiredVariables: [],
  },
  {
    id: "dr-arbitration-aaa",
    category: "Dispute Resolution",
    title: "Arbitration clause (AAA)",
    body: `Any dispute arising out of this Agreement shall be resolved by binding arbitration administered by the American Arbitration Association in accordance with its Commercial Arbitration Rules. Judgment on the award may be entered in any court of competent jurisdiction. The arbitration shall take place in {forum}.`,
    requiredVariables: ["{forum}"],
    notes: "forum = city and state (e.g. San Francisco, California).",
  },
  {
    id: "dr-med-arb",
    category: "Dispute Resolution",
    title: "Mediation-then-arbitration",
    body: `The parties shall attempt in good faith to resolve any dispute through mediation within thirty (30) days of written notice before initiating arbitration or litigation. If mediation does not resolve the dispute within sixty (60) days, either party may pursue remedies available under this Agreement or applicable law.`,
    requiredVariables: [],
  },
  {
    id: "dr-forum-selection",
    category: "Dispute Resolution",
    title: "Choice of forum",
    body: `The parties consent to the exclusive jurisdiction of the state and federal courts located in {forum}, and waive any objection to venue or inconvenient forum in those courts for disputes arising out of or relating to this Agreement.`,
    requiredVariables: ["{forum}"],
  },
  {
    id: "gen-force-majeure",
    category: "General",
    title: "Force majeure",
    body: `Neither party shall be liable for delay or failure in performance (except payment obligations) caused by events beyond its reasonable control, including acts of God, war, terrorism, riots, embargoes, acts of civil or military authorities, fire, floods, accidents, strikes, or shortages of transportation, facilities, fuel, energy, labor, or materials. The affected party shall notify the other promptly and use commercially reasonable efforts to resume performance.`,
    requiredVariables: [],
  },
  {
    id: "gen-severability",
    category: "General",
    title: "Severability",
    body: `If any provision of this Agreement is held invalid or unenforceable, that provision shall be modified to the minimum extent necessary to make it enforceable, and the remaining provisions shall remain in full force and effect.`,
    requiredVariables: [],
  },
  {
    id: "gen-entire-agreement",
    category: "General",
    title: "Entire agreement / integration",
    body: `This Agreement constitutes the entire agreement between the parties regarding its subject matter and supersedes all prior oral and written communications. Any amendment must be in writing and signed by authorized representatives of both parties.`,
    requiredVariables: [],
  },
  {
    id: "gen-assignment",
    category: "General",
    title: "Assignment restrictions",
    body: `Neither party may assign or transfer this Agreement, in whole or in part, without the other party's prior written consent, except that either party may assign this Agreement without consent to an affiliate or in connection with a merger, acquisition, or sale of substantially all assets, provided the assignee agrees in writing to assume all obligations.`,
    requiredVariables: [],
  },
  {
    id: "gen-notices",
    category: "General",
    title: "Notices clause",
    body: `All notices shall be in writing and deemed given when delivered personally, sent by reputable overnight courier with tracking, or sent by email to the addresses designated by the parties (with confirmation of transmission). Either party may update its notice address upon written notice.`,
    requiredVariables: [],
  },
  {
    id: "gen-counterparts",
    category: "General",
    title: "Counterparts",
    body: `This Agreement may be executed in counterparts, each of which shall be deemed an original and all of which together shall constitute one instrument. Electronic signatures and PDF copies shall be binding for all purposes.`,
    requiredVariables: [],
  },
  {
    id: "gen-governing-law",
    category: "General",
    title: "Governing law (with placeholder for state)",
    body: `This Agreement shall be governed by and construed in accordance with the laws of the State of {state}, without regard to its conflict-of-law principles.`,
    requiredVariables: ["{state}"],
  },
  {
    id: "gen-amendment-writing",
    category: "General",
    title: "Amendment in writing",
    body: `No waiver or modification of any provision of this Agreement shall be effective unless in writing and signed by authorized representatives of both parties. Failure to enforce any right shall not waive future enforcement of that or any other right.`,
    requiredVariables: [],
  },
  {
    id: "emp-noncompete",
    category: "Employment-specific",
    title: "Non-compete (reasonableness)",
    body: `During employment and for {months} months thereafter within a {radius}-mile radius of Employee's primary work location, Employee shall not directly or indirectly engage in any business activity that competes with Employer's core business as it exists at termination, except where prohibited by applicable law. If any restriction is deemed overbroad, it shall be modified by a court to the maximum enforceable scope.`,
    requiredVariables: ["{months}", "{radius}"],
    notes: "Non-competes are heavily regulated; confirm enforceability in your jurisdiction.",
  },
  {
    id: "emp-nonsolicitation",
    category: "Employment-specific",
    title: "Non-solicitation",
    body: `During employment and for twelve (12) months following termination, Employee shall not solicit Employer's employees or customers with whom Employee had material contact during employment, except for general solicitations not targeted at such persons.`,
    requiredVariables: [],
  },
  {
    id: "emp-inventions",
    category: "Employment-specific",
    title: "Inventions assignment",
    body: `Employee agrees to promptly disclose to Employer any inventions, discoveries, or improvements relating to Employer's business made during employment or using Employer resources. Such inventions shall be the sole property of Employer, and Employee assigns all rights therein. Employee shall execute further documents reasonably requested to evidence ownership.`,
    requiredVariables: [],
  },
  {
    id: "priv-dpa-ref",
    category: "Privacy",
    title: "Data processing addendum reference",
    body: `Where Processor processes Personal Data on behalf of Controller, the parties agree to comply with the Data Processing Addendum attached as Exhibit A, which is incorporated by reference. Processor shall process Personal Data only on documented instructions and implement appropriate technical and organizational measures.`,
    requiredVariables: [],
  },
  {
    id: "priv-return",
    category: "Privacy",
    title: "Confidential information return",
    body: `Upon termination or upon request, Recipient shall return or securely destroy all Confidential Information and Personal Data in its possession or control, except where retention is required by law. Recipient shall certify destruction upon request.`,
    requiredVariables: [],
  },
];

/** Group library clauses by category label */
export function clausesByCategory(): Map<string, ClauseEntry[]> {
  const map = new Map<string, ClauseEntry[]>();
  for (const c of CLAUSE_LIBRARY) {
    const list = map.get(c.category) ?? [];
    list.push(c);
    map.set(c.category, list);
  }
  return map;
}

/** Extract unique `{variable}` tokens from text (includes braces in token names). */
export function extractVariableTokens(text: string): string[] {
  const re = /\{[a-zA-Z0-9_]+\}/g;
  const seen = new Set<string>();
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const t = m[0];
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}
