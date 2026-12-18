import Link from "next/link";
import { ArrowLeft, Download, ExternalLink } from "lucide-react";
import {
  OrderStatusChip,
  PaymentMethodLabel,
} from "@/components/account/OrderBadges";
import { formatINR } from "@/lib/format";
import { codFeePaiseOf } from "@/lib/shipping";
import { orderDisplayTitle } from "@/lib/orders/display";

export type OrderItemRow = {
  id: string;
  name_snapshot: string;
  sku_snapshot: string | null;
  qty: number;
  unit_price_paise: number;
};

export type OrderDetailRow = {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_method: string;
  subtotal_paise: number;
  discount_paise: number;
  prepaid_discount_paise: number;
  cod_fee_paise?: number | null;
  shipping_paise: number;
  total_paise: number;
  coupon_code: string | null;
  created_at: string;
  tracking_url: string | null;
  awb_code: string | null;
  courier_name: string | null;
  shipping_status: string | null;
  address_snapshot: {
    name?: string;
    phone?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
  } | null;
  order_items: OrderItemRow[] | null;
};

const card =
  "min-w-0 rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 sm:p-5";
const cardTitle = "text-sm font-bold uppercase tracking-wide text-primary";

function TotalRow({
  label,
  value,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-start justify-between gap-3 ${className ?? ""}`}>
      <dt className="min-w-0 text-on-surface-variant [overflow-wrap:anywhere]">
        {label}
      </dt>
      <dd className="price shrink-0 font-semibold">{value}</dd>
    </div>
  );
}

export function OrderDetailView({ order }: { order: OrderDetailRow }) {
  const address = order.address_snapshot;
  const items = order.order_items ?? [];
  const hasTracking = Boolean(
    order.tracking_url || order.awb_code || order.courier_name,
  );

  return (
    <div className="space-y-5 md:space-y-6">
      <div className="min-w-0">
        <Link
          href="/account/orders"
          className="-ml-1 inline-flex min-h-10 items-center gap-1 px-1 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to orders
        </Link>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-on-surface [overflow-wrap:anywhere] sm:text-2xl">
              {orderDisplayTitle(order.order_items)}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-on-surface-variant sm:gap-x-2">
              <span>
                Placed {new Date(order.created_at).toLocaleString("en-IN")}
              </span>
              <span aria-hidden className="hidden sm:inline">·</span>
              <OrderStatusChip status={order.status} />
            </p>
          </div>
          <a
            href={`/api/orders/${order.id}/invoice`}
            download
            className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/50 px-4 text-sm font-semibold text-primary transition hover:border-primary hover:bg-primary/5 sm:w-auto"
          >
            <Download className="size-4" aria-hidden />
            Download invoice
          </a>
        </div>
      </div>

      <section className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <div className={card}>
          <h3 className={cardTitle}>Payment</h3>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:gap-x-2">
            <PaymentMethodLabel method={order.payment_method} />
            <span aria-hidden className="hidden sm:inline">·</span>
            <span className="capitalize">
              {order.payment_status.replace(/_/g, " ")}
            </span>
          </p>
          <dl className="mt-4 space-y-1.5 text-sm">
            <TotalRow
              label="Subtotal"
              value={formatINR(order.subtotal_paise / 100)}
            />
            {order.discount_paise > 0 ? (
              <TotalRow
                label={`Discount${order.coupon_code ? ` (${order.coupon_code})` : ""}`}
                value={
                  <span className="text-secondary">
                    −{formatINR(order.discount_paise / 100)}
                  </span>
                }
              />
            ) : null}
            {order.prepaid_discount_paise > 0 ? (
              <TotalRow
                label="Prepaid discount"
                value={
                  <span className="text-secondary">
                    −{formatINR(order.prepaid_discount_paise / 100)}
                  </span>
                }
              />
            ) : null}
            <TotalRow
              label="Shipping"
              value={formatINR(order.shipping_paise / 100)}
            />
            {codFeePaiseOf(order) > 0 ? (
              <TotalRow
                label="COD handling fee"
                value={formatINR(codFeePaiseOf(order) / 100)}
              />
            ) : null}
            <div className="flex items-start justify-between gap-3 border-t border-outline-variant/20 pt-2">
              <dt className="font-semibold">Total</dt>
              <dd className="price shrink-0 font-bold">
                {formatINR(order.total_paise / 100)}
              </dd>
            </div>
          </dl>
        </div>

        <div className={card}>
          <h3 className={cardTitle}>Tracking</h3>
          {hasTracking ? (
            <>
              <dl className="mt-2 space-y-1.5 text-sm">
                {order.courier_name ? (
                  <div className="flex flex-wrap gap-x-1">
                    <dt className="text-on-surface-variant">Courier:</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">
                      {order.courier_name}
                    </dd>
                  </div>
                ) : null}
                {order.awb_code ? (
                  <div className="flex flex-wrap gap-x-1">
                    <dt className="text-on-surface-variant">AWB:</dt>
                    <dd className="min-w-0 font-mono text-[13px] break-all">
                      {order.awb_code}
                    </dd>
                  </div>
                ) : null}
                {order.shipping_status ? (
                  <div className="flex flex-wrap gap-x-1">
                    <dt className="text-on-surface-variant">Status:</dt>
                    <dd className="min-w-0 capitalize">
                      {order.shipping_status.replace(/_/g, " ")}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {order.tracking_url ? (
                <a
                  href={order.tracking_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white transition hover:bg-primary/90 sm:w-auto"
                >
                  Track shipment
                  <ExternalLink className="size-4" aria-hidden />
                </a>
              ) : null}
            </>
          ) : (
            <p className="mt-2 text-sm text-on-surface-variant">
              Tracking details will appear once your order ships.
            </p>
          )}
        </div>
      </section>

      <section className={card}>
        <h3 className={cardTitle}>Items</h3>
        <ul className="mt-2 divide-y divide-outline-variant/15">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-3 py-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  {item.name_snapshot}
                </p>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  Qty {item.qty} × {formatINR(item.unit_price_paise / 100)}
                </p>
                {item.sku_snapshot ? (
                  <p className="text-xs text-on-surface-variant break-all">
                    {item.sku_snapshot}
                  </p>
                ) : null}
              </div>
              <p className="price shrink-0 font-semibold">
                {formatINR((item.unit_price_paise * item.qty) / 100)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {address ? (
        <section className={card}>
          <h3 className={cardTitle}>Delivery address</h3>
          <div className="[overflow-wrap:anywhere]">
            <p className="mt-2 text-sm font-semibold">{address.name}</p>
            {address.phone ? (
              <p className="text-sm text-on-surface-variant">{address.phone}</p>
            ) : null}
            <p className="mt-1 text-sm text-on-surface-variant">
              {[address.line1, address.line2].filter(Boolean).join(", ")}
              <br />
              {[address.city, address.state, address.pincode]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
        </section>
      ) : null}
    </div>
  );
}
