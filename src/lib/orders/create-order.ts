import { createAdminClient } from "@/lib/supabase/admin";
import { getCartSummary, clearCartForUser } from "@/lib/cart/cart-service";
import { calculateOrderTotals, codFeePaiseOf } from "@/lib/shipping";
import { getShippingRule } from "@/lib/shipping-rule.server";
import { getPrepaidDiscountRule } from "@/lib/prepaid-discount.server";
import {
  redeemCouponForOrder,
  validateCouponCode,
} from "@/lib/coupons";
import {
  createRazorpayOrder,
  MIN_AMOUNT_PAISE as MIN_ONLINE_PAYMENT_PAISE,
  RAZORPAY_UNAVAILABLE_MESSAGE,
} from "@/lib/payments/razorpay";
import {
  sendNewOrderAlertEmail,
  sendOrderConfirmationEmail,
} from "@/lib/email/resend";
import {
  createShipmentAndRecord,
  logShipmentEvent,
  needsAutoShipment,
  type ShipmentTrigger,
} from "@/lib/orders/shipment-queue";
import { queueMetaPurchase, type MetaBrowserContext } from "@/lib/meta/capi";
import type { OrderEmailAddress } from "@/lib/email/order-confirmation";
import { after } from "next/server";
import { revalidateTag } from "next/cache";
import type { Database, Json } from "@/types/database";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"] & {
  order_items?: Database["public"]["Tables"]["order_items"]["Row"][];
};

export type AddressInput = {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  email: string;
};

/**
 * Create the Shiprocket shipment after the response is sent. Never blocks or
 * fails the order: every outcome is logged and failures are stored on the
 * order (`shipping_error`) for the admin to retry from the order page.
 */
function queueShipment(orderId: string, trigger: ShipmentTrigger) {
  logShipmentEvent("info", {
    order_id: orderId,
    trigger,
    outcome: "queued",
  });
  after(async () => {
    try {
      await createShipmentAndRecord(orderId, trigger);
    } catch (err) {
      // createShipmentAndRecord does not throw; this only guards the callback.
      logShipmentEvent("error", {
        order_id: orderId,
        trigger,
        outcome: "failed",
        reason: err instanceof Error ? err.message : "after() callback failed",
      });
    }
  });
}

/** JJ- + base36 timestamp + random; retry on unique violation. */
function generateOrderNumber() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `JJ-${ts}-${rand}`;
}

const UNIQUE_VIOLATION = "23505";

export async function validateCheckout(userId: string, address: AddressInput) {
  const cart = await getCartSummary();

  if (cart.items.length === 0) {
    throw new Error("Cart is empty");
  }

  if (cart.warnings.length > 0) {
    throw new Error(cart.warnings.join("; "));
  }

  for (const item of cart.items) {
    if (item.qty > item.stockQty) {
      throw new Error(`${item.productName}: insufficient stock`);
    }
  }

  return { cart, userId, address };
}

