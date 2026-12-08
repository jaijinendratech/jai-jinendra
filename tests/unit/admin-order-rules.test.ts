import { describe, expect, it } from "vitest";
import {
  cancelRefundPlan,
  orderStatusChangeError,
  orderStatusOptions,
  paymentStatusChangeError,
  type AdminOrderSnapshot,
} from "@/lib/admin/order-rules";
import {
  friendlyActionError,
  friendlyDbError,
  isAdminActionResult,
} from "@/lib/admin/action-result";

const paidRazorpay: AdminOrderSnapshot = {
  status: "confirmed",
  payment_method: "razorpay",
  payment_status: "paid",
  razorpay_payment_id: "pay_123",
};

describe("cancelRefundPlan", () => {
  it("refunds a paid Razorpay order", () => {
    expect(cancelRefundPlan(paidRazorpay)).toEqual({
      kind: "refund",
      paymentId: "pay_123",
    });
  });

  it("just cancels when the payment is already refunded", () => {
    expect(
      cancelRefundPlan({ ...paidRazorpay, payment_status: "refunded" }),
    ).toEqual({ kind: "none" });
  });

  it.each(["pending", "failed"] as const)(
    "has nothing to refund when payment is %s",
    (payment_status) => {
      expect(cancelRefundPlan({ ...paidRazorpay, payment_status })).toEqual({
        kind: "none",
      });
    },
  );

  it("has nothing to refund for legacy COD orders, even when marked paid", () => {
    expect(
      cancelRefundPlan({
        ...paidRazorpay,
        payment_method: "cod",
        razorpay_payment_id: null,
      }),
    ).toEqual({ kind: "none" });
  });

  it("blocks with a readable message when a paid order has no payment id", () => {
    const plan = cancelRefundPlan({ ...paidRazorpay, razorpay_payment_id: " " });
    expect(plan.kind).toBe("blocked");
    if (plan.kind === "blocked") expect(plan.error).toMatch(/Razorpay/);
  });
});

describe("orderStatusChangeError", () => {
  it("allows normal forward moves and cancelling", () => {
    expect(orderStatusChangeError(paidRazorpay, "dispatched")).toBeNull();
    expect(orderStatusChangeError(paidRazorpay, "cancelled")).toBeNull();
  });

  it("allows a no-op change, including cancelled -> cancelled", () => {
    expect(
      orderStatusChangeError({ ...paidRazorpay, status: "cancelled" }, "cancelled"),
    ).toBeNull();
  });

  it("refuses to reopen a cancelled order", () => {
    expect(
      orderStatusChangeError({ ...paidRazorpay, status: "cancelled" }, "confirmed"),
    ).toMatch(/cannot be reopened/);
  });

  it("refuses COD confirmed for an online order", () => {
    expect(orderStatusChangeError(paidRazorpay, "cod_confirmed")).toMatch(
      /Cash on delivery/,
    );
  });

  it("still lets legacy COD orders move between their statuses", () => {
    const cod = { status: "pending_payment" as const, payment_method: "cod" };
    expect(orderStatusChangeError(cod, "cod_confirmed")).toBeNull();
  });
});

describe("paymentStatusChangeError", () => {
  it("refuses a manual Refunded on a paid Razorpay payment", () => {
    expect(paymentStatusChangeError(paidRazorpay, "refunded")).toMatch(
      /Cancelled/,
    );
  });

  it("allows other manual payment changes", () => {
    expect(paymentStatusChangeError(paidRazorpay, "failed")).toBeNull();
    expect(
      paymentStatusChangeError(
        { ...paidRazorpay, payment_status: "pending", razorpay_payment_id: null },
        "paid",
      ),
    ).toBeNull();
    expect(
      paymentStatusChangeError(
        { ...paidRazorpay, payment_method: "cod", razorpay_payment_id: null },
        "refunded",
      ),
    ).toBeNull();
  });
});

describe("orderStatusOptions", () => {
  it("hides COD confirmed for new orders", () => {
    expect(orderStatusOptions("confirmed")).not.toContain("cod_confirmed");
    expect(orderStatusOptions("confirmed")).toContain("cancelled");
  });

  it("keeps COD confirmed for a legacy order already in it", () => {
    expect(orderStatusOptions("cod_confirmed")).toContain("cod_confirmed");
  });
});

describe("friendlyActionError", () => {
  it("explains a stale deployment", () => {
    expect(
      friendlyActionError(
        new Error('Server Action "abc" was not found on the server.'),
        "x",
      ),
    ).toMatch(/Refresh the page/);
  });

  it("replaces the production-masked message", () => {
    expect(
      friendlyActionError(
        new Error(
          "An error occurred in the Server Components render. The specific message is omitted in production builds",
        ),
        "x",
      ),
    ).toMatch(/Something went wrong/);
  });

  it("passes our own messages through and falls back when empty", () => {
    expect(friendlyActionError(new Error("Razorpay refund failed: x"), "f")).toBe(
      "Razorpay refund failed: x",
    );
    expect(friendlyActionError(undefined, "fallback")).toBe("fallback");
  });
});

describe("friendlyDbError / isAdminActionResult", () => {
  it("maps known database errors", () => {
    expect(friendlyDbError("Order not found")).toMatch(/no longer exists/);
    expect(
      friendlyDbError("Could not find the function public.admin_cancel_order"),
    ).toMatch(/migrations/);
    expect(friendlyDbError("boom")).toBe("Database error: boom");
  });

  it("recognises action results", () => {
    expect(isAdminActionResult({ ok: false, error: "x" })).toBe(true);
    expect(isAdminActionResult(undefined)).toBe(false);
    expect(isAdminActionResult({ ok: "yes" })).toBe(false);
  });
});
