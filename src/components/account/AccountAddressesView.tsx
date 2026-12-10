import { Home, Star } from "lucide-react";
import { AccountSubmitButton } from "@/components/account/AccountSubmitButton";
import { RequiredMark } from "@/components/shared/RequiredMark";
import {
  deleteAccountAddressAction,
  saveAccountAddressAction,
  setDefaultAccountAddressAction,
} from "@/lib/account/actions";

export type AddressRow = {
  id: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
};

// 16px text on phones stops iOS Safari zooming into the field on focus.
const inputClass =
  "mt-1.5 min-h-11 w-full rounded-lg border border-outline-variant/40 bg-white px-3 py-2 text-base font-normal sm:text-sm";

function Field({
  label,
  required,
  wide,
  ...input
}: {
  label: string;
  required?: boolean;
  wide?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label
      className={`block min-w-0 text-sm font-semibold ${wide ? "sm:col-span-2" : ""}`}
    >
      {label}
      {required ? <RequiredMark /> : null}
      <input required={required} className={inputClass} {...input} />
    </label>
  );
}

export function AccountAddressesView({
  addresses,
  supabaseReady,
  notice,
  error,
}: {
  addresses: AddressRow[];
  supabaseReady: boolean;
  notice?: string;
  error?: string;
}) {
  return (
    <div className="space-y-5 md:space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-on-surface sm:text-2xl">
          Addresses
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">
          Saved delivery addresses for checkout.
        </p>
      </div>

      {notice ? (
        <p className="rounded-lg border border-secondary/30 bg-secondary-container/30 px-4 py-3 text-sm">
          {notice === "saved"
            ? "Address saved."
            : notice === "deleted"
              ? "Address removed."
              : notice === "default-set"
                ? "Default address updated."
                : "Done."}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error === "missing-fields"
            ? "Please fill in all required fields."
            : "Could not save address. Please try again."}
        </p>
      ) : null}

      <ul className="space-y-3">
        {addresses.map((addr) => (
          <li
            key={addr.id}
            className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 sm:p-5"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-1 gap-3">
                <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Home className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                    <span className="min-w-0">{addr.name}</span>
                    {addr.is_default ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary">
                        <Star className="size-3 fill-current" aria-hidden />
                        Default
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    {addr.phone}
                  </p>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    {[addr.line1, addr.line2].filter(Boolean).join(", ")}
                    <br />
                    {[addr.city, addr.state, addr.pincode]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
              </div>
              <div className="flex gap-2 sm:shrink-0">
                {!addr.is_default ? (
                  <form
                    action={setDefaultAccountAddressAction}
                    className="flex-1 sm:flex-none"
                  >
                    <input type="hidden" name="id" value={addr.id} />
                    <AccountSubmitButton
                      pendingLabel="Saving…"
                      className="min-h-10 w-full rounded-lg border border-outline-variant/40 px-3 text-sm font-semibold hover:border-primary hover:text-primary sm:text-xs"
                    >
                      Set default
                    </AccountSubmitButton>
                  </form>
                ) : null}
                <form
                  action={deleteAccountAddressAction}
                  className="flex-1 sm:flex-none"
                >
                  <input type="hidden" name="id" value={addr.id} />
                  <AccountSubmitButton
                    pendingLabel="Removing…"
                    className="min-h-10 w-full rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700 hover:bg-red-50 sm:text-xs"
                  >
                    Remove
                  </AccountSubmitButton>
                </form>
              </div>
            </div>
          </li>
        ))}
        {!addresses.length ? (
          <li className="rounded-xl border border-dashed border-outline-variant/40 bg-surface-container-low p-5 text-sm text-on-surface-variant sm:p-6">
            No saved addresses yet. Add one below.
          </li>
        ) : null}
      </ul>

      <section className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 sm:p-6">
        <h3 className="text-lg font-semibold">Add address</h3>
        <form
          action={saveAccountAddressAction}
          className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2"
        >
          <Field
            label="Full name"
            name="name"
            required
            wide
            autoComplete="name"
            disabled={!supabaseReady}
          />
          <Field
            label="Phone"
            name="phone"
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            disabled={!supabaseReady}
          />
          <Field
            label="Pincode"
            name="pincode"
            required
            inputMode="numeric"
            autoComplete="postal-code"
            disabled={!supabaseReady}
          />
          <Field
            label="Address line 1"
            name="line1"
            required
            wide
            autoComplete="address-line1"
            disabled={!supabaseReady}
          />
          <Field
            label="Address line 2"
            name="line2"
            wide
            autoComplete="address-line2"
            disabled={!supabaseReady}
          />
          <Field
            label="City"
            name="city"
            required
            autoComplete="address-level2"
            disabled={!supabaseReady}
          />
          <Field
            label="State"
            name="state"
            required
            autoComplete="address-level1"
            disabled={!supabaseReady}
          />
          <label className="flex min-h-10 items-center gap-2 text-sm font-semibold sm:col-span-2">
            <input
              type="checkbox"
              name="isDefault"
              className="size-4"
              defaultChecked={!addresses.length}
              disabled={!supabaseReady}
            />
            Set as default
          </label>
          {supabaseReady ? (
            <AccountSubmitButton
              pendingLabel="Saving…"
              className="min-h-11 w-full rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-primary/90 sm:col-span-2 sm:w-fit"
            >
              Save address
            </AccountSubmitButton>
          ) : (
            <p className="text-sm text-on-surface-variant sm:col-span-2">
              Connect Supabase to manage addresses.
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
