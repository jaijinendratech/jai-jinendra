import { NextResponse } from "next/server";
import { z } from "zod";
import { assertAdminApiAccess } from "@/lib/admin-api-auth";
import { isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  INVOICE_ORDER_SELECT,
  invoicePdfResponse,
  type InvoiceOrderRow,
} from "@/lib/invoice/order-invoice";

/** Invoice PDF for any order, for admins (order id is the row uuid). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await assertAdminApiAccess())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Invoices are unavailable." }, { status: 503 });
  }

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid order id." }, { status: 400 });
  }

  const { data } = await createAdminClient()
    .from("orders")
    .select(INVOICE_ORDER_SELECT)
    .eq("id", id)
    .maybeSingle();

  const order = data as InvoiceOrderRow | null;
  // An unpaid online attempt never became an order, so there is nothing to invoice.
  if (!order || order.status === "pending_payment") {
    return NextResponse.json({ error: "Invoice not available for this order." }, { status: 404 });
  }

  return invoicePdfResponse(order);
}
