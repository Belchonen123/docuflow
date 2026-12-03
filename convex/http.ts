/**
 * HTTP endpoints for Convex.
 *
 * Configure Telnyx to POST inbound SMS webhooks to:
 *   https://<YOUR_CONVEX_DEPLOYMENT>.convex.site/telnyx-webhook
 * (replace `<YOUR_CONVEX_DEPLOYMENT>` with your deployment slug from the Convex dashboard.)
 *
 * Optional: set `TELNYX_WEBHOOK_SECRET` and send the same value from Telnyx as header `x-telnyx-secret`.
 */
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

http.route({
  path: "/telnyx-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const expectedSecret = process.env.TELNYX_WEBHOOK_SECRET;
    const providedSecret = request.headers.get("x-telnyx-secret");
    if (expectedSecret && expectedSecret !== providedSecret) {
      return new Response("unauthorized", { status: 401 });
    }

    try {
      const body = (await request.json()) as Record<string, unknown>;
      const data = body.data as Record<string, unknown> | undefined;
      const eventType =
        typeof data?.event_type === "string"
          ? data.event_type
          : typeof body.event_type === "string"
            ? body.event_type
            : "";

      if (eventType === "message.received") {
        const payload = (data?.payload ?? body.payload) as
          | Record<string, unknown>
          | undefined;
        const fromRaw = payload?.from;
        const from =
          typeof fromRaw === "string"
            ? fromRaw
            : fromRaw &&
                typeof fromRaw === "object" &&
                fromRaw !== null &&
                "phone_number" in fromRaw
              ? String(
                  (fromRaw as { phone_number?: string }).phone_number ?? "",
                )
              : "";
        const text =
          typeof payload?.text === "string" ? payload.text : "";

        if (from.trim()) {
          await ctx.runAction(internal.smsWebhook.handleIncomingSMS, {
            from: from.trim(),
            text,
          });
        }
      }
    } catch (err) {
      console.error("Telnyx webhook error:", err);
    }

    return new Response(null, { status: 200 });
  }),
});

export default http;
