/**
 * Admin-editable discount for paying online (Razorpay), stored in
 * content_blocks: store / prepaid_discount. Never applies to cash on delivery.
 */
export type PrepaidDiscountRule = {
  enabled: boolean;
  /** "percent": `value` is a whole percent; "flat": `value` is paise. */
  type: "percent" | "flat";
  value: number;
  /** Percent only: the most it can take off, in paise. 0 = no cap. */
  maxPaise: number;
  /** Order value (after coupon) needed before it applies, in paise. 0 = any. */
  minOrderPaise: number;
};

export const DEFAULT_PREPAID_DISCOUNT_RULE: PrepaidDiscountRule = {
  enabled: false,
  type: "percent",
  value: 0,
  maxPaise: 0,
  minOrderPaise: 0,
};

export const PREPAID_MAX_PERCENT = 50;
export const PREPAID_MAX_PAISE = 1_000_000; // ₹10,000 sanity cap

function int(value: unknown, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function parsePrepaidDiscountRule(raw: unknown): PrepaidDiscountRule {
  if (!raw || typeof raw !== "object") return DEFAULT_PREPAID_DISCOUNT_RULE;
  const c = raw as Record<string, unknown>;
  const type = c.type === "flat" ? "flat" : "percent";
  const value =
    type === "percent"
      ? int(c.value, 0, PREPAID_MAX_PERCENT)
      : int(c.value, 0, PREPAID_MAX_PAISE);
  return {
    enabled: c.enabled === true && value > 0,
    type,
    value,
    maxPaise: int(c.maxPaise, 0, PREPAID_MAX_PAISE),
    minOrderPaise: int(c.minOrderPaise, 0, PREPAID_MAX_PAISE),
  };
}

/**
 * Prepaid discount in paise for an order whose subtotal after coupon is
 * `discountedSubtotalPaise`. Never more than that amount.
 */
export function calculatePrepaidDiscountPaise(
  rule: PrepaidDiscountRule | null | undefined,
  discountedSubtotalPaise: number,
): number {
  if (!rule?.enabled || rule.value <= 0) return 0;
  const base = Math.max(0, Math.round(discountedSubtotalPaise));
  if (base === 0 || base < rule.minOrderPaise) return 0;
  let off =
    rule.type === "percent"
      ? Math.floor((base * rule.value) / 100)
      : rule.value;
  if (rule.type === "percent" && rule.maxPaise > 0) {
    off = Math.min(off, rule.maxPaise);
  }
  return Math.min(Math.max(0, off), base);
}

/** Short label for checkout, e.g. "5% off" or "₹50 off". */
export function describePrepaidDiscount(rule: PrepaidDiscountRule): string {
  if (!rule.enabled || rule.value <= 0) return "";
  const amount =
    rule.type === "percent"
      ? `${rule.value}% off`
      : `₹${(rule.value / 100).toLocaleString("en-IN")} off`;
  const cap =
    rule.type === "percent" && rule.maxPaise > 0
      ? ` (up to ₹${(rule.maxPaise / 100).toLocaleString("en-IN")})`
      : "";
  const min =
    rule.minOrderPaise > 0
      ? ` on orders of ₹${(rule.minOrderPaise / 100).toLocaleString("en-IN")}+`
      : "";
  return `${amount}${cap}${min}`;
}
