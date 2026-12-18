import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

const BASE = "https://apiv2.shiprocket.in/v1/external";

type TokenCache = { token: string; expiresAt: number };
let memoryToken: TokenCache | null = null;

/**
 * After a rejected login, refuse to try again for a while. Shiprocket locks
 * the account ("User blocked due to too many failed login attempts") after a
 * handful of bad logins, and a batch of orders would otherwise burn through
 * them in seconds, keeping the account blocked even after the password is fixed.
 */
const LOGIN_FAILURE_COOLDOWN_MS = 15 * 60 * 1000;
let lastLoginFailure: { at: number; message: string } | null = null;

/** Test hook. */
export function resetShiprocketLoginStateForTests() {
  memoryToken = null;
  lastLoginFailure = null;
}

export type ShiprocketAddress = {
  name: string;
  phone: string;
  email?: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
};

export type ShiprocketOrderItem = {
  name: string;
  sku: string;
  units: number;
  sellingPriceRupees: number;
};

export type ShiprocketCreateResult = {
  shiprocketOrderId: number | string | null;
  shipmentId: string;
  awbCode: string | null;
  courierName: string | null;
  trackingUrl: string | null;
  shippingStatus: string;
  raw: unknown;
};

function credentials() {
  const email = getEnv("SHIPROCKET_EMAIL", true)!;
  const password = getEnv("SHIPROCKET_PASSWORD", true)!;
  const pickupLocation =
    getEnv("SHIPROCKET_PICKUP_LOCATION")?.trim() || "Primary";
  return { email, password, pickupLocation };
}

export function isShiprocketConfigured(): boolean {
  return Boolean(
    process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD,
  );
}

/**
 * Per-request ceiling. Shipments are created inside `after()`: a hung
 * Shiprocket call would otherwise run until the function is killed, leaving
 * the order stuck in shipping_status "creating" with no error recorded.
 */
const REQUEST_TIMEOUT_MS = 15_000;

/** Shiprocket HTTP failure; `status` lets callers retry auth failures. */
export class ShiprocketError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ShiprocketError";
    this.status = status;
  }
}

async function shiprocketFetch<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...rest,
      headers,
      signal: rest.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new ShiprocketError(
        `Shiprocket did not respond within ${REQUEST_TIMEOUT_MS / 1000}s (${path.split("?")[0]}).`,
        0,
      );
    }
    throw new ShiprocketError(
      `Could not reach Shiprocket: ${err instanceof Error ? err.message : String(err)}`,
      0,
    );
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const msg =
      typeof data === "object" &&
      data &&
      "message" in data &&
      typeof (data as { message: unknown }).message === "string"
        ? (data as { message: string }).message
        : `Shiprocket ${res.status}`;
    throw new ShiprocketError(msg, res.status);
  }

  return data as T;
}

function isAuthError(err: unknown): boolean {
  return err instanceof ShiprocketError && err.status === 401;
}

/**
 * Run `fn` with a Shiprocket token; if Shiprocket rejects it (revoked, or the
 * API user's password changed) log in again once and retry. Without this a
 * cached-but-dead token fails every shipment until it expires (up to 9 days).
 */
async function withShiprocketAuth<T>(
  fn: (token: string) => Promise<T>,
): Promise<T> {
  const token = await getShiprocketToken();
  try {
    return await fn(token);
  } catch (err) {
    if (!isAuthError(err)) throw err;
    console.warn("[shiprocket] token rejected, logging in again");
    return fn(await getShiprocketToken(true));
  }
}

async function loadStoredToken(): Promise<TokenCache | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("integration_tokens")
      .select("token, expires_at")
      .eq("provider", "shiprocket")
      .maybeSingle();
    if (!data?.token || !data.expires_at) return null;
    const expiresAt = new Date(data.expires_at).getTime();
    if (expiresAt <= Date.now() + 60_000) return null;
    return { token: data.token, expiresAt };
  } catch {
    return null;
  }
}

async function persistToken(cache: TokenCache) {
  memoryToken = cache;
  if (!isSupabaseConfigured()) return;
  try {
    const admin = createAdminClient();
    await admin.from("integration_tokens").upsert(
      {
        provider: "shiprocket",
        token: cache.token,
        expires_at: new Date(cache.expiresAt).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "provider" },
    );
  } catch {
    // best-effort shared store
  }
}

