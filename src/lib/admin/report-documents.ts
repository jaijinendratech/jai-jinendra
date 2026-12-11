import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/admin/status";
import {
  formatRangeLabel,
  formatReportDate,
  type ItemSalesReport,
  type OrderSummary,
  type ReportOrder,
  type ReportRange,
} from "@/lib/admin/reports";
import {
  formatReportNumber as num,
  formatReportRs as rs,
  type ReportDocument,
} from "@/lib/reports/report-pdf";
import type { OrderStatus, PaymentStatus } from "@/types/database";

const SELLER = "Jai Jinendra";

function pct(part: number, whole: number) {
  return whole ? `${((part / whole) * 100).toFixed(1)}%` : "0.0%";
}

function shortDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

function orderTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Kolkata",
  })
    .replace(",", "");
}

const statusLabel = (s: OrderStatus) => ORDER_STATUS_LABELS[s] ?? s;
const paymentLabel = (s: PaymentStatus) => PAYMENT_STATUS_LABELS[s] ?? s;

export function buildOrderSummaryDocument(
  range: ReportRange,
  summary: OrderSummary,
  orders: ReportOrder[],
  generatedAt = new Date(),
): ReportDocument {
  const placed = orders.filter((o) => o.status !== "pending_payment");
  // Busy ranges: list only days that had orders so the table stays readable.
  const days = range.days > 31 ? summary.byDay.filter((d) => d.orders > 0) : summary.byDay;

  return {
    title: "Order Summary Report",
    rangeLabel: formatRangeLabel(range),
    generatedAt,
    sellerName: SELLER,
    blocks: [
      {
        type: "kpis",
        items: [
          { label: "Net sales", value: rs(summary.netSalesPaise), hint: "Paid + COD, excl. cancelled" },
          { label: "Orders placed", value: num(summary.ordersPlaced), hint: `${num(summary.salesOrders)} paid` },
          { label: "Avg order value", value: rs(summary.avgOrderValuePaise) },
          { label: "Items sold", value: num(summary.itemsSold), hint: "Units in paid + COD orders" },
          { label: "In progress", value: num(summary.inProgress), hint: "Confirmed to dispatched" },
          { label: "Delivered", value: num(summary.delivered) },
          { label: "Cancelled", value: num(summary.cancelled), hint: `${num(summary.refunded)} refunded` },
          { label: "Customers", value: num(summary.uniqueCustomers), hint: `${num(summary.abandoned)} abandoned checkouts` },
        ],
      },
      { type: "heading", text: "Sales breakdown", note: "Totals of paid and cash-on-delivery orders that were not cancelled." },
      {
        type: "table",
        columns: [
          { header: "Component", width: 3 },
          { header: "Amount", width: 2, align: "right" },
        ],
        rows: [
          ["Items value (subtotal)", rs(summary.grossItemsPaise)],
          ["Coupon discounts", summary.discountPaise ? `- ${rs(summary.discountPaise)}` : rs(0)],
          ["Shipping collected", rs(summary.shippingPaise)],
        ],
        footer: ["Net sales", rs(summary.netSalesPaise)],
      },
      { type: "heading", text: "Orders by status" },
      {
        type: "table",
        columns: [
          { header: "Status", width: 3 },
          { header: "Orders", width: 1.2, align: "right" },
          { header: "Share", width: 1.2, align: "right" },
          { header: "Order value", width: 2, align: "right" },
        ],
        rows: summary.byStatus.map((s) => [
          statusLabel(s.status),
          num(s.count),
          pct(s.count, summary.ordersPlaced),
          rs(s.totalPaise),
        ]),
        footer: summary.byStatus.length
          ? [
              "Total",
              num(summary.ordersPlaced),
              "100%",
              rs(summary.byStatus.reduce((t, s) => t + s.totalPaise, 0)),
            ]
          : undefined,
        emptyText: "No orders in this period.",
      },
      {
        type: "heading",
        text: "Day-wise summary",
        note: range.days > 31 ? "Days without orders are omitted." : undefined,
      },
      {
        type: "table",
        columns: [
          { header: "Date", width: 2 },
          { header: "Orders", width: 1.2, align: "right" },
          { header: "Sales orders", width: 1.4, align: "right" },
          { header: "Items sold", width: 1.3, align: "right" },
          { header: "Net sales", width: 2, align: "right" },
        ],
        rows: days.map((d) => [
          formatReportDate(d.date),
          num(d.orders),
          num(d.salesOrders),
          num(d.itemsSold),
          rs(d.netSalesPaise),
        ]),
        footer: [
          "Total",
          num(summary.ordersPlaced),
          num(summary.salesOrders),
          num(summary.itemsSold),
          rs(summary.netSalesPaise),
        ],
        emptyText: "No orders in this period.",
      },
      { type: "heading", text: "Order register", note: "Every order placed in the period, oldest first." },
      {
        type: "table",
        columns: [
          { header: "Date / time", width: 1.75 },
          { header: "Order no.", width: 2.25 },
          { header: "Customer", width: 2.1 },
          { header: "City", width: 1.3 },
          { header: "Items", width: 0.8, align: "right" },
          { header: "Status", width: 1.5 },
          { header: "Payment", width: 1.1 },
          { header: "Total", width: 1.6, align: "right" },
        ],
        rows: placed.map((o) => [
          orderTime(o.created_at),
          o.order_number,
          o.address_snapshot?.name?.trim() || "-",
          o.address_snapshot?.city?.trim() || "-",
          num(o.order_items.reduce((n, i) => n + i.qty, 0)),
          statusLabel(o.status),
          paymentLabel(o.payment_status),
          rs(o.total_paise),
        ]),
        footer: placed.length
          ? [
              `${num(placed.length)} orders`,
              "",
              "",
              "",
              num(placed.reduce((n, o) => n + o.order_items.reduce((m, i) => m + i.qty, 0), 0)),
              "",
              "",
              rs(placed.reduce((t, o) => t + o.total_paise, 0)),
            ]
          : undefined,
        emptyText: "No orders in this period.",
      },
      {
        type: "note",
        text: `Net sales count paid and cash-on-delivery orders that are not cancelled (COD cash is collected on delivery); the register total also includes cancelled and unpaid orders. Abandoned online checkouts (${num(summary.abandoned)}) are excluded. All times are India Standard Time.`,
      },
    ],
  };
}

