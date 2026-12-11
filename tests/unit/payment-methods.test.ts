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

  it("keeps a legacy ₹20 prepaid discount in total_discount", async () => {
    const payload = await capturePayload({
      paymentMethod: "razorpay",
      couponDiscountRupees: 50,
      prepaidDiscountRupees: 20,
    });
    expect(payload.total_discount).toBe(70);
  });
});
