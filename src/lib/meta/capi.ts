import { createHash } from "crypto";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  META_PIXEL_ID,
  paiseToRupees,
  purchaseEventId,
  type MetaCustomData,
  type MetaStandardEvent,
} from "@/lib/meta/events";

/**
 * Meta Conversions API (server-side events).
 *
 * Every send is best effort: it runs after the response via `after()`, has a
 * short timeout and never throws, so ads tracking can never break checkout.
 */

const GRAPH_API_VERSION = "v24.0";
const SEND_TIMEOUT_MS = 4000;

function accessToken() {
  return process.env.META_CONVERSIONS_API_TOKEN?.trim() || "";
}

export function isMetaCapiConfigured() {
  return Boolean(META_PIXEL_ID && accessToken());
}

/** Browser identifiers captured during the request (unavailable inside `after()`). */
export type MetaBrowserContext = {
  fbp?: string;
  fbc?: string;
  ip?: string;
  userAgent?: string;
  sourceUrl?: string;
};

export type MetaCustomer = {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  /** Our user id; hashed before sending. */
  externalId?: string | null;
};

export type MetaServerEvent = {
  eventName: MetaStandardEvent;
  eventId: string;
  customData?: MetaCustomData;
  customer?: MetaCustomer;
  browser?: MetaBrowserContext;
};

/**
 * Read `_fbp` / `_fbc` cookies (set by the Pixel) plus IP and user agent.
 * Call only while handling a request that came from the shopper's browser,
 * never from a webhook (that would attribute Razorpay's IP to the customer).
 */
export async function readMetaBrowserContext(
  sourceUrl?: string,
): Promise<MetaBrowserContext> {
  try {
    const [jar, h] = await Promise.all([cookies(), headers()]);
    const ip =
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-real-ip")?.trim() ||
      undefined;
    return {
      fbp: jar.get("_fbp")?.value,
      fbc: jar.get("_fbc")?.value,
      ip,
      userAgent: h.get("user-agent") ?? undefined,
      sourceUrl: sourceUrl || h.get("referer") || undefined,
    };
  } catch {
    return {};
  }
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hashed(value: string | null | undefined) {
  return value ? [sha256(value)] : undefined;
}

function normEmail(email?: string | null) {
  const v = email?.trim().toLowerCase();
  return v && v.includes("@") ? v : null;
}

/** Digits with country code, e.g. 919876543210. */
function normPhone(phone?: string | null) {
  let digits = phone?.replace(/\D/g, "") ?? "";
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 ? digits : null;
}

function normLetters(value?: string | null) {
  const v = value?.toLowerCase().replace(/[^\p{L}]/gu, "");
  return v || null;
}

function splitName(name?: string | null) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (parts.length === 0) return { first: null, last: null };
  return {
    first: normLetters(parts[0]),
    last: parts.length > 1 ? normLetters(parts[parts.length - 1]) : null,
  };
}

function buildUserData(customer: MetaCustomer = {}, browser: MetaBrowserContext = {}) {
  const { first, last } = splitName(customer.name);
  const zip = customer.pincode?.replace(/\D/g, "") || null;
  const data: Record<string, unknown> = {
    em: hashed(normEmail(customer.email)),
    ph: hashed(normPhone(customer.phone)),
    fn: hashed(first),
    ln: hashed(last),
    ct: hashed(normLetters(customer.city)),
    st: hashed(normLetters(customer.state)),
    zp: hashed(zip),
    country: hashed("in"),
    external_id: hashed(customer.externalId?.trim() || null),
    client_ip_address: browser.ip,
    client_user_agent: browser.userAgent,
    fbp: browser.fbp,
    fbc: browser.fbc,
  };
  for (const key of Object.keys(data)) {
    if (data[key] === undefined) delete data[key];
  }
  return data;
}

/** Send one event now. Resolves to false on any failure; never throws. */
export async function sendMetaEvent(event: MetaServerEvent): Promise<boolean> {
  if (!isMetaCapiConfigured()) return false;

  const testCode = process.env.META_TEST_EVENT_CODE?.trim();
  const body = {
    data: [
      {
        event_name: event.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: event.eventId,
        action_source: "website",
        event_source_url: event.browser?.sourceUrl,
        user_data: buildUserData(event.customer, event.browser),
        custom_data: event.customData ?? {},
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
    access_token: accessToken(),
  };

  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${META_PIXEL_ID}/events`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        cache: "no-store",
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(
        JSON.stringify({
          event: "meta_capi_error",
          meta_event: event.eventName,
          status: res.status,
          detail: detail.slice(0, 300),
        }),
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: "meta_capi_error",
        meta_event: event.eventName,
        error: err instanceof Error ? err.message : "unknown",
      }),
    );
    return false;
  }
}

/** Fire-and-forget after the response is sent. */
export function queueMetaEvent(event: MetaServerEvent) {
  if (!isMetaCapiConfigured()) return;
  after(() => sendMetaEvent(event).then(() => undefined));
}

type OrderForMeta = {
  id: string;
  order_number: string;
  user_id: string | null;
  total_paise: number;
  customer_email: string | null;
  customer_phone: string | null;
  address_snapshot: unknown;
  order_items: { variant_id: string | null; qty: number; unit_price_paise: number }[];
};

/**
 * Server-side Purchase for a confirmed order (online payment
 * captured). The browser fires the same event id, so Meta counts it once.
 * Pass `browser` only from a request made by the shopper's own browser.
 */
export function queueMetaPurchase(orderId: string, browser?: MetaBrowserContext) {
  if (!isMetaCapiConfigured()) return;
  after(async () => {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from("orders")
        .select(
          "id, order_number, user_id, total_paise, customer_email, customer_phone, address_snapshot, order_items ( variant_id, qty, unit_price_paise )",
        )
        .eq("id", orderId)
        .maybeSingle();
      const order = data as unknown as OrderForMeta | null;
      if (!order) return;

      const address = (order.address_snapshot ?? {}) as {
        name?: string;
        city?: string;
        state?: string;
        pincode?: string;
      };
      const items = (order.order_items ?? []).filter((i) => i.variant_id);
      const contents = items.map((i) => ({
        id: i.variant_id as string,
        quantity: i.qty,
        item_price: paiseToRupees(i.unit_price_paise),
      }));

      const sent = await sendMetaEvent({
        eventName: "Purchase",
        eventId: purchaseEventId(order.id),
        customData: {
          currency: "INR",
          value: paiseToRupees(order.total_paise),
          content_type: "product",
          content_ids: contents.map((c) => c.id),
          contents,
          num_items: contents.reduce((sum, c) => sum + c.quantity, 0),
          order_id: order.order_number,
        },
        customer: {
          email: order.customer_email,
          phone: order.customer_phone,
          name: address.name,
          city: address.city,
          state: address.state,
          pincode: address.pincode,
          externalId: order.user_id,
        },
        browser,
      });
      if (sent) {
        console.info(
          JSON.stringify({
            event: "meta_capi_sent",
            meta_event: "Purchase",
            order_number: order.order_number,
            with_browser_ids: Boolean(browser?.fbp || browser?.fbc),
          }),
        );
      }
    } catch (err) {
      console.warn(
        JSON.stringify({
          event: "meta_capi_error",
          meta_event: "Purchase",
          error: err instanceof Error ? err.message : "unknown",
        }),
      );
    }
  });
}
