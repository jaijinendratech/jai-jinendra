import type { Metadata } from "next";
import Link from "next/link";
import {
  OrderHistoryList,
  type OrderHistoryRow,
} from "@/components/account/OrderHistoryList";
import { getSessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Order History",
  robots: { index: false, follow: false },
};

export default async function AccountOrdersPage() {
  const user = await getSessionUser();
  let orders: OrderHistoryRow[] = [];

  if (isSupabaseConfigured() && user) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("orders")
      .select(
        "id, status, payment_method, total_paise, created_at, order_items(name_snapshot, qty)",
      )
      .eq("user_id", user.id)
      // Unpaid online attempts are not orders.
      .neq("status", "pending_payment")
      .order("created_at", { ascending: false });
    orders = (data as OrderHistoryRow[] | null) ?? [];
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold text-on-surface sm:text-2xl">
          Orders
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">
          Your complete order history.
        </p>
      </div>

      {orders.length === 0 ? (
        <p className="text-sm text-on-surface-variant">
          No orders yet.{" "}
          <Link href="/catalogue" className="text-primary hover:underline">
            Start shopping
          </Link>
        </p>
      ) : (
        <OrderHistoryList orders={orders} />
      )}
    </div>
  );
}