export function buildItemSalesDocument(
  report: ItemSalesReport,
  generatedAt = new Date(),
): ReportDocument {
  const { range, totals } = report;
  const base: Pick<ReportDocument, "rangeLabel" | "generatedAt" | "sellerName"> = {
    rangeLabel: formatRangeLabel(range),
    generatedAt,
    sellerName: SELLER,
  };
  const footnote = {
    type: "note" as const,
    text: "Includes paid and cash-on-delivery orders that were not cancelled. Amounts are item values at the price charged, before coupon discounts and shipping. All times are India Standard Time.",
  };

  if (!report.product) {
    return {
      ...base,
      title: "Item-wise Sales Report",
      subtitle: "All items",
      blocks: [
        {
          type: "kpis",
          items: [
            { label: "Item sales", value: rs(totals.revenuePaise) },
            { label: "Units sold", value: num(totals.qty) },
            { label: "Orders", value: num(totals.orders) },
            { label: "Products sold", value: num(report.products.length), hint: "Distinct items" },
          ],
        },
        { type: "heading", text: "Sales by item", note: "Ranked by sales value." },
        {
          type: "table",
          columns: [
            { header: "#", width: 0.5, align: "right" },
            { header: "Item", width: 4 },
            { header: "Units", width: 1, align: "right" },
            { header: "Orders", width: 1, align: "right" },
            { header: "Sales", width: 1.7, align: "right" },
            { header: "Share", width: 1, align: "right" },
          ],
          rows: report.products.map((p, i) => [
            String(i + 1),
            p.productName,
            num(p.qty),
            num(p.orders),
            rs(p.revenuePaise),
            pct(p.revenuePaise, totals.revenuePaise),
          ]),
          footer: report.products.length
            ? ["", "Total", num(totals.qty), num(totals.orders), rs(totals.revenuePaise), "100%"]
            : undefined,
          emptyText: "No items sold in this period.",
        },
        footnote,
      ],
    };
  }

  const peak = report.byDay.reduce<(typeof report.byDay)[number] | null>(
    (best, d) => (!best || d.qty > best.qty ? d : best),
    null,
  );

  return {
    ...base,
    title: "Item-wise Sales Report",
    subtitle: report.product.name,
    blocks: [
      {
        type: "kpis",
        items: [
          { label: "Units sold", value: num(totals.qty) },
          { label: "Sales", value: rs(totals.revenuePaise) },
          { label: "Orders", value: num(totals.orders) },
          { label: "Avg price / unit", value: rs(totals.avgPricePaise) },
          {
            label: "Avg units / day",
            value: (totals.qty / Math.max(range.days, 1)).toFixed(1),
            hint: `Over ${num(range.days)} days`,
          },
          { label: "Days with sales", value: num(totals.activeDays), hint: `of ${num(range.days)}` },
          {
            label: "Best day",
            value: peak ? shortDate(peak.date) : "-",
            hint: peak ? `${num(peak.qty)} units` : undefined,
          },
          {
            label: "Units / order",
            value: totals.orders ? (totals.qty / totals.orders).toFixed(1) : "0",
          },
        ],
      },
      { type: "heading", text: "By pack size / variant" },
      {
        type: "table",
        columns: [
          { header: "Variant", width: 2.2 },
          { header: "SKU", width: 3 },
          { header: "Units", width: 1, align: "right" },
          { header: "Orders", width: 1, align: "right" },
          { header: "Avg price", width: 1.5, align: "right" },
          { header: "Sales", width: 1.7, align: "right" },
        ],
        rows: report.variants.map((v) => [
          v.variant,
          v.sku ?? "-",
          num(v.qty),
          num(v.orders),
          rs(v.avgPricePaise),
          rs(v.revenuePaise),
        ]),
        footer: report.variants.length
          ? ["Total", "", num(totals.qty), num(totals.orders), rs(totals.avgPricePaise), rs(totals.revenuePaise)]
          : undefined,
        emptyText: "This item had no sales in this period.",
      },
      { type: "heading", text: "Day-wise sales", note: "Only days with sales are listed." },
      {
        type: "table",
        columns: [
          { header: "Date", width: 2 },
          { header: "Units", width: 1, align: "right" },
          { header: "Orders", width: 1, align: "right" },
          { header: "Sales", width: 1.7, align: "right" },
        ],
        rows: report.byDay.map((d) => [formatReportDate(d.date), num(d.qty), num(d.orders), rs(d.revenuePaise)]),
        footer: report.byDay.length
          ? ["Total", num(totals.qty), num(totals.orders), rs(totals.revenuePaise)]
          : undefined,
        emptyText: "This item had no sales in this period.",
      },
      { type: "heading", text: "Orders containing this item" },
      {
        type: "table",
        columns: [
          { header: "Date / time", width: 1.8 },
          { header: "Order no.", width: 2.3 },
          { header: "Customer", width: 2.2 },
          { header: "City", width: 1.4 },
          { header: "Variant", width: 1.3 },
          { header: "Qty", width: 0.7, align: "right" },
          { header: "Amount", width: 1.6, align: "right" },
        ],
        rows: report.lines.map((l) => [
          orderTime(l.createdAt),
          l.orderNumber,
          l.customer,
          l.city || "-",
          l.variant,
          num(l.qty),
          rs(l.amountPaise),
        ]),
        footer: report.lines.length
          ? ["Total", "", "", "", "", num(totals.qty), rs(totals.revenuePaise)]
          : undefined,
        emptyText: "This item had no sales in this period.",
      },
      footnote,
    ],
  };
}

/** Safe file name fragment. */
export function reportFileSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

