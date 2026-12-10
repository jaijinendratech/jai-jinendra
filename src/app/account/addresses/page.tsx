import type { Metadata } from "next";
import {
  AccountAddressesView,
  type AddressRow,
} from "@/components/account/AccountAddressesView";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Addresses",
  robots: { index: false, follow: false },
};

export default async function AccountAddressesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { notice, error } = await searchParams;
  const user = await requireUser("/login?next=/account/addresses");
  const supabaseReady = isSupabaseConfigured();

  let addresses: AddressRow[] = [];
  if (supabaseReady) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("addresses")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });
    addresses = (data as AddressRow[] | null) ?? [];
  }

  return (
    <AccountAddressesView
      addresses={addresses}
      supabaseReady={supabaseReady}
      notice={notice}
      error={error}
    />
  );
}
