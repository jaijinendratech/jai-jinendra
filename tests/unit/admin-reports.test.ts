import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import {
  buildItemSalesReport,
  parseReportRange,
  summarizeOrders,
  type ItemSalesLine,
  type ReportOrder,
} from "@/lib/admin/reports";
import {
  buildItemSalesDocument,
  buildOrderSummaryDocument,
  reportFileSlug,
} from "@/lib/admin/report-documents";
import { formatReportRs, generateReportPdf } from "@/lib/reports/report-pdf";

const NOW = new Date("2026-12-10T06:00:00Z"); // 11:30 IST

function order(partial: Partial<ReportOrder> & { created_at: string }): ReportOrder {
  return {
    id: partial.id ?? crypto.randomUUID(),
    order_number: partial.order_number ?? "JJ-TEST",
    status: "confirmed",
    payment_status: "paid",
    payment_method: "razorpay",
    subtotal_paise: 50000,
    discount_paise: 0,
    shipping_paise: 0,
    total_paise: 50000,
    coupon_code: null,
    address_snapshot: { name: "Asha", city: "Kota" },
    order_items: [
      { variant_id: "v1", name_snapshot: "Bhujia · 250 GM", sku_snapshot: "B-250", qty: 2, unit_price_paise: 25000 },
    ],
    ...partial,
  };
}

describe("parseReportRange", () => {
  it("defaults to the last 30 days ending today in India time", () => {
    const r = parseReportRange({}, NOW);
    expect(r.to).toBe("2026-12-10");
    expect(r.from).toBe("2026-11-11");
    expect(r.days).toBe(30);
    expect(r.startIso).toBe("2026-11-11T00:00:00+05:30");
    expect(r.endIso).toBe("2026-12-11T00:00:00+05:30");
  });

  it("swaps reversed dates, rejects junk and clamps the future", () => {
    expect(parseReportRange({ from: "2026-12-05", to: "2026-12-01" }, NOW)).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-05",
      days: 5,
    });
    expect(parseReportRange({ from: "2026-02-30", to: "nope" }, NOW).to).toBe("2026-12-10");
    expect(parseReportRange({ from: "2026-12-01", to: "2027-01-01" }, NOW).to).toBe("2026-12-10");
  });

  it("caps ranges at one year", () => {
    const r = parseReportRange({ from: "2020-01-01", to: "2026-12-10" }, NOW);
    expect(r.days).toBe(366);
    expect(r.from).toBe("2025-12-10");
  });

  it("uses IST day boundaries (00:00 IST = 18:30 UTC the day before)", () => {
    const r = parseReportRange({ from: "2026-12-01", to: "2026-12-01" }, NOW);
    expect(new Date(r.startIso).toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });
});

describe("summarizeOrders", () => {
  const range = parseReportRange({ from: "2026-12-01", to: "2026-12-03" }, NOW);
  const orders = [
    order({ created_at: "2026-11-30T19:00:00Z", total_paise: 60000, shipping_paise: 7900, discount_paise: 1000 }), // Dec 1 IST
    order({ created_at: "2026-12-02T05:00:00Z", status: "delivered", total_paise: 40000 }),
    order({ created_at: "2026-12-02T06:00:00Z", status: "cancelled", payment_status: "refunded", total_paise: 99900 }),
    order({ created_at: "2026-12-03T06:00:00Z", status: "pending_payment", payment_status: "pending", total_paise: 12300 }),
  ];
  const s = summarizeOrders(orders, range);

  it("counts only paid, non-cancelled orders as sales", () => {
    expect(s.ordersPlaced).toBe(3);
    expect(s.salesOrders).toBe(2);
    expect(s.netSalesPaise).toBe(100000);
    expect(s.avgOrderValuePaise).toBe(50000);
    expect(s.itemsSold).toBe(4);
    expect(s.cancelled).toBe(1);
    expect(s.refunded).toBe(1);
    expect(s.abandoned).toBe(1);
    expect(s.delivered).toBe(1);
    expect(s.shippingPaise).toBe(7900);
    expect(s.discountPaise).toBe(1000);
  });

  it("buckets days in India time and fills empty days", () => {
    expect(s.byDay.map((d) => [d.date, d.orders, d.netSalesPaise])).toEqual([
      ["2026-12-01", 1, 60000],
      ["2026-12-02", 2, 40000],
      ["2026-12-03", 0, 0],
    ]);
  });
});

