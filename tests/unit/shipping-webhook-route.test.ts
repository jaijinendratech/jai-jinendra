import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
let orders: Row[] = [];
const updates: { id: unknown; patch: Row }[] = [];

function fakeAdmin() {
  return {
    from(table: string) {
      if (table === "webhook_events") {
        return { insert: async () => ({ error: null }) };
      }
      return {
        select() {
          const filters: [string, unknown][] = [];
          const q = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return q;
            },
            async maybeSingle() {
              const hit = orders.find((o) => filters.every(([c, v]) => o[c] === v));
              return { data: hit ?? null, error: null };
            },
          };
          return q;
        },
        update(patch: Row) {
          return {
            async eq(_col: string, id: unknown) {
              updates.push({ id, patch });
              return { error: null };
            },
          };
        },
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin() }));
vi.mock("@/lib/env", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/observability/log", () => ({ logPaymentEvent: () => undefined }));

const { POST } = await import("@/app/api/webhooks/shipping/route");

function hook(body: unknown) {
  return new Request("http://localhost/api/webhooks/shipping", {
    method: "POST",
    headers: { "x-api-key": "secret-1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("SHIPPING_WEBHOOK_SECRET", "secret-1");
  updates.length = 0;
  orders = [
    { id: "o1", order_number: "JJ-ABC-123", status: "confirmed", awb_code: null, shipment_id: "s1" },
    { id: "o2", order_number: "JJ-DEF-456", status: "ready_to_ship", awb_code: "AWB2", shipment_id: "s2" },
    { id: "o3", order_number: "JJ-COD-789", status: "dispatched", awb_code: "AWB3", shipment_id: "s3", payment_method: "cod", payment_status: "pending" },
  ];
});

describe("POST /api/webhooks/shipping", () => {
  it("rejects a wrong api key", async () => {
    const res = await POST(
      new Request("http://localhost/api/webhooks/shipping", {
        method: "POST",
        headers: { "x-api-key": "nope" },
        body: "{}",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("matches by AWB and advances the order", async () => {
    const res = await POST(hook({ awb: "AWB2", current_status: "PICKED UP", current_status_id: 42 }));
    expect(res.status).toBe(200);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ id: "o2", patch: { status: "dispatched", shipping_status: "PICKED UP" } });
    expect(updates[0].patch).not.toHaveProperty("awb_code");
  });

  it("falls back to the order number when the AWB was assigned in the Shiprocket panel", async () => {
    const res = await POST(
      hook({ awb: "AWB-NEW-9", order_id: "JJ-ABC-123", current_status: "IN TRANSIT", current_status_id: 20, courier_name: "Delhivery" }),
    );
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({
      id: "o1",
      patch: {
        status: "dispatched",
        awb_code: "AWB-NEW-9",
        tracking_url: "https://shiprocket.co/tracking/AWB-NEW-9",
        courier_name: "Delhivery",
      },
    });
  });

  it("acknowledges unknown shipments without updating anything", async () => {
    const res = await POST(hook({ awb: "UNKNOWN", order_id: "JJ-NOPE", current_status: "DELIVERED" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ unmatched: true });
    expect(updates).toHaveLength(0);
  });

  it("marks a cash-on-delivery order paid when it is delivered", async () => {
    await POST(hook({ awb: "AWB3", current_status: "DELIVERED", current_status_id: 7 }));
    expect(updates[0]).toMatchObject({ id: "o3", patch: { status: "delivered", payment_status: "paid" } });
  });

  it("does not touch payment for an online order when it is delivered", async () => {
    await POST(hook({ awb: "AWB2", current_status: "DELIVERED", current_status_id: 7 }));
    expect(updates[0].patch).not.toHaveProperty("payment_status");
  });
});
