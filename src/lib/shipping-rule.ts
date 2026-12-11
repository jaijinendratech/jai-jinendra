import {
  FLAT_SHIPPING_PAISE,
  FREE_SHIPPING_THRESHOLD_PAISE,
} from "@/lib/cart/constants";

/** Admin-editable storefront shipping charge (content_blocks: store / shipping). */
export type ShippingRule = {
  /** Charged when neither a tier nor free shipping applies. */
  flatPaise: number;
  /** Subtotal (before discounts) at or above which shipping is free. */
  freeAbovePaise: number;
  /** Small-order charges with exclusive upper bounds, sorted lowest first. */
  tiers?: ShippingTier[];
};

export type ShippingTier = { belowPaise: number; chargePaise: number };

export const DEFAULT_SHIPPING_RULE: ShippingRule = {
  flatPaise: FLAT_SHIPPING_PAISE,
  freeAbovePaise: FREE_SHIPPING_THRESHOLD_PAISE,
};

export const SHIPPING_MAX_PAISE = 1_000_000; // ₹10,000 sanity cap
export const MAX_SHIPPING_TIERS = 3;

function paise(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(SHIPPING_MAX_PAISE, Math.max(0, Math.round(n)));
}

export function parseShippingRule(raw: unknown): ShippingRule {
  if (!raw || typeof raw !== "object") return DEFAULT_SHIPPING_RULE;
  const c = raw as Record<string, unknown>;
  const freeAbovePaise = paise(c.freeAbovePaise, DEFAULT_SHIPPING_RULE.freeAbovePaise);
  const tiers: ShippingTier[] = [];
  if (Array.isArray(c.tiers)) {
    for (const entry of c.tiers) {
      if (!entry || typeof entry !== "object") continue;
      const { belowPaise, chargePaise } = entry as Partial<ShippingTier>;
      if (
        typeof belowPaise !== "number" || !Number.isInteger(belowPaise) ||
        belowPaise <= 0 || belowPaise >= freeAbovePaise ||
        typeof chargePaise !== "number" || !Number.isInteger(chargePaise) ||
        chargePaise < 0 || chargePaise > SHIPPING_MAX_PAISE ||
        tiers.some((tier) => tier.belowPaise === belowPaise)
      ) continue;
      tiers.push({ belowPaise, chargePaise });
      if (tiers.length === MAX_SHIPPING_TIERS) break;
    }
    tiers.sort((a, b) => a.belowPaise - b.belowPaise);
  }
  return {
    flatPaise: paise(c.flatPaise, DEFAULT_SHIPPING_RULE.flatPaise),
    freeAbovePaise,
    ...(tiers.length > 0 ? { tiers } : {}),
  };
}
