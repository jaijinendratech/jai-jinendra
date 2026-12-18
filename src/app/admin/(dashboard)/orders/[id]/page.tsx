import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatINR } from "@/lib/format";
import { getAdminOrderById, getIntegrationStatus } from "@/lib/admin/queries";
import {
  updateOrderPaymentStatusAction,
  updateOrderShippingAction,
  updateOrderStatusAction,
} from "@/lib/admin/actions";
import {
  AdminCard,
  AdminFieldGrid,
  AdminPageHeader,
  StatusBadge,
  adminFieldFullClassName,
  fieldClassName,
  labelClassName,
} from "@/components/admin/ui";
import { AdminFormSubmitButton } from "@/components/admin/AdminIconButton";
import { CreateShipmentForm } from "@/components/admin/CreateShipmentForm";
import { ReadyToShipForm } from "@/components/admin/ReadyToShipForm";
import { isShippableOrder } from "@/lib/orders/shipment-queue";
import { AdminStatusSelect } from "@/components/admin/AdminStatusSelect";
import { orderStatusOptions } from "@/lib/admin/order-rules";
import {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
} from "@/lib/admin/status";
import type { OrderStatus, PaymentStatus } from "@/types/database";

export const metadata: Metadata = {
  title: "Admin · Order detail",
  robots: { index: false, follow: false },
};

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const order = await getAdminOrderById(id);
  if (!order) notFound();
  const { supabase, shiprocket } = getIntegrationStatus();
  const integrations = { shiprocket };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <AdminPageHeader
        title={order.orderNumber}
        description={`Placed ${new Date(order.placedAt).toLocaleString("en-IN")}`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {order.status !== "pending_payment" ? (
              // Plain link: the route streams a PDF download, no client JS needed.
              <a
                href={`/api/admin/orders/${order.dbId}/invoice`}
                download
                className="inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90"
              >
                Download invoice
              </a>
            ) : null}
            <Link href="/admin/orders" className="text-sm font-semibold text-primary hover:underline">
              Back to orders
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {supabase ? (
          <>
            <AdminStatusSelect
              action={updateOrderStatusAction}
              fields={{ orderId: order.dbId }}
              value={order.status}
              kind="order"
              // Cancelled is final (stock returned, payment refunded).
              disabled={order.status === "cancelled"}
              options={orderStatusOptions(order.status).map((s) => ({
                value: s,
                label: ORDER_STATUS_LABELS[s],
              }))}
            />
            <AdminStatusSelect
              action={updateOrderPaymentStatusAction}
              fields={{ orderId: order.dbId }}
              value={order.paymentStatus}
              kind="payment"
              options={PAYMENT_STATUSES.map((s) => ({
                value: s,
                label: PAYMENT_STATUS_LABELS[s],
              }))}
            />
          </>
        ) : (
          <>
            <StatusBadge
              kind="order"
              value={order.status}
              label={ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}
            />
            <StatusBadge
              kind="payment"
              value={order.paymentStatus}
              label={
                PAYMENT_STATUS_LABELS[order.paymentStatus as PaymentStatus] ??
                order.paymentStatus
              }
            />
          </>
        )}
      </div>

      <AdminCard title="Customer & shipping address">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-on-surface-variant">Name</dt>
            <dd className="font-semibold">{order.customer}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">Phone</dt>
            <dd className="font-semibold">{order.phone || order.address.phone || ", "}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">Email</dt>
            <dd className="font-semibold">{order.email || ", "}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">Pincode</dt>
            <dd className="font-semibold">{order.address.pincode || ", "}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-on-surface-variant">Address line 1</dt>
            <dd className="font-semibold">{order.address.line1 || ", "}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-on-surface-variant">Address line 2</dt>
            <dd className="font-semibold">{order.address.line2 || ", "}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">City</dt>
            <dd className="font-semibold">{order.address.city || order.city || ", "}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">State</dt>
            <dd className="font-semibold">{order.address.state || ", "}</dd>
          </div>
        </dl>
        {order.notes ? (
          <p className="mt-4 rounded-lg bg-surface-container-low p-3 text-sm text-on-surface-variant">
            Notes: {order.notes}
          </p>
        ) : null}
      </AdminCard>

      <AdminCard title="Payment (non-secret IDs)">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-on-surface-variant">Method</dt>
            <dd className="font-semibold capitalize">{order.paymentMethod}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">Razorpay order</dt>
            <dd className="break-all font-mono text-xs">{order.razorpayOrderId || ", "}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">Razorpay payment</dt>
            <dd className="break-all font-mono text-xs">{order.razorpayPaymentId || ", "}</dd>
          </div>
        </dl>
      </AdminCard>

      <AdminCard title="Line items">
        <ul className="divide-y divide-outline-variant/15">
          {order.items.map((item) => (
            <li key={`${item.name}-${item.sku ?? ""}`} className="flex justify-between py-3 text-sm">
              <span>
                {item.name}{" "}
                <span className="text-on-surface-variant">× {item.qty}</span>
                {item.sku ? (
                  <span className="ml-2 text-[11px] text-outline">{item.sku}</span>
                ) : null}
              </span>
              <span className="price font-semibold">
                {formatINR(item.unitPrice * item.qty)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 border-t border-outline-variant/20 pt-4 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="price">{formatINR(order.subtotal)}</span>
          </div>
          {order.discount > 0 ? (
            <div className="flex justify-between text-secondary">
              <span>
                Coupon discount
                {order.couponCode ? ` (${order.couponCode})` : ""}
              </span>
              <span className="price">−{formatINR(order.discount)}</span>
            </div>
          ) : null}
          {order.prepaidDiscount > 0 ? (
            <div className="flex justify-between text-secondary">
              <span>Prepaid discount</span>
              <span className="price">−{formatINR(order.prepaidDiscount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span>Shipping</span>
            <span className="price">{formatINR(order.shipping)}</span>
          </div>
          {order.codFee > 0 ? (
            <div className="flex justify-between">
              <span>COD handling fee</span>
              <span className="price">{formatINR(order.codFee)}</span>
            </div>
          ) : null}
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span className="price text-lg text-primary">{formatINR(order.total)}</span>
          </div>
        </div>
      </AdminCard>

      {supabase ? (
        <AdminCard title="Shipping">
            {integrations.shiprocket &&
            !order.shipmentId &&
            !order.awbCode &&
            isShippableOrder({
              status: order.status,
              payment_status: order.paymentStatus,
              payment_method: order.paymentMethod,
            }) ? (
              <div className="mb-6">
                {order.shippingError ? (
                  <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Automatic shipment failed: {order.shippingError}
                  </p>
                ) : order.shippingStatus === "creating" ? (
                  <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    A shipment attempt started but has not finished. If this
                    persists for more than a minute, reset and retry below.
                  </p>
                ) : (
                  <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    This order is not in Shiprocket yet.
                  </p>
                )}
                <p className="mb-3 text-xs text-on-surface-variant">
                  A Shiprocket order is created automatically once the order is
                  paid. If it failed, fix the cause (for example recharge the
                  Shiprocket wallet) and retry here.
                </p>
                <CreateShipmentForm
                  orderId={order.dbId}
                  stuck={order.shippingStatus === "creating"}
                  label={order.shippingError ? "Retry Shiprocket shipment" : "Create Shiprocket shipment"}
                />
              </div>
            ) : null}
            {integrations.shiprocket &&
            (order.status === "confirmed" ||
              order.status === "cod_confirmed" ||
              order.status === "ready_to_ship") ? (
              <div className="mb-6 rounded-lg border border-outline-variant/30 bg-surface-container-low p-4">
                <p className="text-sm font-semibold text-on-surface">
                  Ready to ship
                </p>
                {order.status === "ready_to_ship" && order.pickupScheduledAt ? (
                  <div className="mt-2 space-y-1 text-xs text-on-surface-variant">
                    <p>
                      Pickup requested from Shiprocket for{" "}
                      <strong>
                        {new Date(order.pickupScheduledAt).toLocaleString("en-IN")}
                      </strong>
                      {order.pickupToken ? ` (${order.pickupToken})` : ""}. The
                      order moves to Dispatched automatically once the courier
                      collects it.
                    </p>
                    <p className="flex flex-wrap gap-4 pt-1">
                      {order.labelUrl ? (
                        <a
                          href={order.labelUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-primary hover:underline"
                        >
                          Download shipping label
                        </a>
                      ) : null}
                      {order.manifestUrl ? (
                        <a
                          href={order.manifestUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-primary hover:underline"
                        >
                          Download manifest
                        </a>
                      ) : null}
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="mb-3 mt-1 text-xs text-on-surface-variant">
                      Once the parcel is packed, click below. This assigns the
                      courier (AWB) if needed and asks Shiprocket to collect it
                      from your pickup location.
                    </p>
                    {order.pickupError ? (
                      <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        Pickup request failed: {order.pickupError}
                      </p>
                    ) : null}
                    <ReadyToShipForm
                      orderId={order.dbId}
                      retry={Boolean(order.pickupError)}
                    />
                  </>
                )}
              </div>
            ) : null}
            {!integrations.shiprocket ? (
              <p className="mb-4 text-xs text-amber-800">
                Shiprocket env not set, enter courier/AWB manually below.
              </p>
            ) : order.shipmentId || order.awbCode ? (
              <p className="mb-4 text-xs text-on-surface-variant">
                Shipment linked. Edit fields below if you need to correct tracking
                details.
              </p>
            ) : null}
            <form action={updateOrderShippingAction}>
              <AdminFieldGrid>
                <input type="hidden" name="orderId" value={order.dbId} />
                <label className={labelClassName()}>
                  Courier
                  <input
                    name="courierName"
                    defaultValue={order.courierName ?? ""}
                    className={fieldClassName()}
                  />
                </label>
                <label className={labelClassName()}>
                  AWB / tracking code
                  <input name="awbCode" defaultValue={order.awbCode ?? ""} className={fieldClassName()} />
                </label>
                <label className={labelClassName()}>
                  Shipment ID
                  <input
                    name="shipmentId"
                    defaultValue={order.shipmentId ?? ""}
                    className={fieldClassName()}
                  />
                </label>
                <label className={labelClassName()}>
                  Shipping status
                  <input
                    name="shippingStatus"
                    defaultValue={order.shippingStatus ?? ""}
                    className={fieldClassName()}
                  />
                </label>
                <label className={`${labelClassName()} ${adminFieldFullClassName()}`}>
                  Tracking URL
                  <input
                    name="trackingUrl"
                    defaultValue={order.trackingUrl ?? ""}
                    className={fieldClassName()}
                  />
                </label>
                <div className={adminFieldFullClassName()}>
                  <AdminFormSubmitButton
                    label="Save shipping"
                    pendingLabel="Saving…"
                    icon="save"
                    variant="primary"
                  />
                </div>
              </AdminFieldGrid>
            </form>
          </AdminCard>
      ) : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Connect Supabase to update order status and shipping fields.
        </p>
      )}
    </div>
  );
}
