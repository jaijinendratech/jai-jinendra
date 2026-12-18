import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* ---------- shared mocks ---------- */

const ensureMock = vi.fn();
vi.mock("@/lib/orders/shipping", () => ({
  ensureShiprocketShipment: (...args: unknown[]) => ensureMock(...args),
}));

type Call = { table: string; op: string; payload?: unknown; filters: string[] };
const calls: Call[] = [];
let orderState: Record<string, unknown> | null = null;

function fakeQuery(table: string) {
  const call: Call = { table, op: "select", filters: [] };
  calls.push(call);
  const q: Record<string, unknown> = {
    select: () => q,
    update: (payload: unknown) => {
      call.op = "update";
      call.payload = payload;
      return q;
    },
    upsert: () => q,
    eq: (col: string, val: unknown) => {
      call.filters.push(`eq:${col}=${String(val)}`);
      return q;
    },
    is: (col: string, val: unknown) => {
      call.filters.push(`is:${col}=${String(val)}`);
      return q;
    },
    or: (expr: string) => {
      call.filters.push(`or:${expr}`);
      return q;
    },
    maybeSingle: () => Promise.resolve({ data: orderState, error: null }),
    then: (resolve: (v: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null }).then(resolve),
  };
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (table: string) => fakeQuery(table) }),
}));

const ORDER_ID = "489d1a30-4f61-4d10-8ea2-06b4ed69e4e0";