export async function getShiprocketToken(force = false): Promise<string> {
  if (
    !force &&
    memoryToken &&
    memoryToken.expiresAt > Date.now() + 60_000
  ) {
    return memoryToken.token;
  }

  if (!force) {
    const stored = await loadStoredToken();
    if (stored) {
      memoryToken = stored;
      return stored.token;
    }
  }

  if (lastLoginFailure && Date.now() - lastLoginFailure.at < LOGIN_FAILURE_COOLDOWN_MS) {
    const minutes = Math.ceil(
      (LOGIN_FAILURE_COOLDOWN_MS - (Date.now() - lastLoginFailure.at)) / 60_000,
    );
    throw new ShiprocketError(
      `${lastLoginFailure.message} (not retrying for ${minutes} min to avoid locking the Shiprocket account; check SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD)`,
      0,
    );
  }

  const { email, password } = credentials();
  let data: { token?: string };
  try {
    data = await shiprocketFetch<{ token?: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = err instanceof ShiprocketError ? err.status : 0;
    // Bad credentials / locked account (4xx) start the cool-down; network
    // errors and Shiprocket outages (5xx, timeouts) do not.
    if (status >= 400 && status < 500) {
      lastLoginFailure = { at: Date.now(), message: `Shiprocket login failed: ${message}` };
    }
    throw new ShiprocketError(
      `Shiprocket login failed: ${message}`,
      // A rejected login is a config problem, not a stale token: never retry it.
      err instanceof ShiprocketError && err.status !== 401 ? err.status : 0,
    );
  }

  if (!data?.token) {
    throw new Error("Shiprocket login did not return a token.");
  }

  lastLoginFailure = null;
  const cache = {
    token: data.token,
    expiresAt: Date.now() + 9 * 24 * 60 * 60 * 1000,
  };
  await persistToken(cache);
  return cache.token;
}

type PickupListResponse = {
  data?: {
    shipping_address?: { pickup_location?: string; id?: number }[];
  };
};

/** Resolve configured pickup nickname, falling back to first warehouse. */
export async function resolvePickupLocation(token: string): Promise<string> {
  const preferred = credentials().pickupLocation;
  try {
    const list = await shiprocketFetch<PickupListResponse>(
      "/settings/company/pickup",
      { method: "GET", token },
    );
    const addresses = list?.data?.shipping_address ?? [];
    if (addresses.length === 0) return preferred;

    const exact = addresses.find(
      (a) =>
        a.pickup_location?.toLowerCase() === preferred.toLowerCase(),
    );
    if (exact?.pickup_location) return exact.pickup_location;

    const partial = addresses.find((a) =>
      a.pickup_location
        ?.toLowerCase()
        .includes(preferred.toLowerCase().slice(0, 12)),
    );
    if (partial?.pickup_location) return partial.pickup_location;

    return addresses[0]?.pickup_location || preferred;
  } catch {
    return preferred;
  }
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "Customer", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function formatOrderDate(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type AdhocCreateResponse = {
  order_id?: number | string;
  shipment_id?: number | string;
  status?: string;
  status_code?: number;
  onboarding_completed_now?: number;
  awb_code?: string | null;
  courier_name?: string | null;
};

type AssignAwbResponse = {
  response?: {
    data?: {
      awb_code?: string;
      courier_name?: string;
      courier_company_id?: number;
      awb_assign_error?: string;
    };
  };
  awb_assign_error?: string;
  message?: string;
};

/**
 * Create a Shiprocket adhoc order and attempt AWB assignment.
 * Called automatically once an order is paid (legacy COD orders still work;
 * new orders are always prepaid). Pickup is NOT
 * requested here, that happens when an admin marks the order ready to ship).
 */
export async function createShiprocketShipment(params: {
  orderNumber: string;
  orderDate?: string | null;
  paymentMethod: "razorpay" | "cod" | string;
  subtotalRupees: number;
  /** Coupon discount in rupees. Combined with prepaid into total_discount. */
  couponDiscountRupees?: number;
  /** Prepaid (Razorpay) discount in rupees. */
  prepaidDiscountRupees?: number;
  /** Shipping charged to the customer, so the COD amount matches the order total. */
  shippingChargesRupees?: number;
  /** Flat COD handling fee in rupees, sent as Shiprocket `transaction_charges` so the COD amount matches the order total. */
  codFeeRupees?: number;
  address: ShiprocketAddress;
  items: ShiprocketOrderItem[];
  /** Optional package defaults (cm / kg). */
  lengthCm?: number;
  breadthCm?: number;
  heightCm?: number;
  weightKg?: number;
}): Promise<ShiprocketCreateResult> {
  if (!params.items.length) {
    throw new Error("Order has no items to ship.");
  }

  // Validate locally before any network call so the stored error is the real cause.
  const { first, last } = splitName(params.address.name);
  const phone = params.address.phone.replace(/\D/g, "").slice(-10);
  if (phone.length !== 10) {
    throw new Error("Customer phone must be a valid 10-digit Indian mobile.");
  }
  const missing = (
    [
      ["address line 1", params.address.line1],
      ["city", params.address.city],
      ["state", params.address.state],
    ] as const
  )
    .filter(([, value]) => !value?.trim())
    .map(([label]) => label);
  if (missing.length) {
    throw new Error(`Shipping address is missing: ${missing.join(", ")}.`);
  }
  if (!/^\d{6}$/.test(params.address.pincode.trim())) {
    throw new Error("Shipping pincode must be 6 digits.");
  }

  const channelOrderId = shiprocketChannelOrderId(params.orderNumber);

  return withShiprocketAuth((token) =>
    createShipmentWithToken(token, params, {
      channelOrderId,
      first,
      last,
      phone,
    }),
  );
}

async function createShipmentWithToken(
  token: string,
  params: Parameters<typeof createShiprocketShipment>[0],
  prepared: { channelOrderId: string; first: string; last: string; phone: string },
): Promise<ShiprocketCreateResult> {
  const { channelOrderId, first, last, phone } = prepared;

  // Idempotency on Shiprocket's side: if an earlier attempt created the order
  // but never saved the shipment id (function killed, DB write failed), link
  // that order instead of creating a duplicate.
  const existing = await findExistingShiprocketShipment(channelOrderId, token);
  if (existing) {
    console.info(
      JSON.stringify({
        event: "shiprocket_existing_order_linked",
        channel_order_id: channelOrderId,
        shipment_id: existing.shipmentId,
      }),
    );
    return finishShipment(token, existing, { reused: true });
  }

  const pickup = await resolvePickupLocation(token);

  const couponDiscount = Math.max(0, params.couponDiscountRupees ?? 0);
  const prepaidDiscount = Math.max(0, params.prepaidDiscountRupees ?? 0);
  const totalDiscount = Math.round(couponDiscount + prepaidDiscount);
  const codFee = Math.max(0, Math.round(params.codFeeRupees ?? 0));

  const payload = {
    order_id: channelOrderId,
    order_date: formatOrderDate(params.orderDate),
    pickup_location: pickup,
    billing_customer_name: first,
    billing_last_name: last || first,
    billing_address: params.address.line1,
    billing_address_2: params.address.line2 || "",
    billing_city: params.address.city,
    billing_pincode: params.address.pincode,
    billing_state: params.address.state,
    billing_country: "India",
    billing_email: params.address.email || "orders@jaijinendrasweets.com",
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: params.items.map((item) => ({
      name: item.name.slice(0, 200),
      sku: (item.sku || "ITEM").slice(0, 50),
      units: item.units,
      selling_price: String(Math.max(1, Math.round(item.sellingPriceRupees))),
    })),
    payment_method: params.paymentMethod === "cod" ? "COD" : "Prepaid",
    sub_total: Math.max(1, Math.round(params.subtotalRupees)),
    shipping_charges: Math.max(0, Math.round(params.shippingChargesRupees ?? 0)),
    ...(totalDiscount > 0 ? { total_discount: totalDiscount } : {}),
    // COD handling fee, only ever on COD shipments.
    ...(params.paymentMethod === "cod" && codFee > 0
      ? { transaction_charges: codFee }
      : {}),
    length: params.lengthCm ?? 20,
    breadth: params.breadthCm ?? 15,
    height: params.heightCm ?? 10,
    weight: params.weightKg ?? 0.5,
  };

  const created = await shiprocketFetch<AdhocCreateResponse>(
    "/orders/create/adhoc",
    {
      method: "POST",
      token,
      body: JSON.stringify(payload),
    },
  );

  const shipmentId = created.shipment_id;
  if (shipmentId == null || shipmentId === "") {
    throw new Error(
      "Shiprocket created the order but returned no shipment_id.",
    );
  }

  return finishShipment(token, {
    shiprocketOrderId: created.order_id ?? null,
    shipmentId: String(shipmentId),
    awbCode: created.awb_code || null,
    courierName: created.courier_name || null,
    raw: created,
  });
}

type ShipmentCore = {
  shiprocketOrderId: number | string | null;
  shipmentId: string;
  awbCode: string | null;
  courierName: string | null;
  raw: unknown;
};

/**
 * Whether the app may pick a courier / generate the AWB itself. Off unless
 * SHIPROCKET_AUTO_ASSIGN_COURIER=true: the team then chooses the courier
 * partner by hand in Shiprocket, and the AWB syncs back through the webhook.
 */
export function isAutoAssignCourierEnabled(): boolean {
  return process.env.SHIPROCKET_AUTO_ASSIGN_COURIER?.trim().toLowerCase() === "true";
}

/** Optional AWB assignment (see isAutoAssignCourierEnabled), then the shape stored on the order. */
async function finishShipment(
  token: string,
  core: ShipmentCore,
  options: { reused?: boolean } = {},
): Promise<ShiprocketCreateResult> {
  let awbCode = core.awbCode;
  let courierName = core.courierName;

  if (!awbCode && isAutoAssignCourierEnabled()) {
    // Non-fatal here: the order exists, admin can retry via "Ready to ship".
    try {
      const assigned = await assignAwb(core.shipmentId, token);
      awbCode = assigned.awbCode;
      courierName = assigned.courierName ?? courierName;
    } catch (err) {
      console.warn(
        "[shiprocket] AWB assign failed:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  const trackingUrl = awbCode
    ? `https://shiprocket.co/tracking/${awbCode}`
    : null;

  return {
    shiprocketOrderId: core.shiprocketOrderId,
    shipmentId: core.shipmentId,
    awbCode,
    courierName,
    trackingUrl,
    shippingStatus: awbCode ? "awb_assigned" : "created",
    raw: options.reused ? { reused: true, order: core.raw } : core.raw,
  };
}

/** Channel order id sent to Shiprocket (the storefront order number, sanitised). */
export function shiprocketChannelOrderId(orderNumber: string): string {
  return orderNumber.replace(/[^a-zA-Z0-9-_]/g, "").slice(0, 50);
}

type ShiprocketListedShipment = {
  id?: number | string | null;
  awb?: string | null;
  awb_code?: string | null;
  courier?: string | null;
  courier_name?: string | null;
};

type ShiprocketListedOrder = {
  id?: number | string | null;
  channel_order_id?: string | null;
  status?: string | null;
  shipments?: ShiprocketListedShipment[] | ShiprocketListedShipment | null;
};

/**
 * Pick the live Shiprocket order whose channel order id is exactly ours from
 * a `GET /orders?search=` response. Cancelled orders are ignored so a retry
 * after an admin cancelled the Shiprocket order creates a fresh one.
 */
export function pickExistingShipment(
  response: unknown,
  channelOrderId: string,
): ShipmentCore | null {
  const list = (response as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) return null;

  for (const entry of list as ShiprocketListedOrder[]) {
    if (!entry || entry.channel_order_id !== channelOrderId) continue;
    if (String(entry.status ?? "").toUpperCase().includes("CANCEL")) continue;

    const shipment = Array.isArray(entry.shipments)
      ? entry.shipments[0]
      : entry.shipments;
    const shipmentId = shipment?.id;
    if (shipmentId == null || shipmentId === "") continue;

    return {
      shiprocketOrderId: entry.id ?? null,
      shipmentId: String(shipmentId),
      awbCode: shipment?.awb_code || shipment?.awb || null,
      courierName: shipment?.courier_name || shipment?.courier || null,
      raw: entry,
    };
  }
  return null;
}

/**
 * Look the order up in Shiprocket before creating it. Lookup failures are not
 * fatal (we fall through to create, as before), except an auth failure, which
 * is rethrown so `withShiprocketAuth` can log in again.
 */
async function findExistingShiprocketShipment(
  channelOrderId: string,
  token: string,
): Promise<ShipmentCore | null> {
  try {
    const res = await shiprocketFetch<unknown>(
      `/orders?search=${encodeURIComponent(channelOrderId)}&per_page=10`,
      { method: "GET", token },
    );
    return pickExistingShipment(res, channelOrderId);
  } catch (err) {
    if (isAuthError(err)) throw err;
    console.warn(
      "[shiprocket] existing-order lookup failed, creating:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

/**
 * Assign a courier / AWB to a shipment. Throws when Shiprocket refuses so the
 * caller can surface the reason (unlike the best-effort call at order creation).
 */
export async function assignAwb(
  shipmentId: string,
  existingToken?: string,
): Promise<{ awbCode: string; courierName: string | null }> {
  const request = (token: string) =>
    shiprocketFetch<AssignAwbResponse>("/courier/assign/awb", {
      method: "POST",
      token,
      body: JSON.stringify({ shipment_id: shipmentId }),
    });
  const assigned = existingToken
    ? await request(existingToken)
    : await withShiprocketAuth(request);
  const awbCode = assigned.response?.data?.awb_code ?? null;
  if (!awbCode) {
    throw new Error(
      assigned.response?.data?.awb_assign_error ||
        assigned.awb_assign_error ||
        assigned.message ||
        "Shiprocket could not assign a courier. Check wallet balance and serviceability in the Shiprocket panel.",
    );
  }
  return {
    awbCode,
    courierName: assigned.response?.data?.courier_name ?? null,
  };
}

export type PickupResult = {
  scheduledAt: string | null;
  token: string | null;
};

type GeneratePickupResponse = {
  pickup_status?: number;
  message?: string;
  response?: {
    pickup_scheduled_date?: string;
    pickup_token_number?: string;
    data?: string;
  };
};

/** Ask Shiprocket's courier to collect the parcel from the pickup location. */
export async function generatePickup(shipmentId: string): Promise<PickupResult> {
  const res = await withShiprocketAuth((token) =>
    shiprocketFetch<GeneratePickupResponse>("/courier/generate/pickup", {
      method: "POST",
      token,
      body: JSON.stringify({ shipment_id: [Number(shipmentId) || shipmentId] }),
    }),
  );
  if (res.pickup_status !== undefined && res.pickup_status !== 1) {
    throw new Error(
      res.response?.data || res.message || "Shiprocket did not schedule the pickup.",
    );
  }
  return {
    scheduledAt: res.response?.pickup_scheduled_date ?? null,
    token: res.response?.pickup_token_number ?? null,
  };
}

/** Shipping label PDF url for a shipment (null when Shiprocket can't produce one yet). */
export async function generateLabel(shipmentId: string): Promise<string | null> {
  const res = await withShiprocketAuth((token) =>
    shiprocketFetch<{ label_created?: number; label_url?: string }>(
      "/courier/generate/label",
      {
        method: "POST",
        token,
        body: JSON.stringify({ shipment_id: [Number(shipmentId) || shipmentId] }),
      },
    ),
  );
  return res.label_url || null;
}

/** Pickup manifest PDF url for a shipment (null when unavailable). */
export async function generateManifest(
  shipmentId: string,
): Promise<string | null> {
  const res = await withShiprocketAuth((token) =>
    shiprocketFetch<{ status?: number; manifest_url?: string }>(
      "/manifests/generate",
      {
        method: "POST",
        token,
        body: JSON.stringify({ shipment_id: [Number(shipmentId) || shipmentId] }),
      },
    ),
  );
  return res.manifest_url || null;
}
