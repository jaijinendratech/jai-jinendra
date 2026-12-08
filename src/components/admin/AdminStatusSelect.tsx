"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "@heroui/react";
import { cn } from "@/lib/cn";
import { statusBadgeClass, type StatusBadgeKind } from "@/lib/admin/status";
import { isNextRedirectError } from "@/lib/admin/is-redirect-error";
import {
  friendlyActionError,
  isAdminActionResult,
} from "@/lib/admin/action-result";

export type AdminStatusOption = { value: string; label: string };

export const PUBLISH_DRAFT_OPTIONS: AdminStatusOption[] = [
  { value: "true", label: "Published" },
  { value: "false", label: "Draft" },
];

export const PUBLISH_HIDDEN_OPTIONS: AdminStatusOption[] = [
  { value: "true", label: "Published" },
  { value: "false", label: "Hidden" },
];

export const FEATURED_OPTIONS: AdminStatusOption[] = [
  { value: "true", label: "Featured" },
  { value: "false", label: "Standard" },
];

/** Category “special attention”, shown in storefront navbar + CTA. */
export const SPECIAL_ATTENTION_OPTIONS: AdminStatusOption[] = [
  { value: "true", label: "Special attention" },
  { value: "false", label: "Normal" },
];

export function AdminStatusSelect({
  action,
  fields,
  name = "status",
  value,
  options,
  kind,
  disabled,
}: {
  /** May return an AdminActionResult; `{ ok: false }` is shown and reverted. */
  action: (formData: FormData) => void | Promise<unknown>;
  fields: Record<string, string>;
  name?: string;
  value: string;
  options: AdminStatusOption[];
  kind: StatusBadgeKind;
  disabled?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [current, setCurrent] = useState(value);
  // Last value known to be saved, so a failed change can be reverted.
  const [saved, setSaved] = useState(value);
  // Follow the prop when the server sends a new value (refresh, revalidation).
  const [prevProp, setPrevProp] = useState(value);
  if (prevProp !== value) {
    setPrevProp(value);
    setSaved(value);
    setCurrent(value);
  }
  const [pending, startTransition] = useTransition();

  return (
    <form
      ref={formRef}
      className="inline-flex"
      title="Change status"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const previous = saved;
        startTransition(async () => {
          try {
            const result = await action(fd);
            if (isAdminActionResult(result) && !result.ok) {
              // Nothing changed on the server: show what is really saved.
              setCurrent(previous);
              toast.danger(result.error);
              return;
            }
            setSaved(String(fd.get(name) ?? previous));
            toast.success(
              isAdminActionResult(result) && result.ok && result.notice
                ? result.notice
                : "Status updated",
            );
          } catch (err) {
            if (isNextRedirectError(err)) throw err;
            setCurrent(previous);
            toast.danger(friendlyActionError(err, "Could not update status"));
          }
        });
      }}
    >
      {Object.entries(fields).map(([key, val]) => (
        <input key={key} type="hidden" name={key} value={val} />
      ))}
      <select
        name={name}
        value={current}
        disabled={disabled || pending}
        aria-label="Change status"
        onChange={(e) => {
          setCurrent(e.target.value);
          queueMicrotask(() => formRef.current?.requestSubmit());
        }}
        className={cn(
          statusBadgeClass(kind, current),
          "cursor-pointer border-0 bg-none pr-1 outline-none disabled:cursor-default",
        )}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </form>
  );
}
