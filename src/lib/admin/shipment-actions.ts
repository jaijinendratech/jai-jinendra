"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getShiprocketToken, isShiprocketConfigured } from "@/lib/shiprocket";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createShipmentAndRecord,
  isShippableOrder,
  type ShipmentStateRow,
} from "@/lib/orders/shipment-queue";

const createShipmentSchema = z.object({
  orderId: z.string().uuid("Invalid order id."),
  /** "1" = clear an interrupted attempt stuck in shipping_status "creating". */
  reset: z.literal("1").optional(),
});

export type CreateShipmentActionResult = {
  ok: boolean;
  error?: string;
  /** A previous attempt never finished; the UI offers "Reset and retry". */
  stuck?: boolean;
};

/**
 * Admin: create (or retry) the Shiprocket shipment for a confirmed order that
 * has none. Idempotent: the order is claimed atomically and Shiprocket is
 * checked for an existing order with the same number before creating one.
 */
export async function createOrderShipmentAction(
  formData: FormData,
): Promise<CreateShipmentActionResult> {
  await requireAdmin();

  const parsed = createShipmentSchema.safeParse({
    orderId: formData.get("orderId") ?? "",
    reset: formData.get("reset") || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  }
  const { orderId, reset } = parsed.data;

  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase is required for Shiprocket." };
  }
  if (!isShiprocketConfigured()) {
    return {
      ok: false,
      error:
        "Shiprocket is not configured on this deployment. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in Vercel and redeploy.",
    };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("orders")
    .select(
      "status, payment_status, payment_method, shipment_id, awb_code, shipping_status, shipping_error",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (error) return { ok: false, error: "Could not load the order." };
  const order = data as ShipmentStateRow | null;
  if (!order) return { ok: false, error: "Order not found." };

  if (order.shipment_id || order.awb_code) {
    return { ok: false, error: "This order already has a Shiprocket shipment." };
  }
  if (!isShippableOrder(order)) {
    return {
      ok: false,
      error: `Only paid, confirmed orders can be shipped (status "${order.status}", payment "${order.payment_status}").`,
    };
  }

  if (order.shipping_status === "creating") {
    if (!reset) {
      return {
        ok: false,
        stuck: true,
        error:
          "A previous shipment attempt did not finish. Reset and retry: an existing Shiprocket order with this number is linked instead of duplicated.",
      };
    }
    await admin
      .from("orders")
      .update({ shipping_status: null })
      .eq("id", orderId)
      .is("shipment_id", null)
      .eq("shipping_status", "creating");
  }

  const result = await createShipmentAndRecord(orderId, "admin");

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);

  if (!result.ok) return { ok: false, error: result.error };
  if (!result.created) {
    return {
      ok: false,
      error: "A shipment is already being created for this order. Refresh in a moment.",
    };
  }
  return { ok: true };
}

export type SyncPendingShipmentsResult = {
  ok: boolean;
  error?: string;
  created: number;
  failed: number;
  /** Order number + reason for each failure (first few). */
  failures: string[];
};

/** Most orders one click pushes; keeps the server action well inside its time limit. */
const SYNC_BATCH_LIMIT = 15;

/**
 * Admin: push every paid, confirmed order that has no Shiprocket shipment
 * yet (e.g. orders placed while Shiprocket was not configured). Orders are
 * processed one by one through the same idempotent path as the per-order button.
 */
export async function syncPendingShipmentsAction(): Promise<SyncPendingShipmentsResult> {
  await requireAdmin();
  const empty = { created: 0, failed: 0, failures: [] as string[] };

  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase is required for Shiprocket.", ...empty };
  }
  if (!isShiprocketConfigured()) {
    return {
      ok: false,
      error:
        "Shiprocket is not configured on this deployment. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in Vercel and redeploy.",
      ...empty,
    };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("orders")
    .select(
      "id, order_number, status, payment_status, payment_method, shipment_id, awb_code, shipping_status, shipping_error",
    )
    .in("status", ["confirmed", "cod_confirmed", "ready_to_ship"])
    .is("shipment_id", null)
    .is("awb_code", null)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) return { ok: false, error: "Could not load orders.", ...empty };

  const pending = ((data ?? []) as (ShipmentStateRow & { id: string; order_number: string })[])
    .filter((row) => isShippableOrder(row) && row.shipping_status !== "creating")
    .slice(0, SYNC_BATCH_LIMIT);

  if (pending.length === 0) {
    return { ok: true, ...empty };
  }

  // Log in once up front. If the credentials are wrong, stop here: trying
  // each order would repeat the failed login and get the account locked.
  try {
    await getShiprocketToken();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Shiprocket login failed.",
      ...empty,
    };
  }

  const result = { ok: true, ...empty };
  for (const row of pending) {
    const outcome = await createShipmentAndRecord(row.id, "admin");
    if (outcome.ok && outcome.created) {
      result.created += 1;
    } else if (!outcome.ok) {
      result.failed += 1;
      if (result.failures.length < 5) {
        result.failures.push(`${row.order_number}: ${outcome.error}`);
      }
    }
  }

  revalidatePath("/admin/orders");
  return result;
}
