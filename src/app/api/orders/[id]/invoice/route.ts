import { NextResponse } from "next/server";
import { getCustomerSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import {
  INVOICE_ORDER_SELECT,
  invoicePdfResponse,
  type InvoiceOrderRow,
} from "@/lib/invoice/order-invoice";

/** Invoice PDF for one of the signed-in customer's own orders. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Invoices are unavailable." }, { status: 503 });
  }

  const user = await getCustomerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select(INVOICE_ORDER_SELECT)
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  const order = data as InvoiceOrderRow | null;
  // Unpaid online attempts are not orders, so they get no invoice either.
  if (!order || order.status === "pending_payment" || order.status === "cancelled") {
    return NextResponse.json({ error: "Invoice not available." }, { status: 404 });
  }

  return invoicePdfResponse(order);
}
