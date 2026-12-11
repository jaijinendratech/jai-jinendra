import type { OrderStatus, PaymentStatus } from "@/types/database";
import { ORDER_STATUSES } from "@/lib/admin/status";

/** The order columns the admin status/payment rules need. */
export type AdminOrderSnapshot = {
  status: OrderStatus;
  payment_method: string;
  payment_status: PaymentStatus;
  razorpay_payment_id: string | null;
};

export type CancelRefundPlan =
  | { kind: "none" }
  | { kind: "refund"; paymentId: string }
  | { kind: "blocked"; error: string };

/**
 * What must happen to the money before an order is cancelled.
 * Only a Razorpay payment still marked "paid" is refunded. Anything already
 * refunded (by an earlier cancel attempt or in the Razorpay dashboard),
 * pending, failed or legacy COD is simply cancelled.
 */
export function cancelRefundPlan(order: AdminOrderSnapshot): CancelRefundPlan {
  if (order.payment_method !== "razorpay" || order.payment_status !== "paid") {
    return { kind: "none" };
  }
  const paymentId = order.razorpay_payment_id?.trim();
  if (!paymentId) {
    return {
      kind: "blocked",
      error:
        "This order is marked Paid but has no Razorpay payment ID, so it cannot be refunded automatically. Refund it in the Razorpay dashboard, set Payment to Refunded, then cancel the order.",
    };
  }
  return { kind: "refund", paymentId };
}

/** Why an order status change is not allowed, or null when it is. */
export function orderStatusChangeError(
  order: Pick<AdminOrderSnapshot, "status" | "payment_method">,
  next: OrderStatus,
): string | null {
  if (order.status === next) return null;
  if (order.status === "cancelled") {
    return "This order is cancelled: its stock was returned and any payment refunded, so it cannot be reopened. Ask the customer to place a new order.";
  }
  if (next === "cod_confirmed" && order.payment_method !== "cod") {
    return "COD confirmed is only for Cash on delivery orders. Use Confirmed for paid online orders.";
  }
  return null;
}

/** Why a payment status change is not allowed, or null when it is. */
export function paymentStatusChangeError(
  order: AdminOrderSnapshot,
  next: PaymentStatus,
): string | null {
  if (order.payment_status === next) return null;
  if (
    next === "refunded" &&
    order.payment_method === "razorpay" &&
    order.payment_status === "paid" &&
    order.razorpay_payment_id
  ) {
    return "Marking this Refunded does not send any money back. To refund the customer, set the order status to Cancelled: that refunds through Razorpay (if you already refunded it in the Razorpay dashboard, it will not refund twice).";
  }
  return null;
}

/**
 * Statuses offered in the admin dropdown for an order. COD orders start in
 * "COD confirmed", so it is only listed for orders already in it.
 */
export function orderStatusOptions(current: string): OrderStatus[] {
  return ORDER_STATUSES.filter(
    (status) => status !== "cod_confirmed" || current === "cod_confirmed",
  );
}
