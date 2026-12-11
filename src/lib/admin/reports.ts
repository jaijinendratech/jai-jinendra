import { createAdminClient } from "@/lib/supabase/admin";
import type { OrderStatus, PaymentStatus } from "@/types/database";

/**
 * Admin sales reports over an inclusive date range in India time.
 *
 * Definitions (used by the stat cards and both PDFs):
 * - Orders placed: every order except `pending_payment` (an online attempt
 *   that was never paid is an abandoned checkout, not an order).
 * - Sales orders: paid online, or cash on delivery (cash due on delivery), and
 *   not cancelled. Net sales, AOV and items sold use only these, so refunds
 *   and cancellations never inflate revenue.
 */

const IST_OFFSET = "+05:30";
const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 366;
const PAGE = 1000;

export type ReportRange = {
  /** YYYY-MM-DD, inclusive, India time. */
  from: string;
  to: string;
  startIso: string;
  /** Exclusive upper bound (start of the day after `to`). */
  endIso: string;
  days: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in India as YYYY-MM-DD. */
export function istToday(now = new Date()) {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function isRealDate(value: string | undefined): value is string {
  if (!value || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Parse `from`/`to` query values. Missing or invalid values fall back to the
 * last 30 days; reversed dates are swapped; ranges are capped at one year.
 */
export function parseReportRange(
  input: { from?: string | null; to?: string | null },
  now = new Date(),
): ReportRange {
  const today = istToday(now);
  let to = isRealDate(input.to ?? undefined) ? input.to! : today;
  let from = isRealDate(input.from ?? undefined) ? input.from! : addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  if (to > today) to = today;
  if (from > to) from = to;

  let days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
  if (days > MAX_RANGE_DAYS) {
    from = addDays(to, -(MAX_RANGE_DAYS - 1));
    days = MAX_RANGE_DAYS;
  }

  return {
    from,
    to,
    startIso: `${from}T00:00:00${IST_OFFSET}`,
    endIso: `${addDays(to, 1)}T00:00:00${IST_OFFSET}`,
    days,
  };
}

/** "01 Dec 2026" */
export function formatReportDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatRangeLabel(range: Pick<ReportRange, "from" | "to">) {
  return range.from === range.to
    ? formatReportDate(range.from)
    : `${formatReportDate(range.from)} - ${formatReportDate(range.to)}`;
}

/** YYYY-MM-DD of a timestamp in India time. */
export function istDateOf(iso: string) {
  return istToday(new Date(iso));
}

type ReportOrderItem = {
  variant_id: string | null;
  name_snapshot: string;
  sku_snapshot: string | null;
  qty: number;
  unit_price_paise: number;
};

export type ReportOrder = {
  id: string;
  order_number: string;
  created_at: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: string;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number;
  total_paise: number;
  coupon_code: string | null;
  address_snapshot: { name?: string; city?: string; state?: string } | null;
  order_items: ReportOrderItem[];
};

export function isSalesOrder(
  o: Pick<ReportOrder, "status" | "payment_status" | "payment_method">,
) {
  if (o.status === "cancelled" || o.status === "pending_payment") return false;
  return (
    o.payment_status === "paid" ||
    (o.payment_method === "cod" && o.payment_status === "pending")
  );
}

/** Every order created in the range, oldest first, with its line items. */
export async function fetchReportOrders(range: ReportRange): Promise<ReportOrder[]> {
  const admin = createAdminClient();
  const rows: ReportOrder[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin
      .from("orders")
      .select(
        "id, order_number, created_at, status, payment_status, payment_method, subtotal_paise, discount_paise, shipping_paise, total_paise, coupon_code, address_snapshot, order_items(variant_id, name_snapshot, sku_snapshot, qty, unit_price_paise)",
      )
      .gte("created_at", range.startIso)
      .lt("created_at", range.endIso)
      .order("created_at", { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(`Could not load orders: ${error.message}`);
    const batch = (data ?? []) as unknown as ReportOrder[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

export type OrderSummary = {
  ordersPlaced: number;
  salesOrders: number;
  netSalesPaise: number;
  grossItemsPaise: number;
  discountPaise: number;
  shippingPaise: number;
  avgOrderValuePaise: number;
  itemsSold: number;
  inProgress: number;
  delivered: number;
  cancelled: number;
  refunded: number;
  abandoned: number;
  uniqueCustomers: number;
  byStatus: { status: OrderStatus; count: number; totalPaise: number }[];
  byDay: { date: string; orders: number; salesOrders: number; netSalesPaise: number; itemsSold: number }[];
};

const IN_PROGRESS: OrderStatus[] = ["confirmed", "cod_confirmed", "ready_to_ship", "dispatched"];

export function summarizeOrders(orders: ReportOrder[], range: ReportRange): OrderSummary {
  const placed = orders.filter((o) => o.status !== "pending_payment");
  const sales = placed.filter(isSalesOrder);
  const netSalesPaise = sales.reduce((s, o) => s + o.total_paise, 0);
  const itemsSold = sales.reduce(
    (s, o) => s + o.order_items.reduce((n, i) => n + i.qty, 0),
    0,
  );

  const statusMap = new Map<OrderStatus, { count: number; totalPaise: number }>();
  for (const o of placed) {
    const cur = statusMap.get(o.status) ?? { count: 0, totalPaise: 0 };
    cur.count += 1;
    cur.totalPaise += o.total_paise;
    statusMap.set(o.status, cur);
  }

  const dayMap = new Map<string, OrderSummary["byDay"][number]>();
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    dayMap.set(d, { date: d, orders: 0, salesOrders: 0, netSalesPaise: 0, itemsSold: 0 });
  }
  for (const o of placed) {
    const day = dayMap.get(istDateOf(o.created_at));
    if (!day) continue;
    day.orders += 1;
    if (isSalesOrder(o)) {
      day.salesOrders += 1;
      day.netSalesPaise += o.total_paise;
      day.itemsSold += o.order_items.reduce((n, i) => n + i.qty, 0);
    }
  }

  const customers = new Set(
    placed.map((o) => o.address_snapshot?.name?.trim().toLowerCase()).filter(Boolean),
  );

  return {
    ordersPlaced: placed.length,
    salesOrders: sales.length,
    netSalesPaise,
    grossItemsPaise: sales.reduce((s, o) => s + o.subtotal_paise, 0),
    discountPaise: sales.reduce((s, o) => s + (o.discount_paise ?? 0), 0),
    shippingPaise: sales.reduce((s, o) => s + (o.shipping_paise ?? 0), 0),
    avgOrderValuePaise: sales.length ? Math.round(netSalesPaise / sales.length) : 0,
    itemsSold,
    inProgress: placed.filter((o) => IN_PROGRESS.includes(o.status)).length,
    delivered: placed.filter((o) => o.status === "delivered").length,
    cancelled: placed.filter((o) => o.status === "cancelled").length,
    refunded: placed.filter((o) => o.payment_status === "refunded").length,
    abandoned: orders.length - placed.length,
    uniqueCustomers: customers.size,
    byStatus: [...statusMap.entries()]
      .map(([status, v]) => ({ status, ...v }))
      .sort((a, b) => b.count - a.count),
    byDay: [...dayMap.values()],
  };
}

export async function getOrderReport(range: ReportRange) {
  const orders = await fetchReportOrders(range);
  return { orders, summary: summarizeOrders(orders, range) };
}

/* ------------------------------------------------------------------ items */

export type ReportProduct = { id: string; name: string };

/** Products for the item picker, A-Z. */
export async function getReportProducts(): Promise<ReportProduct[]> {
  const { data, error } = await createAdminClient()
    .from("products")
    .select("id, name")
    .order("name", { ascending: true });
  if (error) return [];
  return (data ?? []) as ReportProduct[];
}

type VariantInfo = { productId: string; productName: string; label: string | null };

async function variantLookup(variantIds: string[]) {
  const map = new Map<string, VariantInfo>();
  const admin = createAdminClient();
  for (let i = 0; i < variantIds.length; i += 200) {
    const chunk = variantIds.slice(i, i + 200);
    const { data } = await admin
      .from("product_variants")
      .select("id, label, product_id, products(name)")
      .in("id", chunk);
    for (const v of (data ?? []) as unknown as {
      id: string;
      label: string | null;
      product_id: string;
      products: { name: string } | null;
    }[]) {
      map.set(v.id, {
        productId: v.product_id,
        productName: v.products?.name ?? "Product",
        label: v.label,
      });
    }
  }
  return map;
}

export type ItemSalesLine = {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  customer: string;
  city: string;
  productId: string | null;
  productName: string;
  variant: string;
  sku: string | null;
  qty: number;
  unitPricePaise: number;
  amountPaise: number;
};

export type ProductSalesRow = {
  productId: string | null;
  productName: string;
  qty: number;
  orders: number;
  revenuePaise: number;
};

export type VariantSalesRow = {
  variant: string;
  sku: string | null;
  qty: number;
  orders: number;
  revenuePaise: number;
  avgPricePaise: number;
};

export type ItemSalesReport = {
  range: ReportRange;
  /** null = all items. */
  product: ReportProduct | null;
  totals: { qty: number; orders: number; revenuePaise: number; avgPricePaise: number; activeDays: number };
  products: ProductSalesRow[];
  variants: VariantSalesRow[];
  byDay: { date: string; qty: number; orders: number; revenuePaise: number }[];
  lines: ItemSalesLine[];
};

/** Line items from sales orders (paid, not cancelled), tagged with product. */
async function salesLines(orders: ReportOrder[]): Promise<ItemSalesLine[]> {
  const sales = orders.filter(isSalesOrder);
  const variantIds = [
    ...new Set(sales.flatMap((o) => o.order_items.map((i) => i.variant_id).filter(Boolean) as string[])),
  ];
  const variants = await variantLookup(variantIds);

  return sales.flatMap((o) =>
    o.order_items.map((i) => {
      const info = i.variant_id ? variants.get(i.variant_id) : undefined;
      // Snapshots read "Product · Variant"; use them when the variant was deleted.
      const [snapProduct, snapVariant] = i.name_snapshot.split(" · ");
      return {
        orderId: o.id,
        orderNumber: o.order_number,
        createdAt: o.created_at,
        customer: o.address_snapshot?.name?.trim() || "-",
        city: o.address_snapshot?.city?.trim() || "",
        productId: info?.productId ?? null,
        productName: info?.productName ?? snapProduct ?? i.name_snapshot,
        variant: info?.label ?? snapVariant ?? "-",
        sku: i.sku_snapshot,
        qty: i.qty,
        unitPricePaise: i.unit_price_paise,
        amountPaise: i.qty * i.unit_price_paise,
      };
    }),
  );
}

export function buildItemSalesReport(
  lines: ItemSalesLine[],
  range: ReportRange,
  product: ReportProduct | null,
): ItemSalesReport {
  const scoped = product ? lines.filter((l) => l.productId === product.id) : lines;

  const productMap = new Map<string, ProductSalesRow & { orderIds: Set<string> }>();
  const variantMap = new Map<string, VariantSalesRow & { orderIds: Set<string> }>();
  const dayMap = new Map<string, { date: string; qty: number; orders: number; revenuePaise: number; orderIds: Set<string> }>();
  const orderIds = new Set<string>();

  for (const l of scoped) {
    orderIds.add(l.orderId);

    const pKey = l.productId ?? `name:${l.productName}`;
    const p = productMap.get(pKey) ?? {
      productId: l.productId,
      productName: l.productName,
      qty: 0,
      orders: 0,
      revenuePaise: 0,
      orderIds: new Set<string>(),
    };
    p.qty += l.qty;
    p.revenuePaise += l.amountPaise;
    p.orderIds.add(l.orderId);
    productMap.set(pKey, p);

    const vKey = `${l.sku ?? ""}|${l.variant}`;
    const v = variantMap.get(vKey) ?? {
      variant: l.variant,
      sku: l.sku,
      qty: 0,
      orders: 0,
      revenuePaise: 0,
      avgPricePaise: 0,
      orderIds: new Set<string>(),
    };
    v.qty += l.qty;
    v.revenuePaise += l.amountPaise;
    v.orderIds.add(l.orderId);
    variantMap.set(vKey, v);

    const date = istDateOf(l.createdAt);
    const d = dayMap.get(date) ?? { date, qty: 0, orders: 0, revenuePaise: 0, orderIds: new Set<string>() };
    d.qty += l.qty;
    d.revenuePaise += l.amountPaise;
    d.orderIds.add(l.orderId);
    dayMap.set(date, d);
  }

  const qty = scoped.reduce((s, l) => s + l.qty, 0);
  const revenuePaise = scoped.reduce((s, l) => s + l.amountPaise, 0);

  return {
    range,
    product,
    totals: {
      qty,
      orders: orderIds.size,
      revenuePaise,
      avgPricePaise: qty ? Math.round(revenuePaise / qty) : 0,
      activeDays: dayMap.size,
    },
    products: [...productMap.values()]
      .map(({ orderIds: ids, ...p }) => ({ ...p, orders: ids.size }))
      .sort((a, b) => b.revenuePaise - a.revenuePaise || b.qty - a.qty),
    variants: [...variantMap.values()]
      .map(({ orderIds: ids, ...v }) => ({
        ...v,
        orders: ids.size,
        avgPricePaise: v.qty ? Math.round(v.revenuePaise / v.qty) : 0,
      }))
      .sort((a, b) => b.qty - a.qty),
    byDay: [...dayMap.values()]
      .map(({ orderIds: ids, ...d }) => ({ ...d, orders: ids.size }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    lines: [...scoped].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

export async function getItemSalesReport(range: ReportRange, productId: string | null) {
  let product: ReportProduct | null = null;
  if (productId) {
    const { data } = await createAdminClient()
      .from("products")
      .select("id, name")
      .eq("id", productId)
      .maybeSingle();
    if (!data) return null;
    product = data as ReportProduct;
  }
  const orders = await fetchReportOrders(range);
  const lines = await salesLines(orders);
  return buildItemSalesReport(lines, range, product);
}
