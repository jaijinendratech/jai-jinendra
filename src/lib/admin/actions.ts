"use server";

import { FESTIVE_SPECIAL_MAX_PRODUCTS } from "@/lib/catalog/festive";
import { MAX_SHIPPING_TIERS, SHIPPING_MAX_PAISE } from "@/lib/shipping-rule";
import {
  parsePrepaidDiscountRule,
  PREPAID_MAX_PAISE,
  PREPAID_MAX_PERCENT,
} from "@/lib/prepaid-discount";
import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { refundRazorpayPayment } from "@/lib/payments/razorpay";
import { slugify } from "@/lib/admin/slug";
import { tagFlags } from "@/lib/catalog/tags";
import { productDetailSchemaReady } from "@/lib/db/product-detail-schema";
import {
  adminCategorySchema,
  adminCouponSchema,
  adminCustomerProfileSchema,
  adminEnquiryStatusSchema,
  adminOrderShippingSchema,
  adminBroadcastSchema,
  adminOrderStatusSchema,
  adminOutletSchema,
  adminPaymentStatusSchema,
  adminProductAttributeInputSchema,
  adminProductImagesSchema,
  adminProductSchema,
  adminSubcategorySchema,
  adminVariantSchema,
  achievementMediaSchema,
  achievementPageSchema,
  contentBlockSchema,
  heroSlideSchema,
  videoTestimonialSchema,
  zodErrorMessage,
} from "@/lib/validation/schemas";
import { isNextRedirectError } from "@/lib/admin/is-redirect-error";
import {
  actionFail,
  actionOk,
  friendlyDbError,
  type AdminActionResult,
} from "@/lib/admin/action-result";
import {
  cancelRefundPlan,
  orderStatusChangeError,
  paymentStatusChangeError,
  type AdminOrderSnapshot,
} from "@/lib/admin/order-rules";
import { sanitizeAdminHtml } from "@/lib/sanitize-html";
import { isSyntheticPhoneEmail } from "@/lib/customers";
import { normalizeCouponCode } from "@/lib/coupons";
import type { CouponType, Database } from "@/types/database";

/**
 * Refresh admin screens. They render dynamically, so this costs no ISR writes.
 * Storefront data is invalidated separately (revalidateStorefront) and only
 * by actions that change it.
 */
function revalidateAdmin(...paths: string[]) {
  for (const p of paths) revalidatePath(p);
}

type StorefrontCacheTag = "products" | "categories" | "content";

/**
 * Mark storefront cache entries stale. Every tagged page (each product page,
 * every listing, home) regenerates on its next visit, a billed ISR write per
 * page, so pass only the tags whose data this action actually changed.
 * "max": visitors get the stale copy while one regeneration runs.
 */
function revalidateStorefront(...tags: StorefrontCacheTag[]) {
  for (const tag of tags) revalidateTag(tag, "max");
}

/**
 * Like revalidateStorefront, but the next visit renders fresh instead of
 * getting one stale copy. Same single regeneration per page, so no extra ISR
 * cost; use it for site-wide copy (announcement bar) admins check right away.
 */
function expireStorefront(...tags: StorefrontCacheTag[]) {
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
}

function revalidateCatalog() {
  revalidateAdmin("/admin/products");
  revalidateStorefront("products");
}

async function nextProductSortOrder(
  admin: ReturnType<typeof createAdminClient>,
) {
  const { data } = await admin
    .from("products")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.sort_order ?? 0) + 1;
}

