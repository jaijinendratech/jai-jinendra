"use client";

import { useState } from "react";
import { toast } from "@heroui/react";
import { savePrepaidDiscountAction } from "@/lib/admin/actions";
import { AdminFormSubmitButton } from "@/components/admin/AdminIconButton";
import { fieldClassName, labelClassName } from "@/components/admin/ui";
import { friendlyActionError } from "@/lib/admin/action-result";
import {
  calculatePrepaidDiscountPaise,
  PREPAID_MAX_PERCENT,
  type PrepaidDiscountRule,
} from "@/lib/prepaid-discount";
import { formatINR } from "@/lib/format";

export function PrepaidDiscountForm({ rule }: { rule: PrepaidDiscountRule }) {
  const [enabled, setEnabled] = useState(rule.enabled);
  const [type, setType] = useState<"percent" | "flat">(rule.type);
  const [value, setValue] = useState(
    rule.value > 0
      ? String(rule.type === "percent" ? rule.value : rule.value / 100)
      : "",
  );
  const [maxRupees, setMaxRupees] = useState(
    rule.maxPaise > 0 ? String(rule.maxPaise / 100) : "",
  );
  const [minOrderRupees, setMinOrderRupees] = useState(
    rule.minOrderPaise > 0 ? String(rule.minOrderPaise / 100) : "",
  );

  // Live example on a ₹1,000 order, so the admin sees what customers get.
  const preview: PrepaidDiscountRule = {
    enabled,
    type,
    value:
      type === "percent"
        ? Math.round(Number(value) || 0)
        : Math.round((Number(value) || 0) * 100),
    maxPaise: Math.round((Number(maxRupees) || 0) * 100),
    minOrderPaise: Math.round((Number(minOrderRupees) || 0) * 100),
  };
  const exampleOff = calculatePrepaidDiscountPaise(preview, 100_000);

  return (
    <form
      action={async (formData) => {
        try {
          const result = await savePrepaidDiscountAction(formData);
          if (!result.ok) {
            toast.danger(result.error);
            return;
          }
          toast.success(result.notice ?? "Prepaid discount saved");
        } catch (err) {
          toast.danger(
            friendlyActionError(err, "Could not save the prepaid discount."),
          );
        }
      }}
      className="space-y-4"
    >
      <label className="flex items-center gap-2 text-sm font-semibold text-on-surface">
        <input
          type="checkbox"
          name="enabled"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="h-4 w-4 accent-primary"
        />
        Give a discount when customers pay online
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClassName()}>
          Discount type
          <select
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value === "flat" ? "flat" : "percent")}
            className={fieldClassName()}
          >
            <option value="percent">Percent of order (%)</option>
            <option value="flat">Flat amount (₹)</option>
          </select>
        </label>
        <label className={labelClassName()}>
          {type === "percent" ? "Discount (%)" : "Discount (₹)"}
          <input
            name="value"
            type="number"
            inputMode="decimal"
            min={0}
            max={type === "percent" ? PREPAID_MAX_PERCENT : undefined}
            step={type === "percent" ? 1 : 0.01}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required={enabled}
            className={fieldClassName()}
          />
        </label>
        {type === "percent" ? (
          <label className={labelClassName()}>
            Maximum discount (₹, optional)
            <input
              name="maxRupees"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="No limit"
              value={maxRupees}
              onChange={(e) => setMaxRupees(e.target.value)}
              className={fieldClassName()}
            />
          </label>
        ) : null}
        <label className={labelClassName()}>
          Minimum order value (₹, optional)
          <input
            name="minOrderRupees"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            placeholder="Any order"
            value={minOrderRupees}
            onChange={(e) => setMinOrderRupees(e.target.value)}
            className={fieldClassName()}
          />
        </label>
      </div>

      <p className="text-xs text-on-surface-variant">
        Applies only to online payments (UPI, cards, netbanking), never cash on
        delivery. It is taken after any coupon, on the order value before
        shipping.
        {enabled
          ? ` Example: a ₹1,000 order paid online gets ${formatINR(exampleOff / 100)} off.`
          : " Currently off."}
      </p>
      <AdminFormSubmitButton
        label="Save prepaid discount"
        pendingLabel="Saving…"
        icon="save"
        variant="primary"
      />
    </form>
  );
}