export async function createOrder(params: {
  userId: string;
  address: AddressInput;
  paymentMethod: "razorpay" | "cod";
  notes?: string;
  couponCode?: string;
  /** Shopper's browser identifiers for the Meta Conversions API Purchase. */
  meta?: MetaBrowserContext;
}) {
  const { cart } = await validateCheckout(params.userId, params.address);
  const admin = createAdminClient();

  // Nothing is written (no order row, no coupon redemption, no stock change)
  // until every step that can fail for config/payment reasons has succeeded.
  let couponId: string | null = null;
  let couponCode: string | null = null;
  let discountPaise = 0;

  if (params.couponCode?.trim()) {
    const preview = await validateCouponCode(
      params.couponCode,
      cart.subtotalPaise,
    );
    if (!preview.ok) {
      throw new Error(preview.error);
    }
    discountPaise = preview.discountPaise;
    couponId = preview.coupon.id;
    couponCode = preview.coupon.code;
  }

  const isCod = params.paymentMethod === "cod";
  const [shippingRule, prepaidRule] = await Promise.all([
    getShippingRule(),
    isCod ? Promise.resolve(null) : getPrepaidDiscountRule(),
  ]);
  const totals = calculateOrderTotals(cart.subtotalPaise, discountPaise, {
    shippingRule,
    prepaidRule,
    paymentMethod: params.paymentMethod,
  });

  // Razorpay cannot charge below its minimum (e.g. a 100% coupon on an order
  // with free shipping). Say so plainly instead of blaming the gateway.
  if (!isCod && totals.totalPaise < MIN_ONLINE_PAYMENT_PAISE) {
    throw new Error(
      "This order total is too low to pay online. Please remove the coupon or add more items.",
    );
  }

  // 1. Online: get the gateway order first. If keys are missing or rejected
  //    this throws here, before anything is stored. COD has no gateway step.
  let rzOrder: Awaited<ReturnType<typeof createRazorpayOrder>> | null = null;
  if (!isCod) {
    try {
      rzOrder = await createRazorpayOrder({
        amountPaise: totals.totalPaise,
        receipt: generateOrderNumber(),
        notes: { user_id: params.userId },
      });
    } catch (err) {
      // Missing/invalid keys or gateway errors are not the customer's to fix.
      console.error("[orders/create] Razorpay order failed", err);
      throw new Error(RAZORPAY_UNAVAILABLE_MESSAGE);
    }
  }

  // 2. Redeem the coupon (atomic usage check) only once payment can proceed.
  if (couponId) {
    const redeemed = await redeemCouponForOrder(couponId, cart.subtotalPaise);
    if (redeemed !== discountPaise) {
      throw new Error("Coupon changed while placing the order. Please retry.");
    }
  }

  const addressSnapshot: Json = {
    ...params.address,
  };

  // COD is confirmed at once (payment is collected on delivery, so it stays
  // "pending"); online orders wait for the Razorpay payment.
  const initialStatus = isCod ? ("cod_confirmed" as const) : ("pending_payment" as const);
  const paymentStatus = "pending" as const;

  let order: Database["public"]["Tables"]["orders"]["Row"] | null = null;
  let lastError: { code?: string; message: string } | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNumber = generateOrderNumber();
    const { data, error } = await admin
      .from("orders")
      .insert({
        order_number: orderNumber,
        user_id: params.userId,
        status: initialStatus,
        payment_method: params.paymentMethod,
        payment_status: paymentStatus,
        subtotal_paise: totals.subtotalPaise,
        discount_paise: totals.discountPaise,
        prepaid_discount_paise: totals.prepaidDiscountPaise,
        shipping_paise: totals.shippingPaise,
        // Only COD carries a fee; leaving it out for online orders keeps their
        // insert identical to before (and working before migration 023 is applied).
        ...(totals.codFeePaise > 0 ? { cod_fee_paise: totals.codFeePaise } : {}),
        total_paise: totals.totalPaise,
        coupon_id: couponId,
        coupon_code: couponCode,
        address_snapshot: addressSnapshot,
        customer_email: params.address.email,
        customer_phone: params.address.phone,
        notes: params.notes ?? null,
        razorpay_order_id: rzOrder?.id ?? null,
      })
      .select("*")
      .single();

    if (!error && data) {
      order = data;
      break;
    }

    lastError = error;
    if (error?.code !== UNIQUE_VIOLATION) {
      throw error;
    }
  }

  if (!order) {
    throw lastError ?? new Error("Failed to allocate order number");
  }

  const orderItems = cart.items.map((item) => ({
    order_id: order!.id,
    variant_id: item.variantId,
    qty: item.qty,
    unit_price_paise: item.unitPricePaise,
    name_snapshot: `${item.productName} · ${item.label}`,
    sku_snapshot: item.sku,
  }));

  const { error: itemsError } = await admin
    .from("order_items")
    .insert(orderItems);
  if (itemsError) {
    // Never leave a half-written order behind.
    await admin.from("orders").delete().eq("id", order.id);
    throw itemsError;
  }

  if (isCod) {
    return {
      order: await confirmCodOrder(order, params.userId, params.meta),
      razorpay: null,
    };
  }

  return { order, razorpay: rzOrder };
}

