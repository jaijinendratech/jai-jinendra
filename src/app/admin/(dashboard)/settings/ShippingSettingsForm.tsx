"use client";

import { useRef, useState } from "react";
import { toast } from "@heroui/react";
import { saveShippingSettingsAction } from "@/lib/admin/actions";
import { AdminFormSubmitButton, AdminIconButton } from "@/components/admin/AdminIconButton";
import { fieldClassName, labelClassName } from "@/components/admin/ui";
import { friendlyActionError } from "@/lib/admin/action-result";
import { MAX_SHIPPING_TIERS, SHIPPING_MAX_PAISE, type ShippingRule } from "@/lib/shipping-rule";

function ShippingAmount({
  label, name, value, onChange, min = 0,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
}) {
  return (
    <label className={labelClassName()}>
      {label}
      <input
        name={name}
        type="number"
        inputMode="decimal"
        min={min}
        max={SHIPPING_MAX_PAISE / 100}
        step="0.01"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClassName()}
      />
    </label>
  );
}

export function ShippingSettingsForm({ rule }: { rule: ShippingRule }) {
  const [flatRupees, setFlatRupees] = useState(String(rule.flatPaise / 100));
  const [freeAboveRupees, setFreeAboveRupees] = useState(String(rule.freeAbovePaise / 100));
  const [tiers, setTiers] = useState(() =>
    (rule.tiers ?? []).map((tier, id) => ({
      id,
      belowRupees: String(tier.belowPaise / 100),
      chargeRupees: String(tier.chargePaise / 100),
    })),
  );
  const nextId = useRef(tiers.length);

  function updateTier(id: number, field: "belowRupees" | "chargeRupees", value: string) {
    setTiers((current) =>
      current.map((tier) => tier.id === id ? { ...tier, [field]: value } : tier),
    );
  }

  return (
    <form
      action={async (formData) => {
        try {
          const result = await saveShippingSettingsAction(formData);
          if (!result.ok) {
            toast.danger(result.error);
            return;
          }
          toast.success(result.notice ?? "Shipping settings saved");
        } catch (err) {
          toast.danger(friendlyActionError(err, "Could not save shipping settings."));
        }
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ShippingAmount
          label="Standard shipping charge (₹)"
          name="flatRupees"
          value={flatRupees}
          onChange={setFlatRupees}
        />
        <ShippingAmount
          label="Free shipping from (₹)"
          name="freeAboveRupees"
          value={freeAboveRupees}
          onChange={setFreeAboveRupees}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-on-surface">Small-order shipping rules</legend>
        <p className="text-xs text-on-surface-variant">
          The lowest limit above the cart subtotal sets the charge. The standard
          charge applies from the highest limit up to the free shipping threshold.
        </p>
        {tiers.map((tier, index) => (
          <div key={tier.id} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <div className="col-span-2 sm:col-span-1">
              <ShippingAmount
                label="Cart subtotal below (₹)"
                name="tierBelowRupees"
                min={0.01}
                value={tier.belowRupees}
                onChange={(value) => updateTier(tier.id, "belowRupees", value)}
              />
            </div>
            <ShippingAmount
              label="Shipping charge (₹)"
              name="tierChargeRupees"
              value={tier.chargeRupees}
              onChange={(value) => updateTier(tier.id, "chargeRupees", value)}
            />
            <AdminIconButton
              label={`Remove shipping rule ${index + 1}`}
              icon="trash"
              variant="danger"
              className="mb-1"
              onClick={() => setTiers((current) => current.filter(({ id }) => id !== tier.id))}
            />
          </div>
        ))}
        {tiers.length < MAX_SHIPPING_TIERS && (
          <AdminIconButton
            label="Add shipping rule"
            icon="plus"
            variant="secondary"
            showLabel
            onClick={() => {
              const id = nextId.current++;
              setTiers((current) => [...current, { id, belowRupees: "", chargeRupees: "" }]);
            }}
          />
        )}
      </fieldset>

      <p className="text-xs text-on-surface-variant">
        Limits use the cart subtotal before coupons. Saved rates apply to new orders.
      </p>
      <AdminFormSubmitButton
        label="Save shipping"
        pendingLabel="Saving…"
        icon="save"
        variant="primary"
      />
    </form>
  );
}
