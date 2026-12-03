import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  fieldConditionValidator,
  fieldOptionRowValidator,
  fieldPaymentSpecValidator,
  fieldValidationValidator,
  reminderScheduleValidator,
} from "./validators";

export default defineSchema({
  documents: defineTable({
    title: v.string(),
    originalFilename: v.string(),
    storageId: v.id("_storage"),
    signedStorageId: v.optional(v.id("_storage")),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("partially_signed"),
      v.literal("completed"),
      v.literal("expired"),
      v.literal("voided"),
    ),
    createdBy: v.string(),
    expiresAt: v.optional(v.number()),
    documentHash: v.optional(v.string()),
    /** SHA-256 hex of the final signed PDF bytes (for public verification). */
    signedDocumentHash: v.optional(v.string()),
    /** Separate Certificate of Completion PDF (audit trail + verification). */
    certificateStorageId: v.optional(v.id("_storage")),
    certificateGeneratedAt: v.optional(v.number()),
    /** Increments when the certificate PDF is regenerated. */
    certificateVersion: v.optional(v.number()),
    /** When true (default), signed + certificate merged into combinedStorageId after generation. */
    appendCertificateToFinalPdf: v.optional(v.boolean()),
    /** Signed PDF bytes + certificate pages (default download). */
    combinedStorageId: v.optional(v.id("_storage")),
    /** Byte lengths for UI hints (set when PDFs are stored). */
    signedPdfByteLength: v.optional(v.number()),
    certificatePdfByteLength: v.optional(v.number()),
    combinedPdfByteLength: v.optional(v.number()),
    pageCount: v.optional(v.number()),
    /** How signing invitations are delivered. Defaults to sequential when missing (legacy docs). */
    signingMode: v.optional(
      v.union(v.literal("sequential"), v.literal("parallel")),
    ),
    /** When set, document was started from this template (usage history). */
    sourceTemplateId: v.optional(v.id("templates")),
    extractedFullText: v.optional(v.string()),
    extractedPageTexts: v.optional(v.array(v.string())),
    /** Clause titles the creator dismissed from the risk UI (still stored in aiAnalysis). */
    dismissedRiskClauses: v.optional(v.array(v.string())),
    /** AI contract review perspective label (e.g. party name). */
    reviewPerspective: v.optional(v.string()),
    /** Last time AI redlines were generated (Unix ms) — 24h cooldown between runs unless regenerate confirmed. */
    redlinesLastGeneratedAt: v.optional(v.number()),
    aiAnalysisPending: v.optional(v.boolean()),
    /** Unix ms when the document was first sent for signature (UTC); drives reminder intervals. */
    sentAt: v.optional(v.number()),
    /** Automatic reminder schedule; omitted legacy docs use server default. */
    reminderSchedule: v.optional(reminderScheduleValidator),
    aiAnalysis: v.optional(
      v.object({
        documentType: v.string(),
        summary: v.string(),
        suggestedFields: v.array(
          v.object({
            type: v.string(),
            page: v.number(),
            x: v.number(),
            y: v.number(),
            width: v.number(),
            height: v.number(),
            label: v.string(),
            reasoning: v.string(),
            confidence: v.optional(v.number()),
            autoAppliedFieldId: v.optional(v.id("signatureFields")),
          }),
        ),
        keyTerms: v.array(v.string()),
        /** Structured clause risks with severity and optional bounding boxes (percent coords, 0-indexed page). */
        riskItems: v.optional(
          v.array(
            v.object({
              clauseTitle: v.string(),
              severity: v.union(
                v.literal("low"),
                v.literal("medium"),
                v.literal("high"),
              ),
              description: v.string(),
              mitigation: v.optional(v.string()),
              location: v.optional(
                v.object({
                  page: v.number(),
                  x: v.number(),
                  y: v.number(),
                  width: v.number(),
                  height: v.number(),
                }),
              ),
            }),
          ),
        ),
        /** @deprecated Legacy flat risk strings; prefer riskItems. Kept for backwards compatibility. */
        risks: v.optional(v.array(v.string())),
        clauseLocations: v.optional(
          v.array(
            v.object({
              term: v.string(),
              excerpt: v.string(),
            }),
          ),
        ),
      }),
    ),
  })
    .index("by_status", ["status"])
    .index("by_hash", ["signedDocumentHash"])
    .index("by_createdBy", ["createdBy"])
    .index("by_source_template", ["sourceTemplateId"]),

  recipients: defineTable({
    documentId: v.id("documents"),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    /** When true, outbound signing SMS is skipped; inbound HELP is ignored for lookups. */
    smsOptOut: v.optional(v.boolean()),
    order: v.number(),
    accessToken: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("notified"),
      v.literal("viewed"),
      v.literal("signed"),
      v.literal("declined"),
      /** Routing rule skipped — does not receive mail or block completion. */
      v.literal("skipped"),
    ),
    /** Template role label when created from a template (used by routing rules). */
    signingRole: v.optional(v.string()),
    signedAt: v.optional(v.number()),
    /** Populated when status is declined. */
    declineReason: v.optional(v.string()),
    viewedAt: v.optional(v.number()),
    /** Last automated or manual signing reminder sent (Unix ms). */
    lastReminderAt: v.optional(v.number()),
    /** Count of reminders successfully delivered (scheduled + manual). */
    reminderCount: v.optional(v.number()),
    /** Recipient opted out or creator stopped reminders for this signer. */
    remindersStopped: v.optional(v.boolean()),
    /** Failed delivery attempts; stops automated reminders after 2. */
    reminderFailureCount: v.optional(v.number()),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    /** Full legal name typed when applying signature / initials (last submission wins). */
    confirmedName: v.optional(v.string()),
    /** Identity verification before signing (optional; default behaves like none). */
    verificationMethod: v.optional(
      v.union(v.literal("none"), v.literal("sms"), v.literal("kba")),
    ),
    verificationKbaQuestion: v.optional(v.string()),
    /** SHA-256 hex of normalized KBA answer — plaintext never stored. */
    verificationKbaAnswerHash: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    /** Failed SMS/KBA verification tries; lockout after 5. */
    verificationAttempts: v.optional(v.number()),
    /** Set when verificationAttempts reached 5; creator can force-unlock. */
    verificationLocked: v.optional(v.boolean()),
  })
    .index("by_document", ["documentId"])
    .index("by_token", ["accessToken"]),

  signatureFields: defineTable({
    documentId: v.id("documents"),
    recipientId: v.optional(v.id("recipients")),
    type: v.union(
      v.literal("signature"),
      v.literal("initial"),
      v.literal("date"),
      v.literal("text"),
      v.literal("checkbox"),
      v.literal("radio"),
      v.literal("dropdown"),
      v.literal("attachment"),
      v.literal("formula"),
      v.literal("payment"),
    ),
    page: v.number(),
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
    required: v.boolean(),
    /** When true (date fields only), signing UI locks input and stamps formatted signing time on submit. */
    autoFillToday: v.optional(v.boolean()),
    validation: v.optional(fieldValidationValidator),
    condition: v.optional(fieldConditionValidator),
    value: v.optional(v.string()),
    signedAt: v.optional(v.number()),
    options: v.optional(v.array(fieldOptionRowValidator)),
    groupKey: v.optional(v.string()),
    formula: v.optional(v.string()),
    attachmentStorageId: v.optional(v.id("_storage")),
    attachmentFilename: v.optional(v.string()),
    /** Max upload size for attachment fields (megabytes). */
    attachmentMaxMb: v.optional(v.number()),
    /** Comma-separated MIME types, or empty / omitted for any. */
    attachmentMimeAccept: v.optional(v.string()),
    payment: v.optional(fieldPaymentSpecValidator),
    /** Plain-language hint shown to signers next to “What is this?” on this field. */
    helpText: v.optional(v.string()),
    /** When true (text fields), signer cannot edit the prefilled value (e.g. template variables). */
    lockedAfterPrefill: v.optional(v.boolean()),
    /** Copied from template field label — used to resolve routing triggers after template→document copy. */
    fieldLabel: v.optional(v.string()),
  })
    .index("by_document", ["documentId"])
    .index("by_recipient", ["recipientId"]),

  auditLog: defineTable({
    documentId: v.optional(v.id("documents")),
    templateId: v.optional(v.id("templates")),
    recipientId: v.optional(v.id("recipients")),
    event: v.string(),
    timestamp: v.number(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_document", ["documentId"])
    .index("by_template", ["templateId"]),

  templates: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    createdByEmail: v.string(),
    baseStorageId: v.id("_storage"),
    documentHash: v.string(),
    pageCount: v.number(),
    aiAnalysis: v.optional(v.any()),
    fieldDefinitions: v.array(
      v.object({
        type: v.string(),
        page: v.number(),
        x: v.number(),
        y: v.number(),
        width: v.number(),
        height: v.number(),
        role: v.string(),
        label: v.string(),
        required: v.boolean(),
        defaultValue: v.optional(v.string()),
        lockedAfterPrefill: v.optional(v.boolean()),
        autoFillToday: v.optional(v.boolean()),
        validation: v.optional(fieldValidationValidator),
        options: v.optional(v.array(fieldOptionRowValidator)),
        groupKey: v.optional(v.string()),
        formula: v.optional(v.string()),
        attachmentMaxMb: v.optional(v.number()),
        attachmentMimeAccept: v.optional(v.string()),
        helpText: v.optional(v.string()),
      }),
    ),
    variables: v.optional(
      v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          type: v.union(
            v.literal("text"),
            v.literal("number"),
            v.literal("date"),
            v.literal("currency"),
            v.literal("select"),
          ),
          required: v.boolean(),
          defaultValue: v.optional(v.string()),
          options: v.optional(v.array(v.string())),
          description: v.optional(v.string()),
          aiSuggested: v.optional(v.boolean()),
        }),
      ),
    ),
    roles: v.array(v.string()),
    usageCount: v.number(),
    lastUsedAt: v.optional(v.number()),
    thumbnailStorageId: v.optional(v.id("_storage")),
    isFavorite: v.optional(v.boolean()),
    category: v.optional(v.string()),
    /** Random token for public share links (unique when set). */
    shareToken: v.optional(v.string()),
    /** When false, shared URL returns 404 even if shareToken is set. */
    shareLinkEnabled: v.optional(v.boolean()),
    sharedWithEmails: v.optional(v.array(v.string())),
    /** Default reminder schedule when creating documents from this template. */
    reminderSchedule: v.optional(reminderScheduleValidator),
  })
    .index("by_creator", ["createdByEmail"])
    .index("by_share_token", ["shareToken"]),

  /** Daily AI quota per document (YYYY-MM-DD in UTC): rewrites + chat sends share one pool. */
  documentAiUsage: defineTable({
    documentId: v.id("documents"),
    dateKey: v.string(),
    rewriteCalls: v.number(),
    chatCalls: v.optional(v.number()),
  }).index("by_document_date", ["documentId", "dateKey"]),

  aiChatMessages: defineTable({
    documentId: v.id("documents"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    authorEmail: v.optional(v.string()),
    authorRecipientId: v.optional(v.id("recipients")),
    createdAt: v.number(),
  }).index("by_document_and_time", ["documentId", "createdAt"]),

  savedClauses: defineTable({
    userEmail: v.string(),
    title: v.string(),
    category: v.string(),
    body: v.string(),
    createdAt: v.number(),
    usageCount: v.number(),
  }).index("by_user", ["userEmail"]),

  /** AI-suggested contract edits (insert/delete/modify) pending creator acceptance. */
  redlines: defineTable({
    documentId: v.id("documents"),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("rejected"),
    ),
    type: v.union(
      v.literal("insert"),
      v.literal("delete"),
      v.literal("modify"),
    ),
    /** Primary PDF page index (0-based), aligned with AI location.page */
    page: v.number(),
    anchorText: v.string(),
    originalText: v.optional(v.string()),
    proposedText: v.optional(v.string()),
    reasoning: v.string(),
    severity: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
    ),
    location: v.object({
      page: v.number(),
      x: v.number(),
      y: v.number(),
      width: v.number(),
      height: v.number(),
    }),
    createdAt: v.number(),
    /** When this accepted redline was merged into the stored PDF (cannot edit after). */
    appliedAt: v.optional(v.number()),
  })
    .index("by_document", ["documentId"])
    .index("by_doc_and_status", ["documentId", "status"]),

  /** Saved ink signatures / initials for reuse across documents (keyed by email). */
  savedSignatures: defineTable({
    recipientEmail: v.string(),
    dataUrl: v.string(),
    mode: v.union(v.literal("draw"), v.literal("type"), v.literal("upload")),
    fontFamily: v.optional(v.string()),
    fieldType: v.union(v.literal("signature"), v.literal("initial")),
    createdAt: v.number(),
    lastUsedAt: v.number(),
  }).index("by_email_fieldType", ["recipientEmail", "fieldType"]),

  /** One-time SMS codes for signer identity verification. */
  verificationCodes: defineTable({
    recipientId: v.id("recipients"),
    codeHash: v.string(),
    expiresAt: v.number(),
    consumed: v.boolean(),
    createdAt: v.number(),
  }).index("by_recipient", ["recipientId"]),

  routingRules: defineTable({
    documentId: v.optional(v.id("documents")),
    templateId: v.optional(v.id("templates")),
    name: v.string(),
    trigger: v.object({
      fieldRoleOrId: v.string(),
      operator: v.union(
        v.literal("equals"),
        v.literal("not_equals"),
        v.literal("greater_than"),
        v.literal("less_than"),
        v.literal("contains"),
        v.literal("is_checked"),
        v.literal("is_unchecked"),
      ),
      value: v.optional(v.string()),
    }),
    action: v.object({
      type: v.union(
        v.literal("insert_recipient"),
        v.literal("skip_recipient"),
        v.literal("require_field"),
      ),
      recipientName: v.optional(v.string()),
      recipientEmail: v.optional(v.string()),
      recipientRole: v.optional(v.string()),
      insertAfterRole: v.optional(v.string()),
      targetRole: v.optional(v.string()),
      targetFieldKey: v.optional(v.string()),
    }),
    enabled: v.boolean(),
  })
    .index("by_document", ["documentId"])
    .index("by_template", ["templateId"]),

  /** Saved semantic PDF comparisons (optional; ephemeral compare flow does not require saving). */
  comparisons: defineTable({
    createdBy: v.string(),
    titleA: v.string(),
    titleB: v.string(),
    documentIdA: v.optional(v.id("documents")),
    documentIdB: v.optional(v.id("documents")),
    items: v.array(v.any()),
    createdAt: v.number(),
  }).index("by_creator", ["createdBy"]),
});