/**
 * Finish a cash-on-delivery order: reserve stock (all-or-nothing, payment stays
 * pending), then the same follow-ups as a paid online order: Shiprocket
 * shipment (COD amount), cart cleared, Meta Purchase, emails.
 */
async function confirmCodOrder(
  order: Database["public"]["Tables"]["orders"]["Row"],
  userId: string,
  meta?: MetaBrowserContext,
) {
  const admin = createAdminClient();
  const { error } = await admin.rpc("reserve_cod_order_stock", {
    p_order_id: order.id,
  });
  if (error) {
    // Someone bought the last units meanwhile: drop the order, nothing shipped.
    await admin.from("orders").delete().eq("id", order.id);
    console.error("[orders/create] COD stock reservation failed", error.message);
    throw new Error(
      /insufficient stock/i.test(error.message)
        ? "Some items just went out of stock. Please review your cart."
        : "Could not place the order. Please try again.",
    );
  }
  await refreshCatalogIfSoldOut(order.id);

  // Re-read so the invoice number assigned by the database is included.
  const { data: fresh } = await admin
    .from("orders")
    .select("*")
    .eq("id", order.id)
    .maybeSingle();
  const placed = fresh ?? order;

  queueShipment(placed.id, "cod_order");
  queueMetaPurchase(placed.id, meta);
  await clearCartForUser(userId);
  await sendOrderPlacedEmails(placed, "cod");
  return placed;
}

/**
 * Discard an online order the customer never paid for (closed the payment
 * window). Only unpaid, customer-owned orders are removed; the coupon use is
 * released so it can be redeemed again.
 */
export async function abandonUnpaidOrder(orderId: string, userId: string) {
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, coupon_id")
    .eq("id", orderId)
    .eq("user_id", userId)
    .eq("status", "pending_payment")
    .eq("payment_status", "pending")
    .maybeSingle();
  if (!order) return false;

  const { data: deleted } = await admin
    .from("orders")
    .delete()
    .eq("id", order.id)
    .eq("status", "pending_payment")
    .eq("payment_status", "pending")
    .select("id");
  if (!deleted?.length) return false;

  if (order.coupon_id) {
    const { data: coupon } = await admin
      .from("coupons")
      .select("used_count")
      .eq("id", order.coupon_id)
      .maybeSingle();
    if (coupon && coupon.used_count > 0) {
      await admin
        .from("coupons")
        .update({ used_count: coupon.used_count - 1 })
        .eq("id", order.coupon_id);
    }
  }
  return true;
}

/**
 * Atomically claim pending payment + decrement stock via Postgres RPC.
 * Safe under concurrent webhook + verify-payment.
 */
export async function confirmOrderInventory(
  orderId: string,
  razorpayPaymentId?: string | null,
) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("confirm_order_payment", {
    p_order_id: orderId,
    p_razorpay_payment_id: razorpayPaymentId ?? null,
  });

  if (error) throw error;
  await refreshCatalogIfSoldOut(orderId);
  return data as Database["public"]["Tables"]["orders"]["Row"] | null;
}

/**
 * Storefront pages cache stock for up to an hour (lib/catalog/queries.ts).
 * When a purchase sells a variant out, mark the catalog stale so "In stock"
 * badges flip on the next visit instead of waiting out the window. Checkout
 * already blocks out-of-stock lines; this only keeps the display honest.
 */
async function refreshCatalogIfSoldOut(orderId: string) {
  try {
    const admin = createAdminClient();
    const { data: items } = await admin
      .from("order_items")
      .select("product_variants ( stock_qty )")
      .eq("order_id", orderId)
      .returns<{ product_variants: { stock_qty: number } | null }[]>();
    const soldOut = (items ?? []).some(
      (item) => (item.product_variants?.stock_qty ?? 1) <= 0,
    );
    if (soldOut) revalidateTag("products", "max");
  } catch {
    // Display freshness only; never fail a paid order over it.
  }
}