beforeEach(() => {
  calls.length = 0;
  orderState = null;
  ensureMock.mockReset();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const errorWrites = () =>
  calls.filter(
    (c) =>
      c.op === "update" &&
      (c.payload as { shipping_error?: string }).shipping_error !== undefined,
  );

/* ---------- state predicates ---------- */

describe("needsAutoShipment / isShippableOrder", () => {
  const base = {
    status: "confirmed",
    payment_status: "paid",
    payment_method: "razorpay",
    shipment_id: null,
    awb_code: null,
    shipping_status: null,
    shipping_error: null,
  };

  it("flags a paid order that silently missed its shipment", async () => {
    const { needsAutoShipment } = await import("@/lib/orders/shipment-queue");
    expect(needsAutoShipment(base)).toBe(true);
  });

  it("leaves shipped, in-flight, failed, refunded and cancelled orders alone", async () => {
    const { needsAutoShipment } = await import("@/lib/orders/shipment-queue");
    expect(needsAutoShipment({ ...base, shipment_id: "123" })).toBe(false);
    expect(needsAutoShipment({ ...base, shipping_status: "creating" })).toBe(false);
    expect(needsAutoShipment({ ...base, shipping_error: "wallet" })).toBe(false);
    expect(needsAutoShipment({ ...base, payment_status: "refunded" })).toBe(false);
    expect(needsAutoShipment({ ...base, status: "cancelled" })).toBe(false);
    expect(needsAutoShipment({ ...base, status: "pending_payment", payment_status: "pending" })).toBe(false);
  });

  it("treats legacy confirmed COD orders as shippable", async () => {
    const { isShippableOrder } = await import("@/lib/orders/shipment-queue");
    expect(
      isShippableOrder({ status: "cod_confirmed", payment_status: "pending", payment_method: "cod" }),
    ).toBe(true);
    expect(
      isShippableOrder({ status: "confirmed", payment_status: "pending", payment_method: "razorpay" }),
    ).toBe(false);
  });
});

/* ---------- createShipmentAndRecord ---------- */

describe("createShipmentAndRecord", () => {
  it("records the early-return error ensureShiprocketShipment never stored", async () => {
    ensureMock.mockResolvedValue({
      ok: false,
      error: "Shiprocket is not configured. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD.",
    });
    const { createShipmentAndRecord } = await import("@/lib/orders/shipment-queue");

    const result = await createShipmentAndRecord(ORDER_ID, "verify_payment");

    expect(result.ok).toBe(false);
    const writes = errorWrites();
    expect(writes).toHaveLength(1);
    expect((writes[0].payload as { shipping_error: string }).shipping_error).toMatch(
      /not configured/,
    );
    // Never clobbers a shipment or an in-flight attempt.
    expect(writes[0].filters).toEqual(
      expect.arrayContaining([
        `eq:id=${ORDER_ID}`,
        "is:shipment_id=null",
        "or:shipping_status.is.null,shipping_status.neq.creating",
      ]),
    );
  });

  it("records a thrown error instead of rejecting the after() callback", async () => {
    ensureMock.mockRejectedValue(new Error("Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY"));
    const { createShipmentAndRecord } = await import("@/lib/orders/shipment-queue");

    await expect(createShipmentAndRecord(ORDER_ID, "webhook")).resolves.toEqual({
      ok: false,
      error: "Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY",
    });
    expect(errorWrites()).toHaveLength(1);
  });

  it("does not write anything when the shipment was created", async () => {
    ensureMock.mockResolvedValue({ ok: true, created: true });
    const { createShipmentAndRecord } = await import("@/lib/orders/shipment-queue");

    await createShipmentAndRecord(ORDER_ID, "verify_payment");
    expect(errorWrites()).toHaveLength(0);
  });

  it("records an error when the claim silently failed (no shipment, nothing in flight)", async () => {
    ensureMock.mockResolvedValue({ ok: true, created: false, reason: "already created or in progress" });
    orderState = {
      status: "confirmed",
      payment_status: "paid",
      shipment_id: null,
      awb_code: null,
      shipping_status: null,
      shipping_error: null,
    };
    const { createShipmentAndRecord, SHIPMENT_NOT_STARTED_MESSAGE } = await import(
      "@/lib/orders/shipment-queue"
    );

    const result = await createShipmentAndRecord(ORDER_ID, "verify_payment");
    expect(result).toEqual({ ok: false, error: SHIPMENT_NOT_STARTED_MESSAGE });
    expect(errorWrites()).toHaveLength(1);
  });

  it("skips quietly when another call is creating the shipment", async () => {
    ensureMock.mockResolvedValue({ ok: true, created: false });
    orderState = {
      status: "confirmed",
      payment_status: "paid",
      shipment_id: null,
      awb_code: null,
      shipping_status: "creating",
      shipping_error: null,
    };
    const { createShipmentAndRecord } = await import("@/lib/orders/shipment-queue");

    const result = await createShipmentAndRecord(ORDER_ID, "webhook");
    expect(result.ok).toBe(true);
    expect(errorWrites()).toHaveLength(0);
  });

  it("keeps a concurrent attempt's real error for automatic triggers", async () => {
    ensureMock.mockResolvedValue({ ok: true, created: false });
    orderState = {
      status: "confirmed",
      payment_status: "paid",
      shipment_id: null,
      awb_code: null,
      shipping_status: null,
      shipping_error: "Please recharge your ShipRocket wallet.",
    };
    const { createShipmentAndRecord } = await import("@/lib/orders/shipment-queue");

    const result = await createShipmentAndRecord(ORDER_ID, "webhook");
    expect(result).toEqual({ ok: false, error: "Please recharge your ShipRocket wallet." });
    expect(errorWrites()).toHaveLength(0);
  });
});

/* ---------- Shiprocket client ---------- */

describe("pickExistingShipment", () => {
  it("links only a live order whose channel order id matches exactly", async () => {
    const { pickExistingShipment } = await import("@/lib/shiprocket");
    const response = {
      data: [
        { id: 1, channel_order_id: "JJ-MX7EZIRV-OUJMJY-2", shipments: [{ id: 10 }] },
        { id: 2, channel_order_id: "JJ-MX7EZIRV-OUJMJY", status: "CANCELED", shipments: [{ id: 20 }] },
        {
          id: 3,
          channel_order_id: "JJ-MX7EZIRV-OUJMJY",
          status: "NEW",
          shipments: [{ id: 30, awb: "AWB30", courier: "Delhivery" }],
        },
      ],
    };
    expect(pickExistingShipment(response, "JJ-MX7EZIRV-OUJMJY")).toMatchObject({
      shiprocketOrderId: 3,
      shipmentId: "30",
      awbCode: "AWB30",
      courierName: "Delhivery",
    });
  });

  it("accepts a single shipment object and ignores malformed responses", async () => {
    const { pickExistingShipment } = await import("@/lib/shiprocket");
    expect(
      pickExistingShipment(
        { data: [{ id: 4, channel_order_id: "JJ-A", shipments: { id: 40 } }] },
        "JJ-A",
      )?.shipmentId,
    ).toBe("40");
    expect(pickExistingShipment({ data: [] }, "JJ-A")).toBeNull();
    expect(pickExistingShipment({ message: "no" }, "JJ-A")).toBeNull();
    expect(pickExistingShipment(null, "JJ-A")).toBeNull();
    expect(
      pickExistingShipment({ data: [{ channel_order_id: "JJ-A", shipments: [] }] }, "JJ-A"),
    ).toBeNull();
  });

  it("sanitises the channel order id the same way for create and lookup", async () => {
    const { shiprocketChannelOrderId } = await import("@/lib/shiprocket");
    expect(shiprocketChannelOrderId("JJ-MX7EZIRV-OUJMJY")).toBe("JJ-MX7EZIRV-OUJMJY");
    expect(shiprocketChannelOrderId("JJ #12/3")).toBe("JJ123");
  });
});

describe("createShiprocketShipment", () => {
  const params = {
    orderNumber: "JJ-TEST-1",
    paymentMethod: "razorpay",
    subtotalRupees: 500,
    address: {
      name: "Test Customer",
      phone: "+91 98765 43210",
      line1: "1 Street",
      city: "Mumbai",
      state: "Maharashtra",
      pincode: "400080",
    },
    items: [{ name: "Namkeen", sku: "N1", units: 1, sellingPriceRupees: 500 }],
  };

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status });
  }

  async function load() {
    vi.resetModules();
    // No Supabase: the token store is skipped, only the in-memory cache is used.
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SHIPROCKET_EMAIL", "api@example.com");
    vi.stubEnv("SHIPROCKET_PASSWORD", "secret");
    return import("@/lib/shiprocket");
  }

  it("links an existing Shiprocket order instead of creating a duplicate", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/login")) return json({ token: "t1" });
      if (url.includes("/orders?search=")) {
        return json({
          data: [{ id: 7, channel_order_id: "JJ-TEST-1", status: "NEW", shipments: [{ id: 70, awb: "A70" }] }],
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { createShiprocketShipment } = await load();

    const result = await createShiprocketShipment(params);
    expect(result).toMatchObject({ shipmentId: "70", awbCode: "A70", shippingStatus: "awb_assigned" });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/orders/create/adhoc"))).toBe(false);
  });

  it("logs in again once when Shiprocket rejects the token", async () => {
    let logins = 0;
    let creates = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("Authorization");
      if (url.endsWith("/auth/login")) return json({ token: `t${++logins}` });
      if (url.includes("/orders?search=")) return json({ data: [] });
      if (url.includes("/settings/company/pickup")) return json({ data: { shipping_address: [] } });
      if (url.endsWith("/orders/create/adhoc")) {
        creates++;
        if (auth === "Bearer t1") return json({ message: "Token has expired" }, 401);
        return json({ order_id: 5, shipment_id: 50 });
      }
      if (url.endsWith("/courier/assign/awb")) {
        return json({ response: { data: { awb_code: "AWB50", courier_name: "Xpress" } } });
      }
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SHIPROCKET_AUTO_ASSIGN_COURIER", "true");
    const { createShiprocketShipment } = await load();

    const result = await createShiprocketShipment(params);
    expect(logins).toBe(2);
    expect(creates).toBe(2);
    expect(result).toMatchObject({ shipmentId: "50", awbCode: "AWB50" });
  });

  it("pushes the order to Shiprocket without assigning a courier by default", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith("/auth/login")) return json({ token: "t1" });
      if (url.includes("/orders?search=")) return json({ data: [] });
      if (url.includes("/settings/company/pickup")) return json({ data: { shipping_address: [] } });
      if (url.endsWith("/orders/create/adhoc")) return json({ order_id: 5, shipment_id: 50 });
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { createShiprocketShipment } = await load();

    const result = await createShiprocketShipment(params);
    expect(urls.some((u) => u.endsWith("/orders/create/adhoc"))).toBe(true);
    expect(urls.some((u) => u.includes("assign/awb"))).toBe(false);
    expect(result).toMatchObject({
      shipmentId: "50",
      awbCode: null,
      courierName: null,
      trackingUrl: null,
      shippingStatus: "created",
    });
  });

  it("rejects a bad address before calling Shiprocket", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { createShiprocketShipment } = await load();

    await expect(
      createShiprocketShipment({ ...params, address: { ...params.address, pincode: "4000" } }),
    ).rejects.toThrow(/pincode/);
    await expect(
      createShiprocketShipment({ ...params, address: { ...params.address, city: " " } }),
    ).rejects.toThrow(/city/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a failed login clearly and does not retry it", async () => {
    const fetchMock = vi.fn(async () => json({ message: "Invalid email and password combination" }, 401));
    vi.stubGlobal("fetch", fetchMock);
    const { createShiprocketShipment } = await load();

    await expect(createShiprocketShipment(params)).rejects.toThrow(
      /Shiprocket login failed: Invalid email and password/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
