import {
  calculatePrepaidDiscountPaise,
  type PrepaidDiscountRule,
} from "@/lib/prepaid-discount";
import { DEFAULT_SHIPPING_RULE, type ShippingRule } from "@/lib/shipping-rule";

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
  return {
    subtotalPaise,
    discountPaise: safeDiscount,
    prepaidDiscountPaise,
    shippingPaise,
    totalPaise: discountedSubtotal - prepaidDiscountPaise + shippingPaise,
  };
}
