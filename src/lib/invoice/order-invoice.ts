import { readFile } from "node:fs/promises";
import path from "node:path";
import { generateInvoicePdf, type InvoiceData } from "@/lib/invoice/generate";
import { invoiceSeller } from "@/lib/invoice/seller";
import { codFeePaiseOf } from "@/lib/shipping";

/**
 * Columns needed to build an invoice. `*` (not a column list) so the select
 * keeps working on a database where migration 021 (invoice_number) has not
 * been applied yet.
 */
export const INVOICE_ORDER_SELECT =
  "*, order_items(name_snapshot, sku_snapshot, qty, unit_price_paise)";

export type InvoiceOrderRow = {
  order_number: string;
  /** JJW-MMYY-XXXX, assigned when the order was paid (migration 021). Null for older orders. */
  invoice_number?: string | null;
  created_at: string;
  status: string;
  payment_method: string;
  payment_status: string;
  subtotal_paise: number;
  discount_paise: number;
  prepaid_discount_paise: number;
  /** Migration 023; absent on older databases, then derived from the totals. */
  cod_fee_paise?: number | null;
  shipping_paise: number;
  total_paise: number;
  coupon_code: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  address_snapshot: Record<string, string | undefined> | null;
  order_items: {
    name_snapshot: string;
    sku_snapshot: string | null;
    qty: number;
    unit_price_paise: number;
  }[];
};

const PAYMENT_LABELS: Record<string, string> = {
  cod: "Cash on delivery",
  razorpay: "Online (Razorpay)",
};

/** New orders carry JJW-MMYY-XXXX; orders paid before it existed keep INV-<order number>. */
export function invoiceNumberFor(order: Pick<InvoiceOrderRow, "order_number" | "invoice_number">) {
  return order.invoice_number?.trim() || `INV-${order.order_number}`;
}

export function buildInvoiceData(order: InvoiceOrderRow): InvoiceData {
  const addr = order.address_snapshot ?? {};
  return {
    invoiceNumber: invoiceNumberFor(order),
    orderNumber: order.order_number,
    orderDate: new Date(order.created_at).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }),
    paymentMethod: PAYMENT_LABELS[order.payment_method] ?? order.payment_method,
    paymentStatus:
      order.payment_status === "paid"
        ? "Paid"
        : order.payment_method === "cod"
          ? "Pay on delivery"
          : order.payment_status.charAt(0).toUpperCase() +
            order.payment_status.slice(1),
    customer: {
      name: addr.name ?? "Customer",
      phone: order.customer_phone ?? addr.phone ?? "",
      email: order.customer_email ?? addr.email ?? "",
      addressLines: [
        [addr.line1, addr.line2].filter(Boolean).join(", "),
        [addr.city, addr.state].filter(Boolean).join(", ") +
          (addr.pincode ? ` - ${addr.pincode}` : ""),
      ].filter((line) => line.trim()),
    },
    items: (order.order_items ?? []).map((item) => ({
      name: item.name_snapshot,
      sku: item.sku_snapshot,
      qty: item.qty,
      unitPaise: item.unit_price_paise,
    })),
    subtotalPaise: order.subtotal_paise,
    couponCode: order.coupon_code,
    discountPaise: order.discount_paise ?? 0,
    prepaidDiscountPaise: order.prepaid_discount_paise ?? 0,
    shippingPaise: order.shipping_paise,
    codFeePaise: codFeePaiseOf(order),
    totalPaise: order.total_paise,
    seller: invoiceSeller,
  };
}

/** Renders the invoice PDF and wraps it in a download response. */
export async function invoicePdfResponse(order: InvoiceOrderRow): Promise<Response> {
  let logo: Uint8Array | null = null;
  try {
    logo = await readFile(
      path.join(process.cwd(), "public", "brand", "logo-namkeens.png"),
    );
  } catch {
    // Invoice still renders, just without the logo.
  }

  const pdf = await generateInvoicePdf(buildInvoiceData(order), logo);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Invoice-${invoiceNumberFor(order)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
