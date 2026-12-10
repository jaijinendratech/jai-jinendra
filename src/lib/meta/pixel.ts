"use client";

import {
  META_PIXEL_ID,
  type MetaCustomData,
  type MetaMirroredEvent,
  type MetaStandardEvent,
} from "@/lib/meta/events";
import { trackGaFromMeta } from "@/lib/analytics/ga";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

let initialised = false;

/**
 * Meta's standard base code, run on demand instead of as an inline script so
 * admin routes never load it. Calls made before fbevents.js arrives are queued.
 */
export function ensureMetaPixel(): boolean {
  if (!META_PIXEL_ID || typeof window === "undefined") return false;
  if (initialised) return true;
  initialised = true;

  if (!window.fbq) {
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    window.fbq = fbq;
    window._fbq = fbq;

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
  }

  window.fbq("init", META_PIXEL_ID);
  return true;
}

function newEventId(name: string) {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${name}_${rand}`;
}

/** Page view: browser Pixel only (mirroring every page view to the server would cost a function call per page). */
export function trackMetaPageView() {
  if (!ensureMetaPixel()) return;
  window.fbq?.("track", "PageView");
}

/**
 * Track a standard event in the browser and mirror it to the Conversions API
 * with the same event id, so Meta deduplicates the pair. Never throws.
 */
export function trackMeta(
  eventName: MetaStandardEvent,
  customData: MetaCustomData = {},
  options: { eventId?: string; mirror?: boolean } = {},
) {
  // Every storefront event also goes to Google Analytics (no-op without an id).
  trackGaFromMeta(eventName, customData);
  try {
    if (!ensureMetaPixel()) return;
    const eventId = options.eventId ?? newEventId(eventName);
    window.fbq?.("track", eventName, customData, { eventID: eventId });

    const mirror = options.mirror ?? eventName !== "Purchase";
    if (!mirror || eventName === "Purchase" || eventName === "PageView") return;

    void fetch("/api/meta/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        eventName: eventName as MetaMirroredEvent,
        eventId,
        sourceUrl: window.location.href,
        customData,
      }),
    }).catch(() => undefined);
  } catch {
    // Tracking must never break the storefront.
  }
}
