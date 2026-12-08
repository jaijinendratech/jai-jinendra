import Razorpay from "razorpay";
import crypto from "crypto";
import { getEnv } from "@/lib/env";

/** Env values pasted into Vercel often carry stray spaces/newlines or quotes. */
function cleanEnv(name: string): string {
  return getEnv(name, true)!.trim().replace(/^["']|["']$/g, "").trim();
}

export const RAZORPAY_UNAVAILABLE_MESSAGE =
  "Online payment is temporarily unavailable. Please try again shortly.";

export function getRazorpayCredentials() {
  const keyId = cleanEnv("RAZORPAY_KEY_ID");
  const keySecret = cleanEnv("RAZORPAY_KEY_SECRET");
  if (!/^rzp_(test|live)_/.test(keyId)) {
    throw new Error(
      "RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_ (check the value in your environment settings).",
    );
  }
  return { keyId, keySecret };
}

export function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials();
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export const MIN_AMOUNT_PAISE = 100;

export async function createRazorpayOrder(params: {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}) {
  if (params.amountPaise < MIN_AMOUNT_PAISE) {
    throw new Error(`Amount must be at least ${MIN_AMOUNT_PAISE} paise`);
  }

  const client = getRazorpayClient();
  try {
    return await client.orders.create({
      amount: params.amountPaise,
      currency: "INR",
      receipt: params.receipt,
      notes: params.notes,
    });
  } catch (err) {
    const description =
      err &&
      typeof err === "object" &&
      "error" in err &&
      err.error &&
      typeof err.error === "object" &&
      "description" in err.error
        ? String((err.error as { description?: string }).description ?? "")
        : "";
    const statusCode =
      err && typeof err === "object" && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    if (statusCode === 401 || /authentication failed/i.test(description)) {
      // Keys rejected by Razorpay: a deployment/config problem, not the customer's.
      let mode = "unknown";
      try {
        mode = getRazorpayCredentials().keyId.split("_")[1] ?? "unknown";
      } catch {
        /* reported below */
      }
      console.error(
        `[razorpay] Authentication failed (key mode: ${mode}). RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in this environment are not a valid pair for this Razorpay account.`,
      );
      throw new Error(RAZORPAY_UNAVAILABLE_MESSAGE);
    }
    throw new Error(
      description.trim() ||
        (err instanceof Error ? err.message : "Razorpay order creation failed"),
    );
  }
}

function razorpayErrorDescription(err: unknown): string {
  if (
    err &&
    typeof err === "object" &&
    "error" in err &&
    err.error &&
    typeof err.error === "object" &&
    "description" in err.error
  ) {
    return String((err.error as { description?: string }).description ?? "");
  }
  return err instanceof Error ? err.message : "";
}

/**
 * Fully refunds a captured payment to the customer's original method.
 * Safe to retry: a payment that is already fully refunded is a no-op.
 * Throws with Razorpay's description when the refund cannot be issued.
 */
export async function refundRazorpayPayment(params: {
  paymentId: string;
  orderNumber: string;
}): Promise<{ refundId: string | null; alreadyRefunded: boolean }> {
  const client = getRazorpayClient();
  try {
    const payment = await client.payments.fetch(params.paymentId);
    if (payment.status === "refunded") {
      return { refundId: null, alreadyRefunded: true };
    }
    if (payment.status !== "captured") {
      throw new Error(
        `Payment is "${payment.status}", not captured, so it cannot be refunded.`,
      );
    }
    // Only the unrefunded remainder, so a partly refunded payment still completes.
    const remaining =
      Number(payment.amount) - Number(payment.amount_refunded ?? 0);
    if (remaining <= 0) return { refundId: null, alreadyRefunded: true };

    const refund = await client.payments.refund(params.paymentId, {
      amount: remaining,
      speed: "normal",
      notes: { order_number: params.orderNumber, reason: "order_cancelled_by_admin" },
    });
    return { refundId: refund.id, alreadyRefunded: false };
  } catch (err) {
    const description = razorpayErrorDescription(err).trim();
    throw new Error(
      `Razorpay refund failed: ${description || "unknown error"}`,
    );
  }
}

function timingSafeEqualHex(expected: string, received: string): boolean {
  try {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(received, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const keySecret = cleanEnv("RAZORPAY_KEY_SECRET");
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  return timingSafeEqualHex(expected, params.signature);
}

export type RazorpayWebhookSignatureCheck =
  | { ok: true }
  | {
      ok: false;
      reason: "secret_not_configured" | "missing_signature" | "signature_mismatch";
    };

/**
 * Checks the X-Razorpay-Signature header (HMAC-SHA256 of the raw body with the
 * webhook secret set in Razorpay Dashboard -> Webhooks). Never throws, and
 * reports why it failed so the route can log a reason (never the secret).
 * The secret is cleaned like the other Razorpay env values: Vercel pastes
 * often carry stray whitespace, newlines or wrapping quotes.
 */
export function checkRazorpayWebhookSignature(
  body: string,
  signature: string | null | undefined,
): RazorpayWebhookSignatureCheck {
  const secret = (getEnv("RAZORPAY_WEBHOOK_SECRET") ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!secret) return { ok: false, reason: "secret_not_configured" };

  const received = (signature ?? "").trim().toLowerCase();
  if (!received) return { ok: false, reason: "missing_signature" };

  const expected = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");
  return timingSafeEqualHex(expected, received)
    ? { ok: true }
    : { ok: false, reason: "signature_mismatch" };
}

export function verifyRazorpayWebhookSignature(
  body: string,
  signature: string,
): boolean {
  return checkRazorpayWebhookSignature(body, signature).ok;
}

export function getRazorpayKeyId(): string {
  return getRazorpayCredentials().keyId;
}
