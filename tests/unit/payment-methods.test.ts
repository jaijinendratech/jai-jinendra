import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateOrderTotals } from "@/lib/shipping";
import { createOrderBodySchema } from "@/lib/validation/schemas";

/**
 * Cash on delivery is offered again (Dec 2026); the flat ₹20 prepaid discount
 * stays removed. Legacy rows with prepaid_discount_paise > 0 must still flow
 * through shipping and display unchanged.
 */

const address = {
  name: "Asha",
  phone: "9876543210",
  email: "a@b.co",
  line1: "x",
  city: "Jaipur",
  state: "RJ",
  pincode: "302001",
};

describe("new orders: online or cash on delivery, no prepaid discount", () => {
  it.each(["COD", "cash", null])("rejects paymentMethod %s", (paymentMethod) => {
    expect(createOrderBodySchema.safeParse({ ...address, paymentMethod }).success).toBe(false);
  });

  it("accepts cash on delivery", () => {
    expect(createOrderBodySchema.parse({ ...address, paymentMethod: "cod" }).paymentMethod).toBe("cod");
  });

  it("accepts razorpay and defaults to it", () => {
    expect(createOrderBodySchema.parse({ ...address, paymentMethod: "razorpay" }).paymentMethod).toBe(
      "razorpay",
    );
    expect(createOrderBodySchema.parse(address).paymentMethod).toBe("razorpay");
  });

  it("does not subtract ₹20 from an online order total", () => {
    // ₹1,200 cart: free shipping, no coupon -> exactly ₹1,200.
    expect(calculateOrderTotals(120000).totalPaise).toBe(120000);
    // ₹300 cart: ₹79 shipping, no coupon -> ₹379.
    expect(calculateOrderTotals(30000).totalPaise).toBe(37900);
  });
});

describe("Shiprocket payload for new and legacy orders", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const base = {
    orderNumber: "JJ-COD-1",
    subtotalRupees: 500,
    shippingChargesRupees: 79,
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

  async function capturePayload(params: Record<string, unknown>) {
    let payload: Record<string, unknown> | null = null;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/auth/login")) return json({ token: "t1" });
        if (url.includes("/orders?search=")) return json({ data: [] });
        if (url.includes("/settings/company/pickup")) return json({ data: { shipping_address: [] } });
        if (url.endsWith("/orders/create/adhoc")) {
          payload = JSON.parse(String(init?.body));
          return json({ order_id: 5, shipment_id: 50 });
        }
        if (url.endsWith("/courier/assign/awb")) {
          return json({ response: { data: { awb_code: "AWB50", courier_name: "Xpress" } } });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SHIPROCKET_EMAIL", "api@example.com");
    vi.stubEnv("SHIPROCKET_PASSWORD", "secret");
    const { createShiprocketShipment } = await import("@/lib/shiprocket");
    await createShiprocketShipment({ ...base, ...params } as Parameters<
      typeof createShiprocketShipment
    >[0]);
    expect(payload).not.toBeNull();
    return payload as unknown as Record<string, unknown>;
  }

  it("sends new Razorpay orders as Prepaid with no extra discount", async () => {
    const payload = await capturePayload({ paymentMethod: "razorpay" });
    expect(payload.payment_method).toBe("Prepaid");
    expect(payload).not.toHaveProperty("total_discount");
  });

  it("still sends legacy COD orders as COD", async () => {
    const payload = await capturePayload({ paymentMethod: "cod" });
    expect(payload.payment_method).toBe("COD");
  });

  it("sends the COD fee as transaction_charges so the COD amount matches the total", async () => {
    const payload = await capturePayload({ paymentMethod: "cod", codFeeRupees: 40 });
    expect(payload.payment_method).toBe("COD");
    expect(payload.transaction_charges).toBe(40);
  });

  it("never sends transaction_charges for prepaid orders, even if a fee is passed", async () => {
    const payload = await capturePayload({ paymentMethod: "razorpay", codFeeRupees: 40 });
    expect(payload).not.toHaveProperty("transaction_charges");
  });

  it("keeps a legacy ₹20 prepaid discount in total_discount", async () => {
    const payload = await capturePayload({
      paymentMethod: "razorpay",
      couponDiscountRupees: 50,
      prepaidDiscountRupees: 20,
    });
    expect(payload.total_discount).toBe(70);
  });
});

describe("COD handling fee", () => {
  it("adds a flat ₹40 to a COD total and reports it separately", () => {
    // ₹1,200 cart: free shipping -> ₹1,200 + ₹40.
    const cod = calculateOrderTotals(120000, 0, { paymentMethod: "cod" });
    expect(cod.codFeePaise).toBe(4000);
    expect(cod.totalPaise).toBe(124000);
    // ₹300 cart: ₹79 shipping -> ₹300 + ₹79 + ₹40.
    expect(calculateOrderTotals(30000, 0, { paymentMethod: "cod" }).totalPaise).toBe(41900);
  });

  it("charges no fee online, so switching back to prepaid removes it", () => {
    const online = calculateOrderTotals(30000, 0, { paymentMethod: "razorpay" });
    expect(online.codFeePaise).toBe(0);
    expect(online.totalPaise).toBe(37900);
    expect(calculateOrderTotals(30000).codFeePaise).toBe(0);
  });

  it("does not stack the fee on coupons and is the same on every recomputation", () => {
    const opts = { paymentMethod: "cod" as const };
    const a = calculateOrderTotals(120000, 20000, opts);
    const b = calculateOrderTotals(120000, 20000, opts);
    expect(a.totalPaise).toBe(100000 + 4000);
    expect(b).toEqual(a);
  });

  it("derives the fee for rows that have no stored column", async () => {
    const { codFeePaiseOf } = await import("@/lib/shipping");
    const row = {
      subtotal_paise: 30000,
      discount_paise: 0,
      prepaid_discount_paise: 0,
      shipping_paise: 7900,
      total_paise: 41900,
    };
    expect(codFeePaiseOf(row)).toBe(4000);
    expect(codFeePaiseOf({ ...row, total_paise: 37900 })).toBe(0);
    expect(codFeePaiseOf({ ...row, cod_fee_paise: 4000 })).toBe(4000);
  });
});
