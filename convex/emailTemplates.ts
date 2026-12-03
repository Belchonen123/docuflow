/** Plain HTML string helpers for transactional email (inline CSS only). */

export type SigningEmailHtmlArgs = {
  recipientName: string;
  documentTitle: string;
  signingUrl: string;
  senderName?: string;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildSigningEmailHTML(args: SigningEmailHtmlArgs): string {
  const sender = escapeHtml(args.senderName ?? "Someone");
  const title = escapeHtml(args.documentTitle);
  const name = escapeHtml(args.recipientName);
  const url = escapeHtml(args.signingUrl);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.5;color:#171717;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
        <tr>
          <td style="padding:28px 28px 12px 28px;font-size:20px;font-weight:700;color:#0a0a0a;">
            You have a document to sign
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 20px 28px;color:#404040;font-size:15px;">
            Hi ${name},
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 24px 28px;color:#404040;font-size:15px;">
            <strong style="color:#0a0a0a;">${sender}</strong> requested your signature on <strong style="color:#0a0a0a;">${title}</strong>.
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 28px 28px 28px;">
            <a href="${url}" style="display:inline-block;padding:14px 28px;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;border-radius:8px;">
              Review and Sign
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;font-size:13px;color:#737373;border-top:1px solid #f4f4f5;">
            This link is unique to you — please do not forward it.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
`.trim();
}

export type CompletionEmailHtmlArgs = {
  documentTitle: string;
  /** Signed PDF download URL (app route from NEXT_PUBLIC_APP_URL). */
  downloadUrl: string;
  /** Public page to confirm the PDF matches our issued copy. */
  verifyUrl: string;
};

export function buildCompletionEmailHTML(
  args: CompletionEmailHtmlArgs,
): string {
  const title = escapeHtml(args.documentTitle);
  const url = escapeHtml(args.downloadUrl);
  const verify = escapeHtml(args.verifyUrl);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.5;color:#171717;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
        <tr>
          <td style="padding:28px 28px 12px 28px;font-size:20px;font-weight:700;color:#0a0a0a;">
            Document completed
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 24px 28px;color:#404040;font-size:15px;">
            Everyone has signed <strong style="color:#0a0a0a;">${title}</strong>. The final PDF is ready to download.
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 28px 16px 28px;">
            <a href="${url}" style="display:inline-block;padding:14px 28px;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;border-radius:8px;">
              Download signed PDF
            </a>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 28px 28px 28px;">
            <a href="${verify}" style="display:inline-block;padding:12px 24px;background-color:#ffffff;color:#2563eb;text-decoration:none;font-weight:600;font-size:14px;border-radius:8px;border:1px solid #bfdbfe;">
              Verify this document
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;font-size:13px;color:#737373;border-top:1px solid #f4f4f5;">
            Anyone can confirm the file matches what we issued using the verify link. Keep this email for your records.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
`.trim();
}

export type DocumentVoidedEmailHtmlArgs = {
  recipientName: string;
  documentTitle: string;
};

export function buildDocumentVoidedEmailHTML(
  args: DocumentVoidedEmailHtmlArgs,
): string {
  const name = escapeHtml(args.recipientName);
  const title = escapeHtml(args.documentTitle);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.5;color:#171717;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
        <tr>
          <td style="padding:28px 28px 12px 28px;font-size:20px;font-weight:700;color:#0a0a0a;">
            Document canceled
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 24px 28px;color:#404040;font-size:15px;">
            Hi ${name},
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;color:#404040;font-size:15px;">
            The document <strong style="color:#0a0a0a;">${title}</strong> has been canceled. You no longer need to sign it.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
`.trim();
}

export function buildReminderScheduleEmailHTML(args: {
  recipientName: string;
  documentTitle: string;
  signingUrl: string;
  stopRemindersUrl: string;
  senderName?: string;
  daysAgo: number;
}): string {
  const sender = escapeHtml(args.senderName ?? "Someone");
  const title = escapeHtml(args.documentTitle);
  const name = escapeHtml(args.recipientName);
  const url = escapeHtml(args.signingUrl);
  const stopUrl = escapeHtml(args.stopRemindersUrl);
  const days = String(args.daysAgo);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.5;color:#171717;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
        <tr>
          <td style="padding:28px 28px 12px 28px;font-size:20px;font-weight:700;color:#0a0a0a;">
            Reminder to sign
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 20px 28px;color:#404040;font-size:15px;">
            Hi ${name},
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 24px 28px;color:#404040;font-size:15px;">
            This is a reminder that <strong style="color:#0a0a0a;">${title}</strong> is awaiting your signature.
            <strong style="color:#0a0a0a;">${sender}</strong> sent this ${days} days ago.
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 28px 28px 28px;">
            <a href="${url}" style="display:inline-block;padding:14px 28px;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;border-radius:8px;">
              Sign here
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;font-size:13px;color:#737373;border-top:1px solid #f4f4f5;">
            <a href="${stopUrl}" style="color:#2563eb;">Stop reminders for this document</a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
`.trim();
}

export type SigningReminderEmailHtmlArgs = {
  recipientName: string;
  documentTitle: string;
  signingUrl: string;
  senderName?: string;
};

export function buildSigningReminderEmailHTML(
  args: SigningReminderEmailHtmlArgs,
): string {
  const sender = escapeHtml(args.senderName ?? "Someone");
  const title = escapeHtml(args.documentTitle);
  const name = escapeHtml(args.recipientName);
  const url = escapeHtml(args.signingUrl);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.5;color:#171717;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5e5;">
        <tr>
          <td style="padding:28px 28px 12px 28px;font-size:20px;font-weight:700;color:#0a0a0a;">
            Gentle reminder to sign
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 20px 28px;color:#404040;font-size:15px;">
            Hi ${name},
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 24px 28px;color:#404040;font-size:15px;">
            Just a friendly nudge — <strong style="color:#0a0a0a;">${sender}</strong> is still waiting on your signature for <strong style="color:#0a0a0a;">${title}</strong>.
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 28px 28px 28px;">
            <a href="${url}" style="display:inline-block;padding:14px 28px;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;border-radius:8px;">
              Sign here
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;font-size:13px;color:#737373;border-top:1px solid #f4f4f5;">
            If you’ve already signed, you can ignore this email.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
`.trim();
}
