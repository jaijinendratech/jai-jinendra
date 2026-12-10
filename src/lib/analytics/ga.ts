"use client";

import type { MetaCustomData, MetaStandardEvent } from "@/lib/meta/events";

/** GA4 measurement id, e.g. G-XXXXXXXXXX. Empty disables Google Analytics. */
export const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "";

type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

let initialised = false;

/**
 * Google's gtag.js snippet, run on demand (like the Meta Pixel) so admin routes
 * never load it. Page views are sent manually on each client navigation, so the
 * automatic one is turned off to avoid double counting.
 */
export function ensureGoogleAnalytics(): boolean {
  if (!GA_MEASUREMENT_ID || typeof window === "undefined") return false;
  if (initialised) return true;
  initialised = true;

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // gtag.js expects the `arguments` object itself, not an array.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
    document.head.appendChild(script);
  }
  window.gtag("js", new Date());
  window.gtag("config", GA_MEASUREMENT_ID, { send_page_view: false });
  return true;
}

export function trackGaPageView() {
  if (!ensureGoogleAnalytics()) return;
  window.gtag?.("event", "page_view", {
    page_location: window.location.href,
    page_path: window.location.pathname,
    page_title: document.title,
  });
}

/** GA4 recommended ecommerce event names for each Meta standard event. */
const GA_EVENT_NAMES: Partial<Record<MetaStandardEvent, string>> = {
  ViewContent: "view_item",
  AddToCart: "add_to_cart",
  InitiateCheckout: "begin_checkout",
  AddPaymentInfo: "add_payment_info",
  Purchase: "purchase",
  Search: "search",
  Lead: "generate_lead",
  Contact: "contact",
};

/**
 * Forward a storefront event to GA4 using the recommended ecommerce schema.
 * Called from `trackMeta`, so every tracked action reaches both tools. Never throws.
 */
export function trackGaFromMeta(
  eventName: MetaStandardEvent,
  data: MetaCustomData = {},
) {
  try {
    const gaName = GA_EVENT_NAMES[eventName];
    if (!gaName || !ensureGoogleAnalytics()) return;

    const items = data.contents?.length
      ? data.contents.map((c) => ({
          item_id: c.id,
          quantity: c.quantity,
          ...(c.item_price !== undefined ? { price: c.item_price } : {}),
          ...(data.content_name && data.contents?.length === 1
            ? { item_name: data.content_name }
            : {}),
          ...(data.content_category ? { item_category: data.content_category } : {}),
        }))
      : (data.content_ids ?? []).map((id) => ({
          item_id: id,
          ...(data.content_name ? { item_name: data.content_name } : {}),
        }));

    const params: Record<string, unknown> = {};
    if (data.value !== undefined) params.value = data.value;
    if (data.value !== undefined || data.currency) params.currency = data.currency ?? "INR";
    if (items.length) params.items = items;
    if (data.order_id) params.transaction_id = data.order_id;
    if (data.search_string) params.search_term = data.search_string;

    window.gtag?.("event", gaName, params);
  } catch {
    // Analytics must never break the storefront.
  }
}
