/** Payload written after upload; editor applies recipients once and clears storage. */
export const RECIPIENT_PREFILL_STORAGE_KEY =
  "digital_signature_recipient_prefill_v1";

export type QueuedRecipientPrefill = {
  documentId: string;
  recipients: Array<{ name: string; email: string; phone?: string }>;
};
