import type { Metadata } from "next";
import { Suspense } from "react";
import { getAdminOrders, getIntegrationStatus } from "@/lib/admin/queries";
import {
  getOrderReport,
  getReportProducts,
  istToday,
  parseReportRange,
} from "@/lib/admin/reports";
import { formatINR } from "@/lib/format";
import { AdminPageHeader, KpiCard } from "@/components/admin/ui";
import { SyncShipmentsButton } from "@/components/admin/SyncShipmentsButton";
import { OrdersFilters } from "./OrdersFilters";
import { OrdersReportPanel } from "./OrdersReportPanel";
import { OrdersTable } from "./OrdersTable";

export const metadata: Metadata = {
  title: "Admin · Orders",
  robots: { index: false, follow: false },
};

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    payment?: string;
    page?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const params = await searchParams;
  const { supabase } = getIntegrationStatus();
  const range = parseReportRange({ from: params.from, to: params.to });
  const [{ orders, total, page, pageSize }, report, products] = await Promise.all([
    getAdminOrders({
      q: params.q,
      status: params.status,
      payment: params.payment,
      page: Number(params.page) || 1,
    }),
    supabase ? getOrderReport(range).catch(() => null) : Promise.resolve(null),
    supabase ? getReportProducts() : Promise.resolve([]),
  ]);
  const s = report?.summary;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Orders"
        description="Follow every order from kitchen to doorstep."
        actions={<SyncShipmentsButton />}
      />

      <Suspense fallback={null}>
        <OrdersReportPanel
          from={range.from}
          to={range.to}
          today={istToday()}
          products={products}
        />
      </Suspense>

      {s ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Net sales"
            value={formatINR(s.netSalesPaise / 100)}
            hint={`${s.salesOrders} paid + COD orders`}
          />
          <KpiCard
            label="Orders placed"
            value={String(s.ordersPlaced)}
            hint={`${s.abandoned} abandoned checkouts`}
          />
          <KpiCard label="Avg order value" value={formatINR(s.avgOrderValuePaise / 100)} />
          <KpiCard label="Items sold" value={String(s.itemsSold)} hint="Units in paid + COD orders" />
          <KpiCard label="In progress" value={String(s.inProgress)} hint="Confirmed to dispatched" />
          <KpiCard label="Delivered" value={String(s.delivered)} />
          <KpiCard
            label="Cancelled"
            value={String(s.cancelled)}
            hint={`${s.refunded} refunded`}
          />
          <KpiCard
            label="Discounts given"
            value={formatINR(s.discountPaise / 100)}
            hint={`Shipping collected ${formatINR(s.shippingPaise / 100)}`}
          />
        </div>
      ) : supabase ? (
        <p className="text-sm text-error">Could not load order stats for this period.</p>
      ) : null}

      <OrdersFilters
        q={params.q ?? ""}
        status={params.status ?? "all"}
        payment={params.payment ?? "all"}
      />

      <OrdersTable
        orders={orders}
        supabase={supabase}
        page={page}
        pageSize={pageSize}
        total={total}
      />
    </div>
  );
}
