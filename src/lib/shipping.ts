import {
  calculatePrepaidDiscountPaise,
  type PrepaidDiscountRule,
} from "@/lib/prepaid-discount";
import { DEFAULT_SHIPPING_RULE, type ShippingRule } from "@/lib/shipping-rule";

/** Flat handling fee added to every cash-on-delivery order (₹40, in paise). */
export const COD_FEE_PAISE = 4000;

/**
 * COD fee of an order row. Uses the stored `cod_fee_paise` when present and
 * otherwise derives it from the other columns, so rows read before the column
 * existed (or by a query that does not select it) still show the right amount.
 */
export function codFeePaiseOf(order: {
  cod_fee_paise?: number | null;
  subtotal_paise: number;
  discount_paise?: number | null;
  prepaid_discount_paise?: number | null;
  shipping_paise?: number | null;
  total_paise: number;
}): number {
  if (typeof order.cod_fee_paise === "number") return order.cod_fee_paise;
  const base =
    order.subtotal_paise -
    (order.discount_paise ?? 0) -
    (order.prepaid_discount_paise ?? 0) +
    (order.shipping_paise ?? 0);
  return Math.max(0, order.total_paise - base);
}

/** v1: static 6-digit pincode check (India). */
export function isValidPincode(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode.trim());
}

export function calculateShippingPaise(
  subtotalPaise: number,
  rule: ShippingRule = DEFAULT_SHIPPING_RULE,
): number {
  if (subtotalPaise >= rule.freeAbovePaise) return 0;
  return rule.tiers?.find((tier) => subtotalPaise < tier.belowPaise)?.chargePaise ?? rule.flatPaise;
}

export function calculateOrderTotals(
  subtotalPaise: number,
  discountPaise = 0,
  opts?: {
    shippingRule?: ShippingRule;
    /** Applied only when paymentMethod is "razorpay" (pay online). */
    prepaidRule?: PrepaidDiscountRule | null;
    paymentMethod?: "razorpay" | "cod";
  },
) {
  const safeSubtotal = Math.max(0, subtotalPaise);
  const safeDiscount = Math.min(Math.max(0, discountPaise), safeSubtotal);
  const discountedSubtotal = Math.max(0, subtotalPaise - safeDiscount);
  // Prepaid discount is on top of any coupon, on the post-coupon subtotal.
  const prepaidDiscountPaise =
    opts?.paymentMethod === "razorpay"
      ? calculatePrepaidDiscountPaise(opts.prepaidRule, discountedSubtotal)
      : 0;
  // Shipping thresholds use the subtotal before discounts.
  const shippingPaise = calculateShippingPaise(subtotalPaise, opts?.shippingRule);
  // Flat COD handling fee: only for cash on delivery, never for online payment.
  const codFeePaise = opts?.paymentMethod === "cod" ? COD_FEE_PAISE : 0;
  return {
    subtotalPaise,
    discountPaise: safeDiscount,
    prepaidDiscountPaise,
    shippingPaise,
    codFeePaise,
    totalPaise:
      discountedSubtotal - prepaidDiscountPaise + shippingPaise + codFeePaise,
  };
}
