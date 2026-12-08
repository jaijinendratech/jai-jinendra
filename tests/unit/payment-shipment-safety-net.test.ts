import { beforeEach, describe, expect, it, vi } from "vitest";

const createShipmentMock = vi.fn();
const afterCallbacks: (() => unknown)[] = [];
let selectedOrder: Record<string, unknown> | null = null;
let rpcResult: Record<string, unknown> | null = null;

vi.mock("next/server", () => ({
  after: (cb: () => unknown) => {
    afterCallbacks.push(cb);
  },
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/cart/cart-service", () => ({
  getCartSummary: vi.fn(),
  clearCartForUser: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/shipping", () => ({ calculateOrderTotals: vi.fn() }));
vi.mock("@/lib/shipping-rule.server", () => ({ getShippingRule: vi.fn() }));
vi.mock("@/lib/coupons", () => ({
  redeemCouponForOrder: vi.fn(),
  validateCouponCode: vi.fn(),
}));
vi.mock("@/lib/payments/razorpay", () => ({
  createRazorpayOrder: vi.fn(),
  MIN_AMOUNT_PAISE: 100,
  RAZORPAY_UNAVAILABLE_MESSAGE: "unavailable",
}));
vi.mock("@/lib/email/resend", () => ({
  sendNewOrderAlertEmail: vi.fn().mockResolvedValue(undefined),
  sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/meta/capi", () => ({ queueMetaPurchase: vi.fn() }));
vi.mock("@/lib/orders/shipping", () => ({ ensureShiprocketShipment: vi.fn() }));
vi.mock("@/lib/orders/shipment-queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/orders/shipment-queue")>();
  return {
    ...actual,
    logShipmentEvent: vi.fn(),
    createShipmentAndRecord: (...args: unknown[]) => createShipmentMock(...args),
  };
});

function query() {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    returns: () => Promise.resolve({ data: [], error: null }),
    maybeSingle: () => Promise.resolve({ data: selectedOrder, error: null }),
  };
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => query(),
    rpc: () => Promise.resolve({ data: rpcResult, error: null }),
  }),
}));

const baseOrder = {
  id: "489d1a30-4f61-4d10-8ea2-06b4ed69e4e0",
  order_number: "JJ-MX7EZIRV-OUJMJY",
  user_id: null,
  status: "confirmed",
  payment_status: "paid",
  payment_method: "razorpay",
  total_paise: 50000,
  discount_paise: 0,
  customer_email: null,
  customer_phone: "9876543210",
  address_snapshot: { name: "Test" },
  shipment_id: null,
  awb_code: null,
  shipping_status: null,
  shipping_error: null,
};

async function confirm(source?: "verify_payment" | "webhook") {
  const { handleRazorpayPaymentSuccess } = await import("@/lib/orders/create-order");
  await handleRazorpayPaymentSuccess({
    razorpayOrderId: "order_x",
    razorpayPaymentId: "pay_x",
    source,
  });
  for (const cb of afterCallbacks.splice(0)) await cb();
}

beforeEach(() => {
  createShipmentMock.mockReset().mockResolvedValue({ ok: true, created: true });
  afterCallbacks.length = 0;
  selectedOrder = null;
  rpcResult = null;
});

describe("handleRazorpayPaymentSuccess shipment queueing", () => {
  it("queues the shipment when it confirms a pending payment", async () => {
    selectedOrder = { ...baseOrder, status: "pending_payment", payment_status: "pending" };
    rpcResult = { ...baseOrder };
    await confirm("verify_payment");
    expect(createShipmentMock).toHaveBeenCalledWith(baseOrder.id, "verify_payment");
  });

  it("does not ship when the RPC left the payment unpaid", async () => {
    selectedOrder = { ...baseOrder, status: "pending_payment", payment_status: "pending" };
    rpcResult = { ...baseOrder, status: "pending_payment", payment_status: "failed" };
    await confirm("verify_payment");
    expect(createShipmentMock).not.toHaveBeenCalled();
  });

  it("re-queues an already-paid order that silently missed its shipment (webhook replay)", async () => {
    selectedOrder = { ...baseOrder };
    await confirm("webhook");
    expect(createShipmentMock).toHaveBeenCalledWith(baseOrder.id, "webhook");
  });

  it("leaves already-paid orders with a shipment, attempt or recorded error alone", async () => {
    for (const patch of [
      { shipment_id: "123" },
      { shipping_status: "creating" },
      { shipping_error: "Please recharge your ShipRocket wallet." },
      { payment_status: "refunded" },
    ]) {
      selectedOrder = { ...baseOrder, ...patch };
      await confirm("webhook");
    }
    expect(createShipmentMock).not.toHaveBeenCalled();
  });
});
