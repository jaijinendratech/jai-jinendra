import Link from "next/link";
import { ChevronRight, Download } from "lucide-react";
import {
  OrderStatusChip,
  PaymentMethodLabel,
} from "@/components/account/OrderBadges";
import { formatINR } from "@/lib/format";
import { orderDisplayTitle } from "@/lib/orders/display";

export type OrderHistoryRow = {
  id: string;
  status: string;
  order_items: { name_snapshot: string; qty: number }[];
  payment_method: string;
  total_paise: number;
  created_at: string;
};

/**
 * Phones: each order is a stacked card (title + price, meta, then actions).
 * sm+: one row per order with the invoice button on the right.
 */
export function OrderHistoryList({ orders }: { orders: OrderHistoryRow[] }) {
  return (
    <ul className="divide-y divide-outline-variant/20 rounded-xl border border-outline-variant/30 bg-surface-container-lowest">
      {orders.map((order) => (
        <li
          key={order.id}
          className="flex flex-col gap-3 px-4 py-4 text-sm transition hover:bg-surface-container-low/60 sm:flex-row sm:items-center sm:px-5"
        >
          <Link
            href={`/account/orders/${order.id}`}
            className="group flex min-w-0 flex-1 items-start justify-between gap-3"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-primary [overflow-wrap:anywhere] group-hover:underline">
                {orderDisplayTitle(order.order_items)}
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-on-surface-variant sm:gap-x-2">
                <span>
                  {new Date(order.created_at).toLocaleDateString("en-IN")}
                </span>
                <span aria-hidden className="hidden sm:inline">·</span>
                <OrderStatusChip status={order.status} />
                <span aria-hidden className="hidden sm:inline">·</span>
                <PaymentMethodLabel method={order.payment_method} />
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <span className="price font-bold">
                {formatINR(order.total_paise / 100)}
              </span>
              <ChevronRight
                className="size-4 text-on-surface-variant sm:hidden"
                aria-hidden
              />
            </span>
          </Link>
          <a
            href={`/api/orders/${order.id}/invoice`}
            download
            aria-label="Download invoice"
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-outline-variant/50 px-3 text-xs font-semibold text-primary transition hover:border-primary hover:bg-primary/5 sm:self-auto"
          >
            <Download className="size-3.5" aria-hidden />
            Invoice
          </a>
        </li>
      ))}
    </ul>
  );
}
