import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  OrderDetailView,
  type OrderDetailRow,
} from "@/components/account/OrderDetailView";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Order detail",
  robots: { index: false, follow: false },
};

export default async function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser(`/login?next=/account/orders/${id}`);

  if (!isSupabaseConfigured()) {
    notFound();
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select(
      "id, order_number, status, payment_status, payment_method, subtotal_paise, discount_paise, prepaid_discount_paise, shipping_paise, total_paise, coupon_code, created_at, tracking_url, awb_code, courier_name, shipping_status, address_snapshot, order_items(id, name_snapshot, sku_snapshot, qty, unit_price_paise)",
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  const order = data as OrderDetailRow | null;
  if (!order) notFound();

  return <OrderDetailView order={order} />;
}