function parseList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function syncProductAttributes(
  admin: ReturnType<typeof createAdminClient>,
  productId: string,
  raw: FormDataEntryValue | null,
) {
  if (raw == null || String(raw).trim() === "") return;

  let json: unknown;
  try {
    json = JSON.parse(String(raw));
  } catch {
    throw new Error("Attributes could not be read. Try again.");
  }

  const parsed = z.array(adminProductAttributeInputSchema).safeParse(json);
  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const kept = new Set<string>();
  // Keyed by attribute so a repeated label cannot put the same conflict key
  // twice in one upsert (Postgres rejects that).
  const valueRows = new Map<
    string,
    Database["public"]["Tables"]["product_attribute_values"]["Insert"]
  >();
  const detailSchema = await productDetailSchemaReady(admin);

  for (const item of parsed.data) {
    const dataType = item.dataType;
    if (dataType === "select" && !item.valueText) {
      throw new Error(`Choose a value for ${item.label}.`);
    }
    if (dataType === "select" && !item.attributeId && !item.options?.length) {
      throw new Error(`Add at least one choice for ${item.label}.`);
    }

    let attributeId = item.attributeId ?? "";
    if (!attributeId) {
      const key = slugify(item.label) || "attribute";
      const { data: existing } = await admin
        .from("attribute_definitions")
        .select("id, data_type")
        .eq("key", key)
        .maybeSingle();
      if (existing) {
        if (existing.data_type !== dataType) {
          throw new Error(
            `“${item.label}” already exists as a different kind of attribute.`,
          );
        }
        attributeId = existing.id;
      } else {
        const { data: created, error } = await admin
          .from("attribute_definitions")
          .insert({
            key,
            label: item.label,
            data_type: dataType,
            options: dataType === "select" ? (item.options ?? []) : null,
            ...(detailSchema
              ? {
                  filterable: Boolean(item.filterable),
                  filter_group: item.filterGroup?.trim() || null,
                }
              : {}),
            active: true,
          })
          .select("id")
          .single();
        if (error || !created) {
          throw new Error(error?.message || "Could not create attribute.");
        }
        attributeId = created.id;
      }
    }

    if (detailSchema) {
      const { error: flagError } = await admin
        .from("attribute_definitions")
        .update({
          filterable: Boolean(item.filterable),
          filter_group: item.filterGroup?.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", attributeId);
      if (flagError) throw new Error(flagError.message);
    }

    valueRows.set(attributeId, {
      product_id: productId,
      attribute_id: attributeId,
      value_boolean: dataType === "boolean" ? Boolean(item.valueBoolean) : null,
      value_text: dataType === "select" ? item.valueText ?? null : null,
      value_number: null,
      value_json: null,
    });
    kept.add(attributeId);
  }

  if (valueRows.size) {
    const { error: valueError } = await admin
      .from("product_attribute_values")
      .upsert([...valueRows.values()], { onConflict: "product_id,attribute_id" });
    if (valueError) throw new Error(valueError.message);
  }

  const { data: existingValues } = await admin
    .from("product_attribute_values")
    .select("id, attribute_id")
    .eq("product_id", productId);

  const existingIds = [
    ...new Set((existingValues ?? []).map((row) => row.attribute_id)),
  ];
  const { data: definitions } = existingIds.length
    ? await admin
        .from("attribute_definitions")
        .select("id, data_type")
        .in("id", existingIds)
    : { data: [] };
  const editable = new Set(
    (definitions ?? [])
      .filter(
        (definition) =>
          definition.data_type === "boolean" || definition.data_type === "select",
      )
      .map((definition) => definition.id),
  );

  const removeIds = (existingValues ?? [])
    .filter(
      (row) => editable.has(row.attribute_id) && !kept.has(row.attribute_id),
    )
    .map((row) => row.id);
  if (removeIds.length) {
    const { error } = await admin
      .from("product_attribute_values")
      .delete()
      .in("id", removeIds);
    if (error) throw new Error(error.message);
  }
}

function moneyToPaise(raw: FormDataEntryValue | null): number {
  return Math.round(Number(raw ?? 0) * 100);
}

async function uniqueCategorySlug(
  title: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const base = slugify(title) || "category";
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin.from("categories").select("id").eq("slug", candidate).limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

async function uniqueProductSlug(
  name: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const base = slugify(name) || "product";
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin.from("products").select("id").eq("slug", candidate).limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

async function uniqueComboSlug(
  name: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const base = slugify(name) || "combo";
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin.from("combos").select("id").eq("slug", candidate).limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

async function uniqueSubcategorySlug(
  categoryId: string,
  title: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const base = slugify(title) || "subcategory";
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin
      .from("subcategories")
      .select("id")
      .eq("category_id", categoryId)
      .eq("slug", candidate)
      .limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

async function variantHasOrderReferences(variantId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { count } = await admin
    .from("order_items")
    .select("*", { count: "exact", head: true })
    .eq("variant_id", variantId);
  return (count ?? 0) > 0;
}

async function uniqueVariantSku(
  productSlug: string,
  label: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const labelSlug = slugify(label) || "var";
  const base = `JJ-${slugify(productSlug) || "product"}-${labelSlug}`.toUpperCase();
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin
      .from("product_variants")
      .select("id")
      .eq("sku", candidate)
      .limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

async function uniqueComboSku(
  name: string,
  excludeId?: string,
): Promise<string> {
  const admin = createAdminClient();
  const base = `JJ-COMBO-${slugify(name) || "pack"}`.toUpperCase();
  let candidate = base;
  let n = 2;

  for (;;) {
    let query = admin.from("combos").select("id").eq("sku", candidate).limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

type AdminClient = ReturnType<typeof createAdminClient>;

const ADMIN_ORDER_SNAPSHOT_COLUMNS =
  "order_number, status, payment_method, payment_status, razorpay_payment_id";

async function loadAdminOrderSnapshot(admin: AdminClient, orderId: string) {
  const { data, error } = await admin
    .from("orders")
    .select(ADMIN_ORDER_SNAPSHOT_COLUMNS)
    .eq("id", orderId)
    .maybeSingle();
  if (error) return { order: null, error: friendlyDbError(error.message) };
  if (!data) {
    return {
      order: null,
      error: "This order no longer exists. Refresh the page.",
    };
  }
  return { order: data, error: null };
}

/** Last-resort message for unexpected throws; redirects must still propagate. */
function unexpectedActionError(err: unknown, what: string): AdminActionResult {
  if (isNextRedirectError(err)) throw err;
  console.error(`[admin] ${what} failed`, err);
  const detail = err instanceof Error && err.message ? `: ${err.message}` : "";
  return actionFail(`Could not ${what}${detail}`);
}

/**
 * Returns `{ ok, error }` instead of throwing: production hides thrown
 * messages, and the status dropdown shows `error` to the admin as written.
 */
export async function updateOrderStatusAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to update order status.");
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return actionFail("Missing order id. Refresh the page.");
  const statusParsed = adminOrderStatusSchema.safeParse(
    String(formData.get("status") ?? ""),
  );
  if (!statusParsed.success) {
    return actionFail(
      zodErrorMessage(statusParsed.error) || "Invalid order status.",
    );
  }
  const next = statusParsed.data;

  try {
    const admin = createAdminClient();
    const { order, error: loadError } = await loadAdminOrderSnapshot(
      admin,
      orderId,
    );
    if (!order) return actionFail(loadError);

    const ruleError = orderStatusChangeError(order, next);
    if (ruleError) return actionFail(ruleError);
    if (order.status === next) return actionOk();

    if (next === "cancelled") {
      const cancelled = await cancelOrderWithRefund(admin, orderId, order);
      // A refund may have been recorded even when the cancel itself failed.
      revalidateOrderViews(orderId, cancelled.ok);
      return cancelled;
    }

    if (next === "ready_to_ship") {
      // Same path as the "Ready to ship" button: create the Shiprocket order
      // if missing, assign the AWB and book the courier pickup. The status
      // only changes once Shiprocket accepts the pickup.
      const { markReadyToShip } = await import("@/lib/orders/shipping");
      const result = await markReadyToShip(orderId);
      revalidateOrderViews(orderId, false);
      return result.ok
        ? actionOk(
            result.alreadyScheduled
              ? "Courier pickup was already booked in Shiprocket."
              : "Sent to Shiprocket: AWB assigned and courier pickup booked.",
          )
        : actionFail(`Shiprocket: ${result.error}`);
    }

    const { data, error } = await admin
      .from("orders")
      .update({ status: next, updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .select("id");
    if (error) {
      return actionFail(
        `Could not update the status. ${friendlyDbError(error.message)}`,
      );
    }
    if (!data?.length) {
      return actionFail("This order no longer exists. Refresh the page.");
    }
    revalidateOrderViews(orderId, false);
    return actionOk();
  } catch (err) {
    return unexpectedActionError(err, "update the order status");
  }
}

/**
 * Cancels an order: refunds a paid Razorpay payment first, then cancels and
 * returns reserved stock (admin_cancel_order). The refund is recorded before
 * the cancel, and refundRazorpayPayment is a no-op for an already refunded
 * payment, so retrying after any failure never refunds twice. An order whose
 * payment is already refunded is simply cancelled.
 */
async function cancelOrderWithRefund(
  admin: AdminClient,
  orderId: string,
  order: AdminOrderSnapshot & { order_number: string },
): Promise<AdminActionResult> {
  const plan = cancelRefundPlan(order);
  if (plan.kind === "blocked") return actionFail(plan.error);

  if (plan.kind === "refund") {
    try {
      await refundRazorpayPayment({
        paymentId: plan.paymentId,
        orderNumber: order.order_number,
      });
    } catch (err) {
      const reason =
        err instanceof Error && err.message
          ? err.message
          : "Razorpay refund failed.";
      return actionFail(`${reason} The order was not cancelled.`);
    }
    const { error } = await admin
      .from("orders")
      .update({ payment_status: "refunded" })
      .eq("id", orderId);
    if (error) {
      return actionFail(
        `The Razorpay refund was issued, but the order could not be updated (${friendlyDbError(error.message)}). Set the status to Cancelled again; it will not refund twice.`,
      );
    }
  }

  const { error } = await admin.rpc("admin_cancel_order", {
    p_order_id: orderId,
  });
  if (error) {
    return actionFail(
      plan.kind === "refund"
        ? `The payment was refunded, but the order could not be cancelled (${friendlyDbError(error.message)}). Set the status to Cancelled again; it will not refund twice.`
        : `Could not cancel the order. ${friendlyDbError(error.message)}`,
    );
  }
  return actionOk(
    plan.kind === "refund"
      ? "Order cancelled and payment refunded through Razorpay"
      : undefined,
  );
}

/**
 * Order changes never touch catalog/content data, except returning stock on
 * cancel/delete. Status, payment and shipping edits must not wipe the
 * storefront cache. Detail pages are addressed by order number, so the whole
 * detail route is refreshed rather than a uuid path that never matches. A route
 * pattern must include its route group, per the revalidatePath docs.
 */
function revalidateOrderViews(orderId: string, stockChanged: boolean) {
  revalidateAdmin(
    "/admin/orders",
    `/admin/orders/${orderId}`,
    "/admin",
    "/admin/customers",
    "/admin/products",
  );
  revalidatePath("/admin/(dashboard)/orders/[id]", "page");
  if (stockChanged) revalidateStorefront("products");
}

/**
 * Deletes an order in any state (items cascade, reserved stock is returned).
 * Deleting never refunds; cancel the order first (status) if it needs a refund.
 */
export async function deleteOrderAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete orders.");
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return actionFail("Missing order id. Refresh the page.");

  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("admin_delete_order", {
      p_order_id: orderId,
    });
    if (error) {
      return actionFail(
        `Could not delete the order. ${friendlyDbError(error.message)}`,
      );
    }
    // Deleting returns reserved stock.
    revalidateOrderViews(orderId, true);
    return actionOk("Order deleted");
  } catch (err) {
    return unexpectedActionError(err, "delete the order");
  }
}

export async function updateOrderPaymentStatusAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to update payment status.");
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return actionFail("Missing order id. Refresh the page.");
  const statusParsed = adminPaymentStatusSchema.safeParse(
    String(formData.get("status") ?? ""),
  );
  if (!statusParsed.success) {
    return actionFail(
      zodErrorMessage(statusParsed.error) || "Invalid payment status.",
    );
  }
  const next = statusParsed.data;

  try {
    const admin = createAdminClient();
    const { order, error: loadError } = await loadAdminOrderSnapshot(
      admin,
      orderId,
    );
    if (!order) return actionFail(loadError);

    const ruleError = paymentStatusChangeError(order, next);
    if (ruleError) return actionFail(ruleError);
    if (order.payment_status === next) return actionOk();

    const { data, error } = await admin
      .from("orders")
      .update({ payment_status: next, updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .select("id");
    if (error) {
      return actionFail(
        `Could not update the payment status. ${friendlyDbError(error.message)}`,
      );
    }
    if (!data?.length) {
      return actionFail("This order no longer exists. Refresh the page.");
    }
    revalidateOrderViews(orderId, false);
    return actionOk();
  } catch (err) {
    return unexpectedActionError(err, "update the payment status");
  }
}

export async function updateOrderShippingAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is required to update shipping.");
  }

  const parsed = adminOrderShippingSchema.safeParse({
    orderId: String(formData.get("orderId") ?? ""),
    courierName: String(formData.get("courierName") ?? ""),
    awbCode: String(formData.get("awbCode") ?? ""),
    shipmentId: String(formData.get("shipmentId") ?? ""),
    shippingStatus: String(formData.get("shippingStatus") ?? ""),
    trackingUrl: String(formData.get("trackingUrl") ?? ""),
  });
  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("orders")
    .update({
      courier_name: parsed.data.courierName || null,
      awb_code: parsed.data.awbCode || null,
      shipment_id: parsed.data.shipmentId || null,
      tracking_url: parsed.data.trackingUrl || null,
      shipping_status: parsed.data.shippingStatus || null,
    })
    .eq("id", parsed.data.orderId);
  if (error) throw new Error(friendlyDbError(error.message));

  revalidateAdmin("/admin/orders", `/admin/orders/${parsed.data.orderId}`);
  revalidatePath("/admin/(dashboard)/orders/[id]", "page");
}

/** Create (or retry) the Shiprocket shipment for an order. Returns the error instead of throwing. */
export async function createShiprocketShipmentAction(
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return { ok: false, error: "Missing order id." };

  const { ensureShiprocketShipment } = await import("@/lib/orders/shipping");
  const result = await ensureShiprocketShipment(orderId);

  revalidateAdmin("/admin/orders", `/admin/orders/${orderId}`);
  if (!result.ok) return { ok: false, error: result.error };
  if (!result.created) {
    return {
      ok: false,
      error: "This order already has a shipment (or one is being created).",
    };
  }
  return { ok: true };
}

/** Admin marks the parcel packed: ensure AWB, then ask Shiprocket to schedule the courier pickup. */
export async function markReadyToShipAction(
  formData: FormData,
): Promise<{ ok: boolean; error?: string; alreadyScheduled?: boolean }> {
  await requireAdmin();
  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return { ok: false, error: "Missing order id." };

  const { markReadyToShip } = await import("@/lib/orders/shipping");
  const result = await markReadyToShip(orderId);

  revalidateAdmin("/admin/orders", `/admin/orders/${orderId}`);
  return result.ok
    ? { ok: true, alreadyScheduled: result.alreadyScheduled }
    : { ok: false, error: result.error };
}

function parseBroadcast(formData: FormData) {
  return adminBroadcastSchema.safeParse({
    subject: String(formData.get("subject") ?? ""),
    bodyHtml: String(formData.get("bodyHtml") ?? ""),
    ctaLabel: String(formData.get("ctaLabel") ?? ""),
    ctaUrl: String(formData.get("ctaUrl") ?? ""),
  });
}

/** Send the draft campaign to the signed-in admin only, so they can check it first. */
export async function sendBroadcastTestAction(
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdmin();
  const parsed = parseBroadcast(formData);
  if (!parsed.success) return { ok: false, error: zodErrorMessage(parsed.error) };
  const to = "email" in admin ? admin.email : null;
  if (!to) return { ok: false, error: "Your admin account has no email address." };

  try {
    const { sendBroadcast } = await import("@/lib/email/resend");
    const result = await sendBroadcast({
      subject: `[Test] ${parsed.data.subject}`,
      bodyHtml: parsed.data.bodyHtml,
      ctaLabel: parsed.data.ctaLabel,
      ctaUrl: parsed.data.ctaUrl,
      recipients: [{ email: to, unsubscribeToken: "00000000-0000-0000-0000-000000000000" }],
    });
    if (result.failed > 0) {
      return { ok: false, error: result.errors[0] ?? "Test email failed." };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: zodErrorMessage(err) };
  }
}

/** Send the campaign to every active (not unsubscribed) subscriber and log it. */
export async function sendBroadcastAction(formData: FormData): Promise<{
  ok: boolean;
  error?: string;
  sent?: number;
  failed?: number;
}> {
  const adminUser = await requireAdmin();
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Connect Supabase to send broadcasts." };
  }
  const parsed = parseBroadcast(formData);
  if (!parsed.success) return { ok: false, error: zodErrorMessage(parsed.error) };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("subscribers")
    .select("email, unsubscribe_token")
    .is("unsubscribed_at", null);
  if (error) {
    return {
      ok: false,
      error: "Subscriber list could not be loaded. Has migration 017 been applied?",
    };
  }
  const recipients = (data ?? []).map((row) => ({
    email: row.email,
    unsubscribeToken: row.unsubscribe_token,
  }));
  if (recipients.length === 0) {
    return { ok: false, error: "There are no active subscribers to email." };
  }
  const { BROADCAST_MAX_RECIPIENTS } = await import("@/lib/email/broadcast");
  if (recipients.length > BROADCAST_MAX_RECIPIENTS) {
    return {
      ok: false,
      error: `This send is limited to ${BROADCAST_MAX_RECIPIENTS} recipients at a time (you have ${recipients.length}).`,
    };
  }

  try {
    const { sendBroadcast } = await import("@/lib/email/resend");
    const result = await sendBroadcast({
      subject: parsed.data.subject,
      bodyHtml: parsed.data.bodyHtml,
      ctaLabel: parsed.data.ctaLabel,
      ctaUrl: parsed.data.ctaUrl,
      recipients,
    });

    await admin.from("email_broadcasts").insert({
      subject: parsed.data.subject,
      body_html: parsed.data.bodyHtml,
      recipient_count: recipients.length,
      sent_count: result.sent,
      failed_count: result.failed,
      created_by: adminUser.id === "dev-admin" ? null : adminUser.id,
    });

    revalidateAdmin("/admin/subscribers");
    if (result.sent === 0) {
      return { ok: false, error: result.errors[0] ?? "No emails were sent.", sent: 0, failed: result.failed };
    }
    return { ok: true, sent: result.sent, failed: result.failed };
  } catch (err) {
    return { ok: false, error: zodErrorMessage(err) };
  }
}

export async function saveProductAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/products?notice=supabase-required");
  }

  try {
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const slugInput = String(formData.get("slug") ?? "").trim();
  const categoryIdRaw = String(formData.get("categoryId") ?? "");
  const subcategoryIdRaw = String(formData.get("subcategoryId") ?? "");

  const parsed = adminProductSchema.safeParse({
    name,
    slug: slugInput || slugify(name) || "product",
    categoryId: categoryIdRaw || null,
    subcategoryId: subcategoryIdRaw || null,
    description: String(formData.get("description") ?? ""),
    longDescription:
      sanitizeAdminHtml(String(formData.get("longDescription") ?? "")) || null,
    spiceNote: String(formData.get("spiceNote") ?? "") || null,
    dietary: parseList(String(formData.get("dietary") ?? "")),
    tagline: String(formData.get("tagline") ?? "") || null,
    seoTitle: String(formData.get("seoTitle") ?? "") || null,
    seoDescription: String(formData.get("seoDescription") ?? "") || null,
    origin: String(formData.get("origin") ?? "") || null,
    shelfLife: String(formData.get("shelfLife") ?? "") || null,
    ingredients: parseList(String(formData.get("ingredients") ?? "")),
    shippingTitle: String(formData.get("shippingTitle") ?? "") || null,
    shippingNote: String(formData.get("shippingNote") ?? "") || null,
    highlights: parseList(String(formData.get("highlights") ?? "")),
    tags: parseList(String(formData.get("tags") ?? "")),
    published: formData.get("published") === "on",
  });

  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const admin = createAdminClient();
  let slug = parsed.data.slug;
  const { data: slugConflict } = await admin
    .from("products")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (slugConflict && slugConflict.id !== id) {
    slug = await uniqueProductSlug(name, id || undefined);
  }

  const description = sanitizeAdminHtml(parsed.data.description);
  const longDescription = parsed.data.longDescription
    ? sanitizeAdminHtml(parsed.data.longDescription)
    : null;

  const detailSchema = await productDetailSchemaReady(admin);
  const payload = {
    slug,
    name: parsed.data.name,
    description,
    long_description: longDescription,
    category_id: parsed.data.categoryId,
    subcategory_id: parsed.data.subcategoryId ?? null,
    spice_note: parsed.data.spiceNote,
    dietary: parsed.data.dietary,
    tagline: parsed.data.tagline,
    seo_title: parsed.data.seoTitle,
    seo_description: parsed.data.seoDescription,
    origin: parsed.data.origin,
    shelf_life: parsed.data.shelfLife,
    ingredients: parsed.data.ingredients,
    ...(detailSchema
      ? {
          shipping_title: parsed.data.shippingTitle ?? null,
          shipping_note: parsed.data.shippingNote ?? null,
          highlights: parsed.data.highlights.length
            ? parsed.data.highlights
            : null,
          tags: parsed.data.tags,
        }
      : {}),
    published: parsed.data.published,
    ...tagFlags(parsed.data.tags),
    thali_image_path:
      String(formData.get("thali_image") ?? "").trim() || null,
    updated_at: new Date().toISOString(),
  };

  let productId = id;

  if (id) {
    const { error } = await admin.from("products").update(payload).eq("id", id);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await admin
      .from("products")
      .insert({
        ...payload,
        sort_order: await nextProductSortOrder(admin),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    productId = data?.id ?? "";

    // Images picked on the Add Product form (upload order = gallery order).
    const images = parseProductImagesField(formData);
    if (productId && images.length) {
      await admin.from("product_images").insert(
        images.map((img, index) => ({
          product_id: productId,
          storage_path: img.path,
          alt: img.alt ?? null,
          sort_order: index,
        })),
      );
    }
  }

  if (productId) {
    await syncProductAttributes(admin, productId, formData.get("attributes"));
  }

  revalidateAdmin(
    "/admin/products",
    `/admin/products/${productId}`,
    "/admin",
    "/catalogue",
    `/products/${slug}`,
  );
  revalidateStorefront("products");

  const returnTo = String(formData.get("returnTo") ?? "");
  if (returnTo === "modal") {
    return { ok: true as const, productId, created: !id };
  }
  if (returnTo === "list") {
    redirect("/admin/products?notice=saved");
  }
  if (productId) redirect(`/admin/products/${productId}`);
  return { ok: true as const, productId, created: !id };
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    return {
      ok: false as const,
      error:
        error instanceof Error ? error.message : "Could not save product.",
    };
  }
}

/** Persist a full 1-based product order. Ids omitted keep their current position. */
export async function reorderProductsAction(orderedIds: string[]) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return { ok: false as const, error: "Supabase is required." };
  }

  const ids = orderedIds.map((id) => id.trim()).filter(Boolean);
  if (!ids.length) {
    return { ok: false as const, error: "No products to reorder." };
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("reorder_products", { ids });
  if (error) return { ok: false as const, error: error.message };

  revalidateCatalog();
  return { ok: true as const };
}

/**
 * Move one product to a 1-based position and shift the others.
 * Works from any admin page or filter because it reorders the full catalog.
 */
export async function setProductSortNumberAction(id: string, position: number) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return { ok: false as const, error: "Supabase is required." };
  }
  if (!id) return { ok: false as const, error: "Missing product." };
  if (!Number.isFinite(position)) {
    return { ok: false as const, error: "Enter a sort position." };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("products")
    .select("id")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .limit(10000);
  if (error) return { ok: false as const, error: error.message };

  const ids = (data ?? []).map((row) => row.id);
  if (!ids.includes(id)) {
    return { ok: false as const, error: "Product not found." };
  }

  const clamped = Math.min(Math.max(1, Math.round(position)), ids.length);
  const next = ids.filter((item) => item !== id);
  next.splice(clamped - 1, 0, id);

  const { error: rpcError } = await admin.rpc("reorder_products", { ids: next });
  if (rpcError) return { ok: false as const, error: rpcError.message };

  revalidateCatalog();
  return { ok: true as const };
}

/** Load a product for the admin edit modal (client-callable). */
export async function loadAdminProductAction(id: string) {
  await requireAdmin();
  const { getAdminProductById } = await import("@/lib/admin/queries");
  return getAdminProductById(id);
}

/** Load a customer + orders for the admin detail drawer (client-callable). */
export async function loadAdminCustomerAction(id: string) {
  await requireAdmin();
  const { getAdminCustomerById, getAdminCustomerOrders } = await import(
    "@/lib/admin/queries"
  );
  const customer = await getAdminCustomerById(id);
  if (!customer) return null;
  const orders = await getAdminCustomerOrders(customer.id, customer.email);
  return { customer, orders };
}

export async function deleteProductAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete products.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing product id. Refresh the page.");
  const admin = createAdminClient();
  // Past orders keep their line items (variant link set to null, name/price
  // snapshots kept), so a product with orders can still be deleted.
  const { error } = await admin.from("products").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the product. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/products", "/admin");
  revalidateStorefront("products");
  return actionOk("Product deleted");
}

export async function setProductPublishedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const published = formData.get("published") === "true";
  const admin = createAdminClient();
  await admin.from("products").update({ published }).eq("id", id);
  revalidateAdmin("/admin/products", `/admin/products/${id}`);
  revalidateStorefront("products");
}

export async function duplicateProductAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const admin = createAdminClient();
  const { data: raw } = await admin
    .from("products")
    .select(
      "*, product_variants(*), product_images(*), product_attribute_values(attribute_id, value_text, value_number, value_boolean, value_json)",
    )
    .eq("id", id)
    .maybeSingle();

  type DupProduct = {
    slug: string;
    name: string;
    description: string;
    long_description: string | null;
    category_id: string | null;
    spice_note: string | null;
    dietary: string[] | null;
    badge: string | null;
    tagline: string | null;
    seo_title: string | null;
    seo_description: string | null;
    bestseller: boolean;
    new_arrival: boolean;
    origin: string | null;
    shelf_life: string | null;
    ingredients: string[] | null;
    shipping_title: string | null;
    shipping_note: string | null;
    highlights: string[] | null;
    tags: string[] | null;
    seasonal: boolean;
    featured: boolean;
    sort_order: number;
    thali_image_path: string | null;
    product_variants: {
      label: string;
      sku: string;
      price_paise: number;
      mrp_paise: number | null;
      weight_g: number | null;
      stock_qty: number;
      low_stock_threshold: number;
      available: boolean;
      sort_order: number;
    }[] | null;
    product_images: {
      storage_path: string;
      alt: string | null;
      sort_order: number;
    }[] | null;
    product_attribute_values: {
      attribute_id: string;
      value_text: string | null;
      value_number: number | null;
      value_boolean: boolean | null;
      value_json: unknown;
    }[] | null;
  };

  const product = raw as DupProduct | null;
  if (!product) return;

  const slug = `${product.slug}-copy-${Date.now().toString(36)}`;
  const { data: created } = await admin
    .from("products")
    .insert({
      slug,
      name: `${product.name} (Copy)`,
      description: product.description,
      long_description: product.long_description,
      category_id: product.category_id,
      spice_note: product.spice_note,
      dietary: product.dietary,
      badge: product.badge,
      tagline: product.tagline,
      seo_title: product.seo_title,
      seo_description: product.seo_description,
      featured: false,
      bestseller: product.bestseller,
      new_arrival: product.new_arrival,
      seasonal: product.seasonal,
      origin: product.origin,
      shelf_life: product.shelf_life,
      ingredients: product.ingredients,
      ...(product.shipping_title !== undefined || product.tags
        ? {
            shipping_title: product.shipping_title,
            shipping_note: product.shipping_note,
            highlights: product.highlights,
            tags: (product.tags ?? []).filter(
              (tag) => tag.trim().toLowerCase() !== "featured",
            ),
          }
        : {}),
      published: false,
      sort_order: await nextProductSortOrder(admin),
      thali_image_path: product.thali_image_path,
    })
    .select("id")
    .single();

  if (!created) return;

  const variants = product.product_variants ?? [];
  if (variants.length) {
    await admin.from("product_variants").insert(
      variants.map((v, i) => ({
        product_id: created.id,
        label: v.label,
        sku: `${v.sku}-COPY-${i}`,
        price_paise: v.price_paise,
        mrp_paise: v.mrp_paise,
        weight_g: v.weight_g,
        stock_qty: v.stock_qty,
        low_stock_threshold: v.low_stock_threshold,
        available: v.available,
        sort_order: v.sort_order,
      })),
    );
  }

  const images = product.product_images ?? [];
  if (images.length) {
    await admin.from("product_images").insert(
      images.map((img) => ({
        product_id: created.id,
        storage_path: img.storage_path,
        alt: img.alt,
        sort_order: img.sort_order,
      })),
    );
  }

  const attributeValues = product.product_attribute_values ?? [];
  if (attributeValues.length) {
    await admin.from("product_attribute_values").insert(
      attributeValues.map((value) => ({
        product_id: created.id,
        attribute_id: value.attribute_id,
        value_text: value.value_text,
        value_number: value.value_number,
        value_boolean: value.value_boolean,
        value_json: value.value_json as never,
      })),
    );
  }

  revalidateAdmin("/admin/products");
  revalidateStorefront("products");
  redirect(`/admin/products/${created.id}`);
}

export async function saveVariantAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const productId = String(formData.get("productId") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const sellingUnit = String(formData.get("sellingUnit") ?? "other");
  const quantityRaw = formData.get("quantityValue");
  const quantityValue =
    quantityRaw != null && String(quantityRaw) !== ""
      ? Number(quantityRaw)
      : null;

  const parsed = adminVariantSchema.safeParse({
    label,
    pricePaise: moneyToPaise(formData.get("price")),
    mrpPaise: formData.get("mrp")
      ? moneyToPaise(formData.get("mrp"))
      : null,
    sellingUnit,
    quantityValue,
    weightG: formData.get("weightG")
      ? Number(formData.get("weightG"))
      : null,
    stockQty: Number(formData.get("stockQty") ?? 0),
    lowStockThreshold: Number(formData.get("lowStockThreshold") ?? 5),
    available: formData.get("available") === "on",
    sortOrder: Number(formData.get("sortOrder") ?? 0),
  });

  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const admin = createAdminClient();

  const { data: product } = await admin
    .from("products")
    .select("slug")
    .eq("id", productId)
    .maybeSingle();

  const productSlug = product?.slug ?? "product";

  let sku = String(formData.get("sku") ?? "").trim();
  if (id) {
    const { data: existing } = await admin
      .from("product_variants")
      .select("sku")
      .eq("id", id)
      .maybeSingle();
    sku = existing?.sku ?? sku;
  } else {
    sku = await uniqueVariantSku(productSlug, label);
  }

  const weightG =
    parsed.data.weightG ??
    (parsed.data.sellingUnit === "g" && parsed.data.quantityValue
      ? Math.round(parsed.data.quantityValue)
      : parsed.data.sellingUnit === "kg" && parsed.data.quantityValue
        ? Math.round(parsed.data.quantityValue * 1000)
        : null);

  const payload = {
    product_id: productId,
    label: parsed.data.label,
    sku,
    price_paise: parsed.data.pricePaise,
    mrp_paise: parsed.data.mrpPaise ?? null,
    weight_g: weightG,
    selling_unit: parsed.data.sellingUnit,
    quantity_value: parsed.data.quantityValue ?? null,
    stock_qty: parsed.data.stockQty,
    low_stock_threshold: parsed.data.lowStockThreshold,
    available: parsed.data.available,
    sort_order: parsed.data.sortOrder,
  };

  if (id) {
    await admin.from("product_variants").update(payload).eq("id", id);
  } else {
    await admin.from("product_variants").insert(payload);
  }

  revalidateAdmin(
    "/admin/products",
    `/admin/products/${productId}`,
    "/admin/inventory",
  );
  revalidateStorefront("products");
}

export async function deleteVariantAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete variants.");
  }

  const id = String(formData.get("id") ?? "");
  const productId = String(formData.get("productId") ?? "");
  if (!id) return actionFail("Missing variant id. Refresh the page.");
  const admin = createAdminClient();

  // Sizes on past orders are hidden instead of deleted, so order history
  // keeps its variant link.
  const hidden = await variantHasOrderReferences(id);
  const { error } = hidden
    ? await admin
        .from("product_variants")
        .update({ available: false })
        .eq("id", id)
    : await admin.from("product_variants").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the variant. ${friendlyDbError(error.message)}`);
  }

  revalidateAdmin(`/admin/products/${productId}`, "/admin/inventory");
  revalidateStorefront("products");
  return actionOk(
    hidden
      ? "This size is on past orders, so it was hidden from the store instead of deleted."
      : "Variant deleted",
  );
}

export async function updateVariantStockAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const variantId = String(formData.get("variantId") ?? "");
  const stockQty = Number(formData.get("stockQty") ?? 0);
  const reason = String(formData.get("reason") ?? "manual_adjust");

  const admin = createAdminClient();
  const { data: current } = await admin
    .from("product_variants")
    .select("stock_qty")
    .eq("id", variantId)
    .maybeSingle();

  const prev = current?.stock_qty ?? 0;
  const delta = stockQty - prev;

  await admin
    .from("product_variants")
    .update({ stock_qty: stockQty })
    .eq("id", variantId);

  if (delta !== 0) {
    await admin.from("inventory_logs").insert({
      variant_id: variantId,
      delta,
      reason,
    });
  }

  revalidateAdmin("/admin/products", "/admin/inventory", "/admin");
  revalidateStorefront("products");
}

export async function adjustInventoryAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const variantId = String(formData.get("variantId") ?? "");
  const delta = Number(formData.get("delta") ?? 0);
  const reason = String(formData.get("reason") ?? "manual_adjust");
  if (!variantId || !delta) return;

  const admin = createAdminClient();
  const { data: current } = await admin
    .from("product_variants")
    .select("stock_qty")
    .eq("id", variantId)
    .maybeSingle();

  const next = Math.max(0, (current?.stock_qty ?? 0) + delta);
  await admin
    .from("product_variants")
    .update({ stock_qty: next })
    .eq("id", variantId);
  await admin.from("inventory_logs").insert({
    variant_id: variantId,
    delta,
    reason,
  });

  revalidateAdmin("/admin/inventory", "/admin/products", "/admin");
  revalidateStorefront("products");
}

export async function saveProductImageAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const productId = String(formData.get("productId") ?? "");
  const storagePath = String(formData.get("storagePath") ?? "").trim();
  const alt = String(formData.get("alt") ?? "") || null;
  const sortOrder = Number(formData.get("sortOrder") ?? 0);

  const admin = createAdminClient();
  if (id) {
    await admin
      .from("product_images")
      .update({ storage_path: storagePath, alt, sort_order: sortOrder })
      .eq("id", id);
  } else {
    await admin.from("product_images").insert({
      product_id: productId,
      storage_path: storagePath,
      alt,
      sort_order: sortOrder,
    });
  }

  revalidateAdmin(`/admin/products/${productId}`);
  revalidateStorefront("products");
}

function parseProductImagesField(formData: FormData) {
  const raw = formData.get("images");
  if (typeof raw !== "string" || !raw) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("Invalid images payload");
  }
  const parsed = adminProductImagesSchema.safeParse(json);
  if (!parsed.success) throw new Error(zodErrorMessage(parsed.error));
  return parsed.data;
}

/**
 * Replace a product's gallery with the submitted ordered list.
 * Rows not in the list are removed; storage objects are left in place
 * because duplicated products may share the same file.
 */
export async function saveProductImagesAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const productId = String(formData.get("productId") ?? "");
  if (!z.string().uuid().safeParse(productId).success) {
    throw new Error("Invalid product");
  }
  const images = parseProductImagesField(formData);

  const admin = createAdminClient();
  const { data: existing, error: loadError } = await admin
    .from("product_images")
    .select("id")
    .eq("product_id", productId);
  if (loadError) throw new Error(loadError.message);

  const existingIds = new Set((existing ?? []).map((row) => row.id));
  const keptIds = new Set(
    images.flatMap((img) => (img.id && existingIds.has(img.id) ? [img.id] : [])),
  );
  const removedIds = [...existingIds].filter((id) => !keptIds.has(id));

  if (removedIds.length) {
    const { error } = await admin
      .from("product_images")
      .delete()
      .in("id", removedIds);
    if (error) throw new Error(error.message);
  }

  const results = await Promise.all(
    images.map((img, index) =>
      img.id && keptIds.has(img.id)
        ? admin
            .from("product_images")
            .update({ sort_order: index })
            .eq("id", img.id)
        : admin.from("product_images").insert({
            product_id: productId,
            storage_path: img.path,
            alt: img.alt ?? null,
            sort_order: index,
          }),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);

  revalidateAdmin("/admin/products", `/admin/products/${productId}`);
  revalidateStorefront("products");
}

export async function deleteProductImageAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete images.");
  }

  const id = String(formData.get("id") ?? "");
  const productId = String(formData.get("productId") ?? "");
  if (!id) return actionFail("Missing image id. Refresh the page.");
  const admin = createAdminClient();
  const { error } = await admin.from("product_images").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the image. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin(`/admin/products/${productId}`);
  revalidateStorefront("products");
  return actionOk("Image removed");
}

export async function reorderProductImagesAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const productId = String(formData.get("productId") ?? "");
  const orderRaw = String(formData.get("order") ?? "[]");
  const order = JSON.parse(orderRaw) as string[];
  const admin = createAdminClient();
  await Promise.all(
    order.map((imageId, index) =>
      admin
        .from("product_images")
        .update({ sort_order: index })
        .eq("id", imageId),
    ),
  );
  revalidateAdmin(`/admin/products/${productId}`);
  revalidateStorefront("products");
}

export async function saveCategoryAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/categories?notice=supabase-required");
  }

  const id = String(formData.get("id") ?? "");
  const parsed = adminCategorySchema.safeParse({
    title: String(formData.get("title") ?? ""),
    subtitle: String(formData.get("subtitle") ?? "") || null,
    imageUrl: String(formData.get("imageUrl") ?? "") || null,
    sortOrder: Number(formData.get("sortOrder") ?? 0),
    published: formData.get("published") === "on",
    featured: formData.get("featured") === "on",
  });
  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const slug = await uniqueCategorySlug(parsed.data.title, id || undefined);

  const payload = {
    slug,
    title: parsed.data.title,
    subtitle: parsed.data.subtitle,
    image_url: parsed.data.imageUrl,
    sort_order: parsed.data.sortOrder,
    published: parsed.data.published,
    featured: parsed.data.featured,
    updated_at: new Date().toISOString(),
  };

  const admin = createAdminClient();
  if (id) {
    const { error } = await admin.from("categories").update(payload).eq("id", id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await admin.from("categories").insert(payload);
    if (error) throw new Error(error.message);
  }

  revalidateAdmin("/admin/categories", "/admin", "/");
  revalidateStorefront("categories", "products");
}

export async function deleteCategoryAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete categories.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing category id. Refresh the page.");
  const admin = createAdminClient();
  const { count } = await admin
    .from("products")
    .select("*", { count: "exact", head: true })
    .eq("category_id", id);

  if ((count ?? 0) > 0) {
    redirect("/admin/categories?error=has-products");
  }

  const { error } = await admin.from("categories").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the category. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/categories");
  revalidateStorefront("categories", "products");
  return actionOk("Category deleted");
}

export async function setCategoryPublishedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const published = formData.get("published") === "true";
  const admin = createAdminClient();
  await admin.from("categories").update({ published }).eq("id", id);
  revalidateAdmin("/admin/categories", "/admin");
  revalidateStorefront("categories", "products");
}

export async function setCategoryFeaturedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const featured = formData.get("featured") === "true";
  const admin = createAdminClient();
  await admin.from("categories").update({ featured }).eq("id", id);
  revalidateAdmin("/admin/categories", "/admin", "/");
  revalidateStorefront("categories", "products");
}

export async function saveSubcategoryAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/categories?notice=supabase-required");
  }

  const id = String(formData.get("id") ?? "");
  const categoryId = String(formData.get("categoryId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const slugInput = String(formData.get("slug") ?? "").trim();

  const parsed = adminSubcategorySchema.safeParse({
    categoryId,
    title,
    slug: slugInput || slugify(title) || "subcategory",
    subtitle: String(formData.get("subtitle") ?? "") || null,
    imageUrl: String(formData.get("imageUrl") ?? "") || null,
    sortOrder: Number(formData.get("sortOrder") ?? 0),
    published: formData.get("published") === "on",
  });

  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  let slug = parsed.data.slug;
  const admin = createAdminClient();
  const { data: conflict } = await admin
    .from("subcategories")
    .select("id")
    .eq("category_id", categoryId)
    .eq("slug", slug)
    .maybeSingle();
  if (conflict && conflict.id !== id) {
    slug = await uniqueSubcategorySlug(categoryId, title, id || undefined);
  }

  const payload = {
    category_id: parsed.data.categoryId,
    slug,
    title: parsed.data.title,
    subtitle: parsed.data.subtitle ?? null,
    image_url: parsed.data.imageUrl ?? null,
    sort_order: parsed.data.sortOrder,
    published: parsed.data.published,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { error } = await admin.from("subcategories").update(payload).eq("id", id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await admin.from("subcategories").insert(payload);
    if (error) throw new Error(error.message);
  }

  revalidateAdmin("/admin/categories", "/admin");
  revalidateStorefront("categories", "products");
}

export async function deleteSubcategoryAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete subcategories.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing subcategory id. Refresh the page.");
  const admin = createAdminClient();
  const { count } = await admin
    .from("products")
    .select("*", { count: "exact", head: true })
    .eq("subcategory_id", id);

  if ((count ?? 0) > 0) {
    redirect("/admin/categories?error=has-subcategory-products");
  }

  const { error } = await admin.from("subcategories").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the subcategory. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/categories");
  revalidateStorefront("categories", "products");
  return actionOk("Subcategory deleted");
}

export async function setSubcategoryPublishedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const published = formData.get("published") === "true";
  const admin = createAdminClient();
  await admin.from("subcategories").update({ published }).eq("id", id);
  revalidateAdmin("/admin/categories", "/admin");
  revalidateStorefront("categories", "products");
}

export async function saveComboAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/combos?notice=supabase-required");
  }

  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    throw new Error("Name is required.");
  }

  const slug = await uniqueComboSlug(name, id || undefined);
  const admin = createAdminClient();

  // Keep existing SKU on edit; generate only on create.
  let sku: string | null = null;
  if (id) {
    const { data: existing } = await admin
      .from("combos")
      .select("sku")
      .eq("id", id)
      .maybeSingle();
    sku = existing?.sku ?? null;
  } else {
    sku = await uniqueComboSku(name);
  }

  const payload = {
    slug,
    name,
    description:
      sanitizeAdminHtml(String(formData.get("description") ?? "")) || null,
    image_url: String(formData.get("imageUrl") ?? "") || null,
    sku,
    price_paise: moneyToPaise(formData.get("price")),
    mrp_paise: formData.get("mrp") ? moneyToPaise(formData.get("mrp")) : null,
    featured: formData.get("featured") === "on",
    published: formData.get("published") === "on",
    sort_order: Number(formData.get("sortOrder") ?? 0),
    updated_at: new Date().toISOString(),
  };

  let comboId = id;
  if (id) {
    await admin.from("combos").update(payload).eq("id", id);
  } else {
    const { data } = await admin
      .from("combos")
      .insert(payload)
      .select("id")
      .single();
    comboId = data?.id ?? "";
  }

  const itemsRaw = String(formData.get("itemsJson") ?? "").trim();
  if (comboId && itemsRaw) {
    const items = JSON.parse(itemsRaw) as {
      productId?: string;
      variantId?: string;
      qty?: number;
    }[];
    await admin.from("combo_items").delete().eq("combo_id", comboId);
    if (items.length) {
      await admin.from("combo_items").insert(
        items.map((item, i) => ({
          combo_id: comboId,
          product_id: item.productId || null,
          variant_id: item.variantId || null,
          qty: item.qty ?? 1,
          sort_order: i,
        })),
      );
    }
  }

  revalidateAdmin("/admin/combos");
}

export async function deleteComboAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete combos.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing combo id. Refresh the page.");
  const admin = createAdminClient();
  const { error } = await admin.from("combos").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the combo. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/combos");
  return actionOk("Combo deleted");
}

export async function setComboPublishedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const published = formData.get("published") === "true";
  const admin = createAdminClient();
  await admin.from("combos").update({ published }).eq("id", id);
  revalidateAdmin("/admin/combos");
}

export async function setComboFeaturedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const featured = formData.get("featured") === "true";
  const admin = createAdminClient();
  await admin.from("combos").update({ featured }).eq("id", id);
  revalidateAdmin("/admin/combos");
}

export async function saveContentBlockAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect(
      `/admin/content/${String(formData.get("pageKey") ?? "home")}?notice=supabase-required`,
    );
  }

  let content: Record<string, unknown>;
  try {
    content = JSON.parse(String(formData.get("content") ?? "{}")) as Record<
      string,
      unknown
    >;
  } catch {
    redirect("/admin?error=invalid-content");
  }

  const parsed = contentBlockSchema.safeParse({
    pageKey: String(formData.get("pageKey") ?? ""),
    sectionKey: String(formData.get("sectionKey") ?? ""),
    content,
  });
  if (!parsed.success) {
    redirect("/admin?error=invalid-content");
  }

  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: parsed.data.pageKey,
      section_key: parsed.data.sectionKey,
      content: parsed.data.content as import("@/types/database").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  revalidateAdmin(`/admin/content/${parsed.data.pageKey}`, "/");
  revalidateStorefront("content");
}

export async function saveHomepageContentAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/home?notice=supabase-required");
  }

  const announcement = String(formData.get("announcement") ?? "");
  const celebrationTitle = String(formData.get("celebrationTitle") ?? "");
  const celebrationBody = String(formData.get("celebrationBody") ?? "");
  const thaliDiscountPercent = Math.min(
    100,
    Math.max(1, Math.round(Number(formData.get("thaliDiscountPercent") ?? 10))),
  );

  let festiveProductIds: string[] = [];
  try {
    const parsed = JSON.parse(String(formData.get("festiveProductIds") ?? "[]"));
    if (Array.isArray(parsed)) {
      festiveProductIds = parsed
        .filter((x): x is string => typeof x === "string")
        .slice(0, FESTIVE_SPECIAL_MAX_PRODUCTS);
    }
  } catch {
    /* keep empty: falls back to the tag rule */
  }
  const festiveField = (name: string) =>
    String(formData.get(name) ?? "").trim().slice(0, 300);
  const festiveHref = festiveField("festiveButtonHref");

  const admin = createAdminClient();
  const results = await Promise.all([
    admin.from("content_blocks").upsert(
      {
        page_key: "home",
        section_key: "festive_special",
        content: {
          enabled: formData.get("festiveEnabled") === "on",
          eyebrow: festiveField("festiveEyebrow"),
          title: festiveField("festiveTitle"),
          subtitle: festiveField("festiveSubtitle"),
          buttonLabel: festiveField("festiveButtonLabel"),
          // internal paths or https links only
          buttonHref: /^(\/(?!\/)|https:\/\/)/.test(festiveHref) ? festiveHref : "/catalogue",
          collectionTag: festiveField("festiveCollectionTag"),
          productIds: festiveProductIds,
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "page_key,section_key" },
    ),
    admin.from("content_blocks").upsert(
      {
        page_key: "home",
        section_key: "announcement",
        content: { text: announcement },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "page_key,section_key" },
    ),
    admin.from("content_blocks").upsert(
      {
        page_key: "home",
        section_key: "celebration",
        content: { title: celebrationTitle, body: celebrationBody },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "page_key,section_key" },
    ),
    admin.from("content_blocks").upsert(
      {
        page_key: "home",
        section_key: "thali_offer",
        content: { discountPercent: thaliDiscountPercent },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "page_key,section_key" },
    ),
  ]);
  // Surface failures: the editor shows this message instead of "saved".
  if (results.some((r) => r.error)) {
    throw new Error("Could not save homepage content. Please try again.");
  }

  revalidateAdmin("/admin/content/home", "/");
  expireStorefront("content");
}

export async function savePromiseContentAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/promise?notice=supabase-required");
  }

  const contentRaw = String(formData.get("content") ?? "{}");
  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: "promise",
      section_key: "hub_links",
      content: JSON.parse(contentRaw),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  revalidateAdmin("/admin/content/promise");
  revalidateStorefront("content");
}

export async function saveCarouselSlidesAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/carousels?notice=supabase-required");
  }

  const pageKey = String(formData.get("pageKey") ?? "home").trim() || "home";
  const slidesRaw = String(formData.get("slidesJson") ?? "[]");
  let slides: unknown;
  try {
    slides = JSON.parse(slidesRaw);
  } catch {
    redirect("/admin/content/carousels?error=invalid-slides");
  }

  const parsed = z.array(heroSlideSchema).safeParse(slides);
  if (!parsed.success) {
    redirect("/admin/content/carousels?error=invalid-slides");
  }

  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: pageKey,
      section_key: "hero_slides",
      content: parsed.data as unknown as import("@/types/database").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  const storefrontPath =
    pageKey === "home"
      ? "/"
      : pageKey === "kachoris"
        ? "/kachoris"
        : `/${pageKey}`;

  revalidateAdmin(
    "/admin/content/carousels",
    "/admin/content/home",
    storefrontPath,
  );
  revalidateStorefront("content");
}

export async function saveAchievementMediaAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/achievements?notice=supabase-required");
  }

  const raw = String(formData.get("contentJson") ?? "{}");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    redirect("/admin/content/achievements?error=invalid-content");
  }

  const parsed = achievementMediaSchema.safeParse(payload);
  if (!parsed.success) {
    redirect("/admin/content/achievements?error=invalid-content");
  }

  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: "home",
      section_key: "achievement_media",
      content: parsed.data as unknown as import("@/types/database").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  revalidateAdmin("/admin/content/achievements", "/", "/achievement");
  revalidateStorefront("content");
}

export async function saveVideoTestimonialsAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/testimonials?notice=supabase-required");
  }

  const raw = String(formData.get("contentJson") ?? "[]");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    redirect("/admin/content/testimonials?error=invalid-content");
  }

  const parsed = z.array(videoTestimonialSchema).safeParse(payload);
  if (!parsed.success) {
    redirect("/admin/content/testimonials?error=invalid-content");
  }

  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: "home",
      section_key: "video_testimonials",
      content: parsed.data as unknown as import("@/types/database").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  revalidateAdmin("/admin/content/testimonials", "/", "/achievement");
  revalidateStorefront("content");
}

export async function saveAchievementPageAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/content/achievements?notice=supabase-required");
  }

  const raw = String(formData.get("contentJson") ?? "{}");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    redirect("/admin/content/achievements?error=invalid-content");
  }

  const parsed = achievementPageSchema.safeParse(payload);
  if (!parsed.success) {
    redirect("/admin/content/achievements?error=invalid-content");
  }

  const admin = createAdminClient();
  await admin.from("content_blocks").upsert(
    {
      page_key: "achievement",
      section_key: "page",
      content: parsed.data as unknown as import("@/types/database").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );

  revalidateAdmin("/admin/content/achievements", "/", "/achievement");
  revalidateStorefront("content");
}

export async function updateEnquiryStatusAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is required to update enquiry status.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("Missing enquiry id.");
  const statusParsed = adminEnquiryStatusSchema.safeParse(
    String(formData.get("status") ?? ""),
  );
  if (!statusParsed.success) {
    throw new Error(
      zodErrorMessage(statusParsed.error) || "Invalid enquiry status.",
    );
  }

  const admin = createAdminClient();
  await admin.from("enquiries").update({ status: statusParsed.data }).eq("id", id);
  revalidateAdmin("/admin/enquiries", "/admin");
}

export async function updateCustomerProfileAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is required to update customer profiles.");
  }

  const parsed = adminCustomerProfileSchema.safeParse({
    id: String(formData.get("id") ?? ""),
    fullName: String(formData.get("fullName") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role, email, phone")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (!profile) {
    throw new Error("Customer not found.");
  }
  if (profile.role === "admin") {
    throw new Error("Cannot edit admin users.");
  }

  const wasSynthetic = isSyntheticPhoneEmail(profile.email);
  if (wasSynthetic && !parsed.data.phone.trim()) {
    throw new Error("Phone is required for phone-login accounts.");
  }

  let nextEmail: string | null = parsed.data.email.trim() || null;
  if (wasSynthetic && !nextEmail) {
    // Keep the auth placeholder so phone OTP login still works.
    nextEmail = profile.email;
  }

  const { error } = await admin
    .from("profiles")
    .update({
      full_name: parsed.data.fullName.trim() || null,
      email: nextEmail,
      phone: parsed.data.phone.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id);

  if (error) throw new Error(error.message);

  revalidateAdmin("/admin/customers");
}

export async function saveOutletAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/outlets?notice=supabase-required");
  }

  const id = String(formData.get("id") ?? "");
  const latRaw = String(formData.get("lat") ?? "").trim();
  const lngRaw = String(formData.get("lng") ?? "").trim();
  const lat = latRaw === "" ? null : Number(latRaw);
  const lng = lngRaw === "" ? null : Number(lngRaw);
  if (latRaw !== "" && !Number.isFinite(lat)) {
    throw new Error("Latitude must be a number.");
  }
  if (lngRaw !== "" && !Number.isFinite(lng)) {
    throw new Error("Longitude must be a number.");
  }

  const parsed = adminOutletSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    address: String(formData.get("address") ?? ""),
    phone: String(formData.get("phone") ?? "") || null,
    hours: String(formData.get("hours") ?? "") || null,
    lat,
    lng,
    sortOrder: Number(formData.get("sortOrder") ?? 0),
    published: formData.get("published") === "on",
  });
  if (!parsed.success) {
    throw new Error(zodErrorMessage(parsed.error));
  }

  const payload = {
    name: parsed.data.name,
    address: parsed.data.address,
    phone: parsed.data.phone,
    hours: parsed.data.hours,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    sort_order: parsed.data.sortOrder,
    published: parsed.data.published,
  };

  const admin = createAdminClient();
  if (id) {
    await admin.from("outlets").update(payload).eq("id", id);
  } else {
    await admin.from("outlets").insert(payload);
  }

  revalidateAdmin("/admin/outlets", "/admin");
}

export async function deleteOutletAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete outlets.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing outlet id. Refresh the page.");
  const admin = createAdminClient();
  const { error } = await admin.from("outlets").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the outlet. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/outlets");
  return actionOk("Outlet deleted");
}

export async function setOutletPublishedAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const published = formData.get("published") === "true";
  const admin = createAdminClient();
  await admin.from("outlets").update({ published }).eq("id", id);
  revalidateAdmin("/admin/outlets", "/admin");
}

function parseOptionalDateTime(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid date/time");
  }
  return d.toISOString();
}

export async function saveCouponAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    redirect("/admin/coupons?notice=supabase-required");
  }

  const id = String(formData.get("id") ?? "");
  const type = String(formData.get("type") ?? "percent") as CouponType;
  const valueRaw = Number(formData.get("value") ?? 0);
  const usageLimitRaw = String(formData.get("usageLimit") ?? "").trim();
  const maxDiscountRaw = String(formData.get("maxDiscountRupees") ?? "").trim();

  const parsed = adminCouponSchema.parse({
    code: String(formData.get("code") ?? ""),
    type,
    value: valueRaw,
    minOrderRupees: Number(formData.get("minOrderRupees") ?? 0) || 0,
    maxDiscountRupees: maxDiscountRaw ? Number(maxDiscountRaw) : null,
    active: formData.get("active") === "on",
    startsAt: String(formData.get("startsAt") ?? "") || null,
    expiresAt: String(formData.get("expiresAt") ?? "") || null,
    usageLimit: usageLimitRaw ? Number(usageLimitRaw) : null,
  });

  const valuePaiseOrPercent =
    parsed.type === "fixed"
      ? Math.round(parsed.value * 100)
      : Math.round(parsed.value);

  const payload = {
    code: normalizeCouponCode(parsed.code),
    type: parsed.type,
    value: valuePaiseOrPercent,
    min_order_paise: Math.round(parsed.minOrderRupees * 100),
    max_discount_paise:
      parsed.type === "percent" && parsed.maxDiscountRupees
        ? Math.round(parsed.maxDiscountRupees * 100)
        : null,
    active: parsed.active,
    starts_at: parseOptionalDateTime(parsed.startsAt ?? ""),
    expires_at: parseOptionalDateTime(parsed.expiresAt ?? ""),
    usage_limit: parsed.usageLimit ?? null,
    updated_at: new Date().toISOString(),
  };

  const admin = createAdminClient();
  if (id) {
    const { error } = await admin.from("coupons").update(payload).eq("id", id);
    if (error) {
      if (error.code === "23505") throw new Error("A coupon with this code already exists.");
      throw new Error(error.message);
    }
  } else {
    const { error } = await admin.from("coupons").insert(payload);
    if (error) {
      if (error.code === "23505") throw new Error("A coupon with this code already exists.");
      throw new Error(error.message);
    }
  }

  revalidateAdmin("/admin/coupons");
}

export async function deleteCouponAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete coupons.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing coupon id. Refresh the page.");
  const admin = createAdminClient();
  // Orders that used the coupon keep their coupon_code snapshot (coupon_id is set to null).
  const { error } = await admin.from("coupons").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the coupon. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/coupons");
  return actionOk("Coupon deleted");
}

export async function setCouponActiveAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  const admin = createAdminClient();
  await admin
    .from("coupons")
    .update({ active, updated_at: new Date().toISOString() })
    .eq("id", id);
  revalidateAdmin("/admin/coupons");
}

export async function saveMediaAssetAction(formData: FormData) {
  await requireAdmin();
  if (!isSupabaseConfigured()) return;

  const storagePath = String(formData.get("storagePath") ?? "").trim();
  const alt = String(formData.get("alt") ?? "") || null;
  const folder = String(formData.get("folder") ?? "") || null;
  const user = await requireAdmin();

  const admin = createAdminClient();
  await admin.from("media_assets").insert({
    storage_path: storagePath,
    alt,
    folder,
    uploaded_by: user.id === "dev-admin" ? null : user.id,
  });

  revalidateAdmin("/admin/media");
}

export async function deleteMediaAssetAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to delete media.");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) return actionFail("Missing media id. Refresh the page.");
  const admin = createAdminClient();
  const { error } = await admin.from("media_assets").delete().eq("id", id);
  if (error) {
    return actionFail(`Could not delete the file. ${friendlyDbError(error.message)}`);
  }
  revalidateAdmin("/admin/media");
  return actionOk("Deleted from the media library");
}

function parseShippingSettingsForm(formData: FormData) {
  const rupees = (value: FormDataEntryValue | null, label: string) => {
    const raw = String(value ?? "").trim();
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < 0) {
      throw new Error(`${label} must be a number, 0 or more.`);
    }
    const paise = Math.round(n * 100);
    if (paise > SHIPPING_MAX_PAISE) {
      throw new Error(`${label} can be at most ₹${SHIPPING_MAX_PAISE / 100}.`);
    }
    return paise;
  };

  const flatPaise = rupees(formData.get("flatRupees"), "Standard shipping charge");
  const freeAbovePaise = rupees(formData.get("freeAboveRupees"), "Free shipping threshold");
  const tierLimits = formData.getAll("tierBelowRupees");
  const tierCharges = formData.getAll("tierChargeRupees");
  if (tierLimits.length !== tierCharges.length || tierLimits.length > MAX_SHIPPING_TIERS) {
    throw new Error(`Enter a subtotal limit and a charge for up to ${MAX_SHIPPING_TIERS} rules.`);
  }

  const tiers = tierLimits.map((limit, index) => ({
    belowPaise: rupees(limit, `Rule ${index + 1} subtotal limit`),
    chargePaise: rupees(tierCharges[index], `Rule ${index + 1} shipping charge`),
  }));
  if (tiers.some(({ belowPaise }) => belowPaise <= 0 || belowPaise >= freeAbovePaise)) {
    throw new Error("Each rule's subtotal limit must be above ₹0 and below the free shipping threshold.");
  }
  if (new Set(tiers.map(({ belowPaise }) => belowPaise)).size !== tiers.length) {
    throw new Error("Enter a different subtotal limit for each shipping rule.");
  }
  tiers.sort((a, b) => a.belowPaise - b.belowPaise);
  return { flatPaise, freeAbovePaise, tiers };
}

/** Save customer-facing shipping charges in paise. */
export async function saveShippingSettingsAction(formData: FormData): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to save shipping settings.");
  }

  let content: ReturnType<typeof parseShippingSettingsForm>;
  try {
    content = parseShippingSettingsForm(formData);
  } catch (error) {
    return actionFail(error instanceof Error ? error.message : "Check your shipping settings.");
  }

  const admin = createAdminClient();
  const { error } = await admin.from("content_blocks").upsert(
    {
      page_key: "store",
      section_key: "shipping",
      content,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );
  if (error) return actionFail("Could not save shipping settings.");

  revalidateAdmin("/admin/settings", "/cart", "/checkout");
  revalidateStorefront("content");
  return actionOk("Shipping settings saved");
}

/** Save the discount for paying online (never applies to cash on delivery). */
export async function savePrepaidDiscountAction(
  formData: FormData,
): Promise<AdminActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured()) {
    return actionFail("Supabase is required to save the prepaid discount.");
  }

  const enabled = formData.get("enabled") === "on";
  const type = formData.get("type") === "flat" ? "flat" : "percent";
  const num = (name: string) => {
    const raw = String(formData.get(name) ?? "").trim();
    if (raw === "") return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };
  const value = num("value");
  const maxRupees = num("maxRupees");
  const minOrderRupees = num("minOrderRupees");
  if ([value, maxRupees, minOrderRupees].some(Number.isNaN)) {
    return actionFail("Enter numbers of 0 or more.");
  }
  if (type === "percent" && (value > PREPAID_MAX_PERCENT || !Number.isInteger(value))) {
    return actionFail(`Percent must be a whole number from 1 to ${PREPAID_MAX_PERCENT}.`);
  }
  const valueStored = type === "percent" ? value : Math.round(value * 100);
  if (type === "flat" && valueStored > PREPAID_MAX_PAISE) {
    return actionFail(`Flat discount can be at most ₹${PREPAID_MAX_PAISE / 100}.`);
  }
  if (enabled && valueStored <= 0) {
    return actionFail("Enter a discount above 0, or switch it off.");
  }

  const content = parsePrepaidDiscountRule({
    enabled,
    type,
    value: valueStored,
    maxPaise: Math.round(maxRupees * 100),
    minOrderPaise: Math.round(minOrderRupees * 100),
  });

  const admin = createAdminClient();
  const { error } = await admin.from("content_blocks").upsert(
    {
      page_key: "store",
      section_key: "prepaid_discount",
      content,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "page_key,section_key" },
  );
  if (error) return actionFail("Could not save the prepaid discount.");

  // Checkout reads this uncached; no storefront page caches it.
  revalidateAdmin("/admin/settings", "/checkout");
  return actionOk(enabled ? "Prepaid discount saved" : "Prepaid discount switched off");
}
