import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "whsec_route_test";

const handleRazorpayPaymentSuccess = vi.fn();
const afterMock = vi.fn();
const rows = new Map<string, Record<string, unknown>>();

function fakeAdminClient() {
  return {
    from(table: string) {
      if (table !== "webhook_events") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: (_col: string, id: string) => ({
            maybeSingle: async () => ({
              data: rows.has(id) ? { id } : null,
              error: null,
            }),
          }),
        }),
        insert: async (row: { id: string }) => {
          if (rows.has(row.id)) {
            return { error: { code: "23505", message: "duplicate key" } };
          }
          rows.set(row.id, row);
          return { error: null };
        },
      };
    },
  };
}

async function loadRoute() {
  vi.resetModules();
  vi.doMock("@/lib/orders/create-order", () => ({
    handleRazorpayPaymentSuccess,
  }));
  vi.doMock("@/lib/supabase/admin", () => ({
    createAdminClient: () => fakeAdminClient(),
  }));
  vi.doMock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    after: afterMock,
  }));
  return import("@/app/api/webhooks/razorpay/route");
}

function sign(body: string, secret = SECRET) {
  return crypto.createHmac("sha256", secret).update(body).digest("hex");
}

function capturedBody(paymentId = "pay_123", orderId = "order_abc") {
  return JSON.stringify({
    entity: "event",
    event: "payment.captured",
    payload: { payment: { entity: { id: paymentId, order_id: orderId } } },
  });
}

function delivery(
  body: string,
  opts: { signature?: string | null; eventId?: string } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-razorpay-event-id": opts.eventId ?? "evt_1",
  };
  const signature = opts.signature === undefined ? sign(body) : opts.signature;
  if (signature !== null) headers["x-razorpay-signature"] = signature;
  return new Request("http://localhost/api/webhooks/razorpay", {
    method: "POST",
    headers,
    body,
  });
}

const prevEnv = { ...process.env };

beforeEach(() => {
  rows.clear();
  handleRazorpayPaymentSuccess.mockReset();
  afterMock.mockReset();
  process.env.RAZORPAY_WEBHOOK_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  process.env = { ...prevEnv };
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/orders/create-order");
  vi.doUnmock("@/lib/supabase/admin");
  vi.doUnmock("next/server");
});

describe("POST /api/webhooks/razorpay", () => {
  it("processes a validly signed payment.captured and records it", async () => {
    handleRazorpayPaymentSuccess.mockResolvedValue({ id: "o1" });
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(200);
    expect(handleRazorpayPaymentSuccess).toHaveBeenCalledWith({
      razorpayOrderId: "order_abc",
      razorpayPaymentId: "pay_123",
      source: "webhook",
    });
    expect(rows.get("evt_1")).toMatchObject({
      provider: "razorpay",
      event_type: "payment.captured",
    });
  });

  it("accepts a secret pasted with whitespace and quotes", async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = `  "${SECRET}"\n`;
    handleRazorpayPaymentSuccess.mockResolvedValue({ id: "o1" });
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(200);
  });

  it("rejects an invalid signature with 401 and does not process", async () => {
    const { POST } = await loadRoute();
    const body = capturedBody();
    const res = await POST(delivery(body, { signature: sign(body, "wrong") }));
    expect(res.status).toBe(401);
    expect(handleRazorpayPaymentSuccess).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("rejects a missing signature with 401", async () => {
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody(), { signature: null }));
    expect(res.status).toBe(401);
  });

  it("returns 500 (retryable) when the webhook secret is not configured", async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(500);
    expect(handleRazorpayPaymentSuccess).not.toHaveBeenCalled();
  });

  it("acknowledges a duplicate delivery without reprocessing", async () => {
    handleRazorpayPaymentSuccess.mockResolvedValue({ id: "o1" });
    const { POST } = await loadRoute();
    expect((await POST(delivery(capturedBody()))).status).toBe(200);
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(handleRazorpayPaymentSuccess).toHaveBeenCalledTimes(1);
  });

  it("leaves no dedupe row on failure so Razorpay's retry is processed", async () => {
    handleRazorpayPaymentSuccess
      .mockRejectedValueOnce(new Error("db unavailable"))
      .mockResolvedValueOnce({ id: "o1" });
    const { POST } = await loadRoute();

    const failed = await POST(delivery(capturedBody()));
    expect(failed.status).toBe(500);
    expect(rows.size).toBe(0);

    const retried = await POST(delivery(capturedBody()));
    expect(retried.status).toBe(200);
    expect(handleRazorpayPaymentSuccess).toHaveBeenCalledTimes(2);
    expect(rows.has("evt_1")).toBe(true);
  });

  it("acknowledges events it does not act on with 200", async () => {
    const { POST } = await loadRoute();
    for (const event of ["payment.failed", "order.paid", "refund.processed"]) {
      const body = JSON.stringify({ event, payload: {} });
      const res = await POST(delivery(body, { eventId: `evt_${event}` }));
      expect(res.status).toBe(200);
    }
    expect(handleRazorpayPaymentSuccess).not.toHaveBeenCalled();
  });

  it("does not retry-loop on a permanent stock failure", async () => {
    handleRazorpayPaymentSuccess.mockRejectedValue({
      message: "Insufficient stock for variant 123",
      code: "P0001",
    });
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ needs_attention: true });
    expect(rows.size).toBe(0);
  });

  it("acknowledges an unknown order without recording it", async () => {
    handleRazorpayPaymentSuccess.mockResolvedValue(null);
    const { POST } = await loadRoute();
    const res = await POST(delivery(capturedBody()));
    expect(res.status).toBe(200);
    expect(rows.size).toBe(0);
  });

  it("acknowledges within the time budget and finishes slow work in after()", async () => {
    vi.useFakeTimers();
    let finish: (value: unknown) => void = () => undefined;
    handleRazorpayPaymentSuccess.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { POST } = await loadRoute();
    const pending = POST(delivery(capturedBody()));
    await vi.advanceTimersByTimeAsync(4000);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ deferred: true });
    expect(afterMock).toHaveBeenCalledOnce();

    finish({ id: "o1" });
    await afterMock.mock.calls[0][0];
    expect(rows.has("evt_1")).toBe(true);
  });

  it("flags a deferred failure for admin attention and records nothing", async () => {
    vi.useFakeTimers();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    let fail: (err: unknown) => void = () => undefined;
    handleRazorpayPaymentSuccess.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const { POST } = await loadRoute();
    const pending = POST(delivery(capturedBody()));
    await vi.advanceTimersByTimeAsync(4000);
    expect((await pending).status).toBe(200);

    fail(new Error("db unavailable"));
    await afterMock.mock.calls[0][0];
    expect(rows.size).toBe(0);
    const logged = info.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain("webhook_payment_needs_attention");
    expect(logged).toContain('"deferred":true');
  });
});
