import { after, NextResponse } from "next/server";
import { handleRazorpayPaymentSuccess } from "@/lib/orders/create-order";
import { checkRazorpayWebhookSignature } from "@/lib/payments/razorpay";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { logPaymentEvent } from "@/lib/observability/log";

/**
 * Razorpay webhook. Razorpay needs a 2xx within 5 seconds, otherwise it
 * retries and, after 24h of failures, disables the endpoint. Rules:
 * - 401 only for a missing/invalid signature, 500 for a missing secret or a
 *   processing failure that a retry can fix (so Razorpay retries).
 * - Events this route does not act on are acknowledged with 200 right away.
 * - The dedupe row in webhook_events is written only after processing
 *   succeeds, so a failed attempt is retried instead of being skipped as a
 *   duplicate. Processing is idempotent (confirm_order_payment RPC).
 * - Work that runs past PROCESSING_BUDGET_MS finishes in after() and the
 *   request is acknowledged, so a slow email send cannot trip the 5s limit.
 */

/** Events that change order state. Everything else is acknowledged only. */
const HANDLED_EVENTS = new Set(["payment.captured"]);

/** Stay well inside Razorpay's 5s delivery timeout. */
const PROCESSING_BUDGET_MS = 4000;

/** Failures a retry cannot fix; retrying them only gets the endpoint disabled. */
const PERMANENT_FAILURE = /insufficient stock/i;

type RazorpayWebhookPayload = {
  event?: string;
  id?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string | null } };
  };
};

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message?: unknown }).message ?? "unknown");
  }
  return "unknown";
}

async function isDuplicate(eventId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const { data } = await createAdminClient()
      .from("webhook_events")
      .select("id")
      .eq("id", eventId)
      .maybeSingle();
    return Boolean(data);
  } catch {
    // Lookup failure: process anyway, processing is idempotent.
    return false;
  }
}

async function recordProcessed(eventId: string, eventType: string) {
  if (!isSupabaseConfigured()) return;
  try {
    const { error } = await createAdminClient().from("webhook_events").insert({
      id: eventId,
      provider: "razorpay",
      event_type: eventType,
    });
    // 23505: a concurrent delivery of the same event already recorded it.
    if (error && error.code !== "23505") {
      logPaymentEvent("webhook_dedupe_record_failed", {
        event_id: eventId,
        error: error.message,
      });
    }
  } catch (err) {
    logPaymentEvent("webhook_dedupe_record_failed", {
      event_id: eventId,
      error: errorMessage(err),
    });
  }
}

type Outcome =
  | { kind: "done"; orderFound: boolean }
  | { kind: "error"; err: unknown };

export async function POST(request: Request) {
  const body = await request.text();
  const headerEventId = request.headers.get("x-razorpay-event-id")?.trim() || "";

  const check = checkRazorpayWebhookSignature(
    body,
    request.headers.get("x-razorpay-signature"),
  );
  if (!check.ok) {
    logPaymentEvent("webhook_signature_rejected", {
      reason: check.reason,
      event_id: headerEventId || undefined,
      body_bytes: body.length,
    });
    if (check.reason === "secret_not_configured") {
      // Server misconfiguration: 500 so Razorpay retries once it is fixed.
      return NextResponse.json(
        { error: "Webhook not configured" },
        { status: 500 },
      );
    }
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: RazorpayWebhookPayload;
  try {
    payload = JSON.parse(body) as RazorpayWebhookPayload;
  } catch {
    logPaymentEvent("webhook_bad_json", { event_id: headerEventId || undefined });
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const eventType = String(payload.event ?? "");
  const payment = payload.payload?.payment?.entity;

  if (!HANDLED_EVENTS.has(eventType) || !payment?.id || !payment.order_id) {
    logPaymentEvent("webhook_ignored", {
      event_type: eventType || "unknown",
      event_id: headerEventId || payload.id || undefined,
    });
    return NextResponse.json({ received: true, ignored: true });
  }

  const eventId =
    headerEventId || payload.id || `${eventType}:${payment.id}`;

  if (await isDuplicate(eventId)) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const razorpayOrderId = payment.order_id;
  const razorpayPaymentId = payment.id;
  logPaymentEvent("webhook_payment_captured", {
    event_id: eventId,
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
  });

  const processing: Promise<Outcome> = handleRazorpayPaymentSuccess({
    razorpayOrderId,
    razorpayPaymentId,
    source: "webhook",
  }).then(
    async (order): Promise<Outcome> => {
      // Not found is left unrecorded so a replay can try again later.
      if (order) await recordProcessed(eventId, eventType);
      return { kind: "done", orderFound: Boolean(order) };
    },
    (err: unknown): Outcome => ({ kind: "error", err }),
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), PROCESSING_BUDGET_MS);
  });
  const result = await Promise.race([processing, budget]);
  clearTimeout(timer);

  if (result === "timeout") {
    // Order confirmation runs first inside the handler; what is usually still
    // pending here is email. Finish it after responding and acknowledge now.
    after(
      processing.then((outcome) => {
        // Already acknowledged, so Razorpay will not retry a deferred failure:
        // log it under the same name as other payments an admin must handle.
        logPaymentEvent(
          outcome.kind === "done"
            ? "webhook_deferred_done"
            : "webhook_payment_needs_attention",
          {
            event_id: eventId,
            razorpay_order_id: razorpayOrderId,
            razorpay_payment_id: razorpayPaymentId,
            deferred: true,
            error: outcome.kind === "error" ? errorMessage(outcome.err) : undefined,
          },
        );
      }),
    );
    return NextResponse.json({ received: true, deferred: true });
  }

  if (result.kind === "error") {
    const message = errorMessage(result.err);
    if (PERMANENT_FAILURE.test(message)) {
      // Paid but cannot be confirmed (e.g. sold out). Retrying will not help
      // and would get the endpoint disabled; flag it for the admin instead.
      logPaymentEvent("webhook_payment_needs_attention", {
        event_id: eventId,
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        error: message,
      });
      return NextResponse.json({ received: true, needs_attention: true });
    }
    logPaymentEvent("webhook_error", {
      event_id: eventId,
      razorpay_order_id: razorpayOrderId,
      error: message,
    });
    return NextResponse.json({ error: "Webhook error" }, { status: 500 });
  }

  if (!result.orderFound) {
    // Payment for an order this site does not know (deleted, or created
    // outside checkout). Nothing to retry.
    logPaymentEvent("webhook_order_not_found", {
      event_id: eventId,
      razorpay_order_id: razorpayOrderId,
    });
  }

  return NextResponse.json({ received: true });
}
