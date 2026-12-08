"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { isShiprocketConfigured } from "@/lib/shiprocket";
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