describe("cash on delivery in reports", () => {
  it("counts COD orders as sales until cancelled", () => {
    const range = parseReportRange({ from: "2026-12-01", to: "2026-12-03" }, NOW);
    const s = summarizeOrders(
      [
        order({ created_at: "2026-12-02T05:00:00Z", payment_method: "cod", payment_status: "pending", status: "cod_confirmed", total_paise: 30000 }),
        order({ created_at: "2026-12-02T06:00:00Z", payment_method: "cod", payment_status: "pending", status: "cancelled", total_paise: 99900 }),
      ],
      range,
    );
    expect(s.salesOrders).toBe(1);
    expect(s.netSalesPaise).toBe(30000);
  });
});

describe("buildItemSalesReport", () => {
  const range = parseReportRange({ from: "2026-12-01", to: "2026-12-10" }, NOW);
  const line = (p: Partial<ItemSalesLine>): ItemSalesLine => ({
    orderId: "o1",
    orderNumber: "JJ-1",
    createdAt: "2026-12-02T05:00:00Z",
    customer: "Asha",
    city: "Kota",
    productId: "p1",
    productName: "Bhujia",
    variant: "250 GM",
    sku: "B-250",
    qty: 1,
    unitPricePaise: 10000,
    amountPaise: 10000,
    ...p,
  });
  const lines = [
    line({}),
    line({ orderId: "o2", qty: 3, amountPaise: 30000 }),
    line({ orderId: "o2", variant: "500 GM", sku: "B-500", qty: 1, unitPricePaise: 18000, amountPaise: 18000 }),
    line({ orderId: "o3", productId: "p2", productName: "Gajak", qty: 5, amountPaise: 50000, createdAt: "2026-12-05T05:00:00Z" }),
  ];

  it("filters to one product and groups by variant and day", () => {
    const r = buildItemSalesReport(lines, range, { id: "p1", name: "Bhujia" });
    expect(r.totals).toMatchObject({ qty: 5, orders: 2, revenuePaise: 58000, activeDays: 1 });
    expect(r.variants.map((v) => [v.variant, v.qty, v.orders])).toEqual([
      ["250 GM", 4, 2],
      ["500 GM", 1, 1],
    ]);
    expect(r.byDay).toEqual([{ date: "2026-12-02", qty: 5, orders: 2, revenuePaise: 58000 }]);
  });

  it("ranks all products by sales value", () => {
    const r = buildItemSalesReport(lines, range, null);
    expect(r.products.map((p) => [p.productName, p.revenuePaise])).toEqual([
      ["Bhujia", 58000],
      ["Gajak", 50000],
    ]);
  });

  it("renders both PDFs", async () => {
    const one = await generateReportPdf(buildItemSalesDocument(buildItemSalesReport(lines, range, { id: "p1", name: "Bhujia" })), null);
    const all = await generateReportPdf(buildItemSalesDocument(buildItemSalesReport(lines, range, null)), null);
    const empty = await generateReportPdf(buildItemSalesDocument(buildItemSalesReport([], range, { id: "p9", name: "Kachori" })), null);
    for (const pdf of [one, all, empty]) {
      expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    }
  });
});

describe("order summary PDF", () => {
  it("paginates a long register without throwing", async () => {
    const range = parseReportRange({ from: "2026-11-11", to: "2026-12-10" }, NOW);
    const orders = Array.from({ length: 140 }, (_, i) =>
      order({ created_at: new Date(Date.parse("2026-11-12T05:00:00Z") + i * 4 * 3_600_000).toISOString(), order_number: `JJ-${i}` }),
    );
    const doc = buildOrderSummaryDocument(range, summarizeOrders(orders, range), orders);
    const pdf = await generateReportPdf(doc, null);
    expect(pdf.byteLength).toBeGreaterThan(5000);
  });
});

describe("helpers", () => {
  it("formats rupees with Indian grouping", () => {
    expect(formatReportRs(123456789)).toBe("Rs. 12,34,567.89");
    expect(formatReportRs(-5000)).toBe("-Rs. 50.00");
  });
  it("makes safe file slugs", () => {
    expect(reportFileSlug("Kaju Katli (500g) · Special!")).toBe("kaju-katli-500g-special");
  });
});