export async function handleRazorpayPaymentSuccess(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  /** Only from the shopper's own request (verify-payment), never the webhook. */
  meta?: MetaBrowserContext;
  /** Which path confirmed the payment; used in shipment logs. */
  source?: "verify_payment" | "webhook";
}) {
  const admin = createAdminClient();
  const trigger: ShipmentTrigger = params.source ?? "payment";

  const { data: order } = await admin
    .from("orders")
    .select("*")
    .eq("razorpay_order_id", params.razorpayOrderId)
    .maybeSingle();

  if (!order) return null;
  if (order.payment_status === "paid" || order.status === "confirmed") {
    // Already confirmed by the other path (verify-payment vs webhook, or a
    // webhook replay). If that confirmation never produced a shipment and no
    // failure was recorded, try again: shipment creation is idempotent.
    if (needsAutoShipment(order)) queueShipment(order.id, trigger);
    return order;
  }

  const confirmed = await confirmOrderInventory(
    order.id,
    params.razorpayPaymentId,
  );

  // The RPC only flips orders whose payment is still pending; anything else
  // (e.g. marked failed by an admin meanwhile) comes back unchanged and must
  // not be shipped automatically.
  if ((confirmed?.payment_status ?? "paid") === "paid") {
    queueShipment(order.id, trigger);
  } else {
    logShipmentEvent("warn", {
      order_id: order.id,
      trigger,
      outcome: "skipped",
      reason: `payment_status_${confirmed?.payment_status}`,
    });
  }
  const paid = (confirmed?.payment_status ?? "paid") === "paid";
  if (paid) queueMetaPurchase(order.id, params.meta);

  if (order.user_id) {
    await clearCartForUser(order.user_id);
  }

  if (paid) await sendOrderPlacedEmails(order, "razorpay");

  return confirmed ?? order;
}

/**
 * Shop alert + customer confirmation for a placed order (paid online, or COD).
 * Never throws: failures are logged inside sendEmail and must not fail an order.
 */
async function sendOrderPlacedEmails(
  order: Database["public"]["Tables"]["orders"]["Row"],
  paymentMethod: "razorpay" | "cod",
) {
  const admin = createAdminClient();
  const address = (order.address_snapshot ?? null) as OrderEmailAddress | null;

  await sendNewOrderAlertEmail({
    orderNumber: order.order_number,
    totalPaise: order.total_paise,
    paymentMethod,
    customerName: address?.name,
    customerPhone: order.customer_phone,
    customerEmail: order.customer_email,
  }).catch(() => undefined);

  if (!order.customer_email) return;

  const { data: items } = await admin
    .from("order_items")
    .select("name_snapshot, qty, unit_price_paise")
    .eq("order_id", order.id);

  await sendOrderConfirmationEmail({
    to: order.customer_email,
    orderNumber: order.order_number,
    customerName: address?.name,
    items: (items ?? []).map((i) => ({
      name: i.name_snapshot ?? "Item",
      qty: i.qty,
      unitPricePaise: i.unit_price_paise,
    })),
    subtotalPaise: order.subtotal_paise,
    shippingPaise: order.shipping_paise,
    codFeePaise: codFeePaiseOf(order),
    discountPaise: order.discount_paise,
    // Admin-set prepaid (pay online) discount, 0 for COD.
    prepaidDiscountPaise: order.prepaid_discount_paise,
    totalPaise: order.total_paise,
    paymentMethod,
    address,
  }).catch(() => undefined);
}

export async function trackOrder(orderNumber: string, phone: string) {
  const admin = createAdminClient();
  const normalizedPhone = phone.replace(/\D/g, "").slice(-10);

  const { data } = await admin
    .from("orders")
    .select("*, order_items(*)")
    .eq("order_number", orderNumber)
    .maybeSingle();

  const order = data as OrderRow | null;
  if (!order) return null;

  const orderPhone = String(order.customer_phone ?? "")
    .replace(/\D/g, "")
    .slice(-10);
  const snapshotPhone = String(
    (order.address_snapshot as { phone?: string })?.phone ?? "",
  )
    .replace(/\D/g, "")
    .slice(-10);

  if (
    orderPhone !== normalizedPhone &&
    snapshotPhone !== normalizedPhone
  ) {
    return null;
  }

  return order;
}
