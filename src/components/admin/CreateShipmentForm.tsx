"use client";

import { useState } from "react";
import { toast } from "@heroui/react";
import { createOrderShipmentAction } from "@/lib/admin/shipment-actions";
import { AdminFormSubmitButton } from "@/components/admin/AdminIconButton";

/**
 * Manual create / retry for a Shiprocket shipment. Shows the failure reason as
 * a toast; when an earlier attempt was interrupted it offers "Reset and retry".
 */
export function CreateShipmentForm({
  orderId,
  label = "Create Shiprocket shipment",
  stuck = false,
}: {
  orderId: string;
  label?: string;
  /** shipping_status is still "creating" from an attempt that never finished. */
  stuck?: boolean;
}) {
  const [needsReset, setNeedsReset] = useState(stuck);

  return (
    <form
      action={async (formData) => {
        const result = await createOrderShipmentAction(formData);
        if (result.ok) {
          setNeedsReset(false);
          toast.success("Shiprocket shipment created");
        } else {
          if (result.stuck) setNeedsReset(true);
          toast.danger(result.error ?? "Could not create the shipment.");
        }
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      {needsReset ? <input type="hidden" name="reset" value="1" /> : null}
      <AdminFormSubmitButton
        label={needsReset ? "Reset and retry Shiprocket shipment" : label}
        pendingLabel="Creating…"
        icon="truck"
        variant="primary"
      />
    </form>
  );
}
