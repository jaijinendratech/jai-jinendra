import type { Metadata } from "next";
import { siteConfig } from "@/data/home";
import { getShippingRule } from "@/lib/shipping-rule.server";
import { ShippingSettingsForm } from "./ShippingSettingsForm";
import { PrepaidDiscountForm } from "./PrepaidDiscountForm";
import { getPrepaidDiscountRule } from "@/lib/prepaid-discount.server";
import {
  AdminCard,
  AdminPageHeader,
  fieldClassName,
  labelClassName,
} from "@/components/admin/ui";

export const metadata: Metadata = {
  title: "Admin · Settings",
  robots: { index: false, follow: false },
};

export default async function AdminSettingsPage() {
  const [shippingRule, prepaidRule] = await Promise.all([
    getShippingRule(),
    getPrepaidDiscountRule(),
  ]);
  // const integrations = getIntegrationStatus();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <AdminPageHeader
        title="Settings"
        description="Store identity and how the shop is set up."
      />

      {/* <AdminCard title="Integrations">
        <div className="flex flex-wrap gap-2">
          <StatusPill ok={integrations.supabase} label="Supabase" />
          <StatusPill ok={integrations.razorpay} label="Razorpay" />
          <StatusPill ok={integrations.shiprocket} label="Shiprocket" />
          <StatusPill ok={integrations.resend} label="Resend" />
          <StatusPill ok={integrations.storage} label="Storage" />
        </div>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-on-surface-variant">
          <li>Razorpay: checks presence of RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET only.</li>
          <li>
            Shiprocket: checks SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD presence only, API
            integration deferred; use order shipping fields manually.
          </li>
          <li>Supabase currently: {isSupabaseConfigured() ? "on" : "off"}.</li>
        </ul>
      </AdminCard> */}

      <AdminCard title="Store identity (read-only from site config)">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClassName()}>
            Store name
            <input
              readOnly
              value={siteConfig.name}
              className={fieldClassName()}
            />
          </label>
          <label className={labelClassName()}>
            Tagline
            <input
              readOnly
              value={siteConfig.tagline}
              className={fieldClassName()}
            />
          </label>
          <label className={labelClassName()}>
            Email
            <input
              readOnly
              value={siteConfig.email}
              className={fieldClassName()}
            />
          </label>
          <label className={labelClassName()}>
            Phone
            <input
              readOnly
              value={siteConfig.phone}
              className={fieldClassName()}
            />
          </label>
          <label className={`${labelClassName()} sm:col-span-2`}>
            FSSAI
            <input
              readOnly
              value={siteConfig.fssai}
              className={fieldClassName()}
            />
          </label>
          <label className={`${labelClassName()} sm:col-span-2`}>
            Instagram
            <input
              readOnly
              value={siteConfig.social.instagram}
              className={fieldClassName()}
            />
          </label>
        </div>
        <p className="mt-3 text-xs text-on-surface-variant">
          Persist store identity via content_blocks / env when you wire a
          dedicated settings save action. Values above mirror the storefront
          config.
        </p>
      </AdminCard>

      <AdminCard title="Shipping charges">
        <ShippingSettingsForm rule={shippingRule} />
      </AdminCard>

      <AdminCard title="Prepaid (pay online) discount">
        <PrepaidDiscountForm rule={prepaidRule} />
      </AdminCard>
    </div>
  );
}
