import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import {
  ensureShiprocketShipment,
  type EnsureShipmentResult,
} from "@/lib/orders/shipping";

/** Who asked for the shipment; logged so a missing one can be traced. */
export type ShipmentTrigger =
  | "verify_payment"
  | "webhook"
  | "payment"
  | "cod_order"
  | "admin";

/** Order columns that decide whether a Shiprocket shipment is still owed. */
export type ShipmentStateRow = {
  status: string;
  payment_status: string;
  payment_method?: string | null;
  shipment_id: string | null;
  awb_code: string | null;
  shipping_status: string | null;
  shipping_error: string | null;
};

const SHIPPABLE_STATUSES = new Set(["confirmed", "cod_confirmed", "ready_to_ship"]);

/**
 * Can a Shiprocket shipment be created for this order at all? Paid orders, and
 * legacy COD orders that were confirmed but never refunded / failed.
 */
export function isShippableOrder(
  row: Pick<ShipmentStateRow, "status" | "payment_status" | "payment_method">,
): boolean {
  if (!SHIPPABLE_STATUSES.has(row.status)) return false;
  if (row.payment_status === "paid") return true;
  return row.payment_method === "cod" && row.payment_status === "pending";
}

/**
 * Safety net for repeat payment confirmations (webhook after verify-payment,
 * webhook replays): a paid order with no shipment, no attempt in flight and
 * no recorded failure never got its automatic shipment, so queue it again.
 * Orders with a recorded error are left for the admin to retry deliberately.
 */
export function needsAutoShipment(row: ShipmentStateRow): boolean {
  return (
    isShippableOrder(row) &&
    !row.shipment_id &&
    !row.awb_code &&
    !row.shipping_status &&
    !row.shipping_error
  );
}

/** One JSON line per shipment outcome (no PII: ids and messages only). */
export function logShipmentEvent(
  level: "info" | "warn" | "error",
  fields: {
    order_id: string;
    trigger: ShipmentTrigger | string;
    outcome: "queued" | "created" | "skipped" | "failed";
    reason?: string;
  },
) {
  const line = JSON.stringify({
    event: "shiprocket_shipment",
    ts: new Date().toISOString(),
    ...fields,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

/**
 * Store a shipment failure on the order so the admin sees it and can retry.
 * Never touches an order that already has a shipment or an attempt in flight,
 * and never throws (it runs inside `after()` and the admin action).
 */
export async function recordShipmentError(orderId: string, message: string) {
  if (!isSupabaseConfigured()) return;
  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("orders")
      .update({ shipping_error: message.slice(0, 500) })
      .eq("id", orderId)
      .is("shipment_id", null)
      .is("awb_code", null)
      .or("shipping_status.is.null,shipping_status.neq.creating");
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "shiprocket_shipment_error_not_saved",
        ts: new Date().toISOString(),
        order_id: orderId,
        reason: message.slice(0, 200),
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

async function readShipmentState(
  orderId: string,
): Promise<ShipmentStateRow | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("orders")
      .select(
        "status, payment_status, payment_method, shipment_id, awb_code, shipping_status, shipping_error",
      )
      .eq("id", orderId)
      .maybeSingle();
    return (data as ShipmentStateRow | null) ?? null;
  } catch {
    return null;
  }
}

export const SHIPMENT_NOT_STARTED_MESSAGE =
  "Shiprocket shipment was not started (the order could not be reserved for shipping). Retry from this page.";

/**
 * Create the Shiprocket shipment and guarantee the outcome is visible:
 * either the order gets a shipment_id, an attempt is in flight
 * (shipping_status "creating"), or `shipping_error` says why not.
 *
 * `ensureShiprocketShipment` already stores errors raised while talking to
 * Shiprocket, but returns early without writing anything when Shiprocket env
 * is missing, and treats a failed claim write like "already in progress".
 * Both used to leave paid orders with no shipment and no error at all.
 */
export async function createShipmentAndRecord(
  orderId: string,
  trigger: ShipmentTrigger,
): Promise<EnsureShipmentResult> {
  let result: EnsureShipmentResult;
  try {
    result = await ensureShiprocketShipment(orderId);
  } catch (err) {
    result = {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : "Shiprocket shipment failed.",
    };
  }

  if (!result.ok) {
    await recordShipmentError(orderId, result.error);
    logShipmentEvent("error", {
      order_id: orderId,
      trigger,
      outcome: "failed",
      reason: result.error,
    });
    return result;
  }

  if (result.created) {
    logShipmentEvent("info", { order_id: orderId, trigger, outcome: "created" });
    return result;
  }

  // Not created by this call. Fine if a shipment exists or another call is
  // creating it; otherwise the claim itself failed and nothing was recorded.
  const state = await readShipmentState(orderId);
  if (
    state &&
    !state.shipment_id &&
    !state.awb_code &&
    state.shipping_status !== "creating"
  ) {
    // A concurrent attempt may have just failed and stored the real reason:
    // keep it for automatic triggers; an admin retry reports its own outcome.
    if (state.shipping_error && trigger !== "admin") {
      logShipmentEvent("warn", {
        order_id: orderId,
        trigger,
        outcome: "skipped",
        reason: "previous_attempt_failed",
      });
      return { ok: false, error: state.shipping_error };
    }
    await recordShipmentError(orderId, SHIPMENT_NOT_STARTED_MESSAGE);
    logShipmentEvent("error", {
      order_id: orderId,
      trigger,
      outcome: "failed",
      reason: "claim_not_acquired",
    });
    return { ok: false, error: SHIPMENT_NOT_STARTED_MESSAGE };
  }

  logShipmentEvent("info", {
    order_id: orderId,
    trigger,
    outcome: "skipped",
    reason: state?.shipment_id
      ? "shipment_exists"
      : state?.shipping_status === "creating"
        ? "in_progress"
        : (result.reason ?? "not_created"),
  });
  return result;
}
