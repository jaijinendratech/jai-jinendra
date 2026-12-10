"use client";

import { toast } from "@heroui/react";
import { syncPendingShipmentsAction } from "@/lib/admin/shipment-actions";
import { AdminFormSubmitButton } from "@/components/admin/AdminIconButton";
import { friendlyActionError } from "@/lib/admin/action-result";

/** Orders list header: push every paid order still missing from Shiprocket. */
export function SyncShipmentsButton() {
  return (
    <form
      action={async () => {
        try {
          const result = await syncPendingShipmentsAction();
          if (!result.ok) {
            toast.danger(result.error ?? "Could not send orders to Shiprocket.");
            return;
          }
          if (result.created === 0 && result.failed === 0) {
            toast.success("All paid orders are already in Shiprocket.");
            return;
          }
          if (result.created > 0) {
            toast.success(
              `Sent ${result.created} order${result.created === 1 ? "" : "s"} to Shiprocket.`,
            );
          }
          if (result.failed > 0) {
            toast.danger(
              `${result.failed} order${result.failed === 1 ? "" : "s"} failed. ${result.failures.join(" | ")}`,
            );
          }
        } catch (err) {
          toast.danger(friendlyActionError(err, "Could not send orders to Shiprocket."));
        }
      }}
    >
      <AdminFormSubmitButton
        label="Send pending orders to Shiprocket"
        pendingLabel="Sending…"
        icon="truck"
        variant="primary"
      />
    </form>
  );
}
