import type { Metadata } from "next";
import {
  AccountOverviewView,
  type OverviewOrder,
} from "@/components/account/AccountOverviewView";
import { getProfile, getSessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "My Account",
  robots: { index: false, follow: false },
};

export default async function AccountOverviewPage() {
  const user = await getSessionUser();
  const profile = user ? await getProfile(user.id) : null;

  let recentOrders: OverviewOrder[] = [];

  if (isSupabaseConfigured() && user) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("orders")
      .select("id, status, total_paise, created_at, order_items(name_snapshot, qty)")
      .eq("user_id", user.id)
      .neq("status", "pending_payment")
      .order("created_at", { ascending: false })
      .limit(3);
    recentOrders = (data as OverviewOrder[] | null) ?? [];
  }

  return (
    <AccountOverviewView
      phone={profile?.phone ?? user?.phone ?? null}
      email={profile?.email ?? user?.email ?? null}
      name={profile?.full_name ?? null}
      recentOrders={recentOrders}
    />
  );
}
