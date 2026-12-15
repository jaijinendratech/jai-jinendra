import { describe, expect, it } from "vitest";
import {
  calculatePrepaidDiscountPaise,
  parsePrepaidDiscountRule,
} from "@/lib/prepaid-discount";
import { calculateOrderTotals } from "@/lib/shipping";

const percent = parsePrepaidDiscountRule({
  enabled: true,
  type: "percent",
  value: 5,
  maxPaise: 10_000,
  minOrderPaise: 50_000,
});

describe("prepaid discount", () => {
  it("is off by default and for bad input", () => {
    expect(parsePrepaidDiscountRule(null).enabled).toBe(false);
    expect(parsePrepaidDiscountRule({ enabled: true, value: 0 }).enabled).toBe(false);
    expect(parsePrepaidDiscountRule({ enabled: true, type: "percent", value: 90 }).value).toBe(50);
  });

  it("applies percent with cap and minimum", () => {
    expect(calculatePrepaidDiscountPaise(percent, 40_000)).toBe(0);
    expect(calculatePrepaidDiscountPaise(percent, 100_000)).toBe(5_000);
    expect(calculatePrepaidDiscountPaise(percent, 1_000_000)).toBe(10_000);
  });

  it("applies flat but never more than the order", () => {
    const flat = parsePrepaidDiscountRule({ enabled: true, type: "flat", value: 5_000 });
    expect(calculatePrepaidDiscountPaise(flat, 3_000)).toBe(3_000);
    expect(calculatePrepaidDiscountPaise(flat, 80_000)).toBe(5_000);
  });

  it("only applies to online payment, after coupon", () => {
    const online = calculateOrderTotals(100_000, 10_000, {
      prepaidRule: percent,
      paymentMethod: "razorpay",
    });
    expect(online.prepaidDiscountPaise).toBe(4_500);
    expect(online.totalPaise).toBe(100_000 - 10_000 - 4_500 + online.shippingPaise);

    const cod = calculateOrderTotals(100_000, 10_000, {
      prepaidRule: percent,
      paymentMethod: "cod",
    });
    expect(cod.prepaidDiscountPaise).toBe(0);
  });
});
