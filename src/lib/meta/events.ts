/**
 * Meta (Facebook) Pixel + Conversions API: shared names and payload shapes.
 * Safe to import from client and server code (no secrets, no Node APIs).
 */

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || "";

/**
 * Events the browser may ask the server to mirror via the Conversions API.
 * Purchase is deliberately absent: it is only ever sent by the server, from
 * the confirmed-order path, so it cannot be spoofed from the browser.
 */
export const BROWSER_MIRRORED_EVENTS = [
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "AddPaymentInfo",
  "Search",
  "Lead",
  "Contact",
] as const;

export type MetaMirroredEvent = (typeof BROWSER_MIRRORED_EVENTS)[number];
export type MetaStandardEvent = MetaMirroredEvent | "PageView" | "Purchase";

export type MetaContent = {
  /** Variant UUID: the same id the catalog feed uses, so catalog ads can match. */
  id: string;
  quantity: number;
  /** Rupees, not paise. */
  item_price?: number;
};

export type MetaCustomData = {
  currency?: "INR";
  /** Rupees, not paise. */
  value?: number;
  content_ids?: string[];
  content_name?: string;
  content_category?: string;
  content_type?: "product" | "product_group";
  contents?: MetaContent[];
  num_items?: number;
  search_string?: string;
  order_id?: string;
};

/** Event id shared by the browser Pixel and the server so Meta deduplicates them. */
export function purchaseEventId(orderId: string) {
  return `purchase_${orderId}`;
}

export function paiseToRupees(paise: number) {
  return Math.round(paise) / 100;
}
