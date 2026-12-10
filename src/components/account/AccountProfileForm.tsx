import { Mail, Phone, User, type LucideIcon } from "lucide-react";
import { AccountSubmitButton } from "@/components/account/AccountSubmitButton";
import { updateAccountProfileAction } from "@/lib/account/actions";

function IconField({
  label,
  icon: Icon,
  ...input
}: {
  label: string;
  icon: LucideIcon;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block min-w-0 text-sm font-semibold">
      {label}
      <span className="relative mt-1.5 block">
        <Icon
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant"
          aria-hidden
        />
        {/* 16px text on phones stops iOS Safari zooming into the field. */}
        <input
          className="min-h-11 w-full rounded-lg border border-outline-variant/40 bg-white py-2 pl-10 pr-3 text-base font-normal sm:text-sm"
          {...input}
        />
      </span>
    </label>
  );
}

export function AccountProfileForm({
  fullName,
  email,
  phone,
  supabaseReady,
  notice,
  error,
}: {
  fullName: string;
  email: string;
  phone: string;
  supabaseReady: boolean;
  notice?: string;
  error?: string;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold text-on-surface sm:text-2xl">
          Profile
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">
          Update the details we use for orders and delivery.
        </p>
      </div>

      {notice === "saved" ? (
        <p className="rounded-lg border border-secondary/30 bg-secondary-container/30 px-4 py-3 text-sm">
          Profile saved.
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not save profile. Please try again.
        </p>
      ) : null}

      <form
        action={updateAccountProfileAction}
        className="max-w-lg space-y-4 rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 sm:p-6"
      >
        <IconField
          label="Full name"
          icon={User}
          name="fullName"
          autoComplete="name"
          defaultValue={fullName}
          disabled={!supabaseReady}
        />
        <IconField
          label="Email"
          icon={Mail}
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={email}
          disabled={!supabaseReady}
        />
        <IconField
          label="Phone"
          icon={Phone}
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          defaultValue={phone}
          disabled={!supabaseReady}
        />
        {supabaseReady ? (
          <AccountSubmitButton
            pendingLabel="Saving…"
            className="min-h-11 w-full rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-primary/90 sm:w-auto"
          >
            Save profile
          </AccountSubmitButton>
        ) : (
          <p className="text-sm text-on-surface-variant">
            Connect Supabase to edit your profile.
          </p>
        )}
      </form>
    </div>
  );
}
