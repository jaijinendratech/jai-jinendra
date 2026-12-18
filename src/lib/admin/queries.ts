import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { mockOrders, mockEnquiries, mockMediaAssets } from "@/data/admin-mock";
import { catalogueProducts } from "@/data/catalogue";
import { parseAttributeOptions } from "@/lib/catalog/attributes";
import { tagsFromFlags } from "@/lib/catalog/tags";
import { productDetailSchemaReady } from "@/lib/db/product-detail-schema";
import {
  achievementMedia as achievementMediaFallback,
  achievementPage as achievementPageFallback,
  categories as homeCategories,
  heroSlides,
  videoTestimonials as videoTestimonialsFallback,
} from "@/data/home";
import type {
  AchievementMedia,
  AchievementPageContent,
  VideoTestimonial,
} from "@/types/catalog";
import { flagshipOutlets } from "@/data/promise-pages";
import {
  comboBoxSizes,
  comboBuilderPoolIds,
  comboBuilderHeroSlides,
} from "@/data/combo-builder";
import {
  sweetsPage,
  kachorisPage,
  hampersPage,
} from "@/data/experience-pages";
import type {
  EnquiryStatus,
  OrderStatus,
  PaymentStatus,
} from "@/types/database";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/admin/status";
import { codFeePaiseOf } from "@/lib/shipping";
import { ADMIN_TABLE_PAGE_SIZE } from "@/lib/admin/pagination";

export type CarouselPageKey =
  | "home"
  | "sweets"
  | "kachoris"
  | "hampers"
  | "combos";

export const CAROUSEL_PAGE_KEYS: {
  key: CarouselPageKey;
  label: string;
}[] = [
  { key: "home", label: "Home page carousel" },
  { key: "sweets", label: "Sweets page carousel" },
  { key: "kachoris", label: "Kachori page carousel" },
  { key: "hampers", label: "Hamper page carousel" },
  { key: "combos", label: "Combo pack carousel" },
];

function staticCarouselFallback(pageKey: CarouselPageKey) {
  if (pageKey === "sweets") {
    return sweetsPage.slides.map((s) => ({
      id: s.id,
      src: s.src,
      alt: s.alt,
    }));
  }
  if (pageKey === "kachoris") {
    return kachorisPage.slides.map((s) => ({
      id: s.id,
      src: s.src,
      alt: s.alt,
    }));
  }
  if (pageKey === "hampers") {
    return hampersPage.slides.map((s) => ({
      id: s.id,
      src: s.src,
      alt: s.alt,
    }));
  }
  if (pageKey === "combos") {
    return comboBuilderHeroSlides.map((s) => ({
      id: s.id,
      src: s.src,
      alt: s.alt,
    }));
  }
  return heroSlides.map((s) => ({ id: s.id, src: s.src, alt: s.alt }));
}

export type AdminOrderListItem = {
  id: string;
  dbId: string;
  customer: string;
  email: string;
  phone: string;
  city: string;
  total: number;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  placedAt: string;
  itemCount: number;
};

export type AdminCustomer = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  orderCount: number;
  spent: number;
  createdAt: string;
};

export type AdminProductListItem = {
  id: string;
  slug: string;
  name: string;
  category: string;
  categoryId: string | null;
  price: number;
  mrp: number | null;
  image: string | null;
  variantCount: number;
  stockQty: number;
  published: boolean;
  featured: boolean;
  rating: number;
  sortOrder: number;
};

export type AdminAttributeDefinition = {
  id: string;
  key: string;
  label: string;
  dataType: string;
  options: string[];
  filterGroup: string | null;
  filterable: boolean;
};

export type AdminProductAttributeValue = {
  attributeId: string;
  label: string;
  dataType: string;
  options: string[];
  filterGroup: string | null;
  filterable: boolean;
  valueBoolean: boolean | null;
  valueText: string | null;
};

export type AdminProductDetail = {
  id: string;
  slug: string;
  name: string;
  description: string;
  longDescription: string | null;
  categoryId: string | null;
  categorySlug: string;
  subcategoryId: string | null;
  sourceName: string | null;
  spiceNote: string | null;
  dietary: string[];
  badge: string | null;
  tagline: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  featured: boolean;
  bestseller: boolean;
  newArrival: boolean;
  seasonal: boolean;
  origin: string | null;
  shelfLife: string | null;
  ingredients: string[];
  shippingTitle: string | null;
  shippingNote: string | null;
  highlights: string[];
  tags: string[] | null;
  attributes: AdminProductAttributeValue[];
  published: boolean;
  thaliImage: string | null;
  variants: {
    id: string;
    label: string;
    sku: string;
    pricePaise: number;
    mrpPaise: number | null;
    weightG: number | null;
    sellingUnit: string;
    quantityValue: number | null;
    stockQty: number;
    lowStockThreshold: number;
    available: boolean;
    sortOrder: number;
  }[];
  images: {
    id: string;
    storagePath: string;
    alt: string | null;
    sortOrder: number;
  }[];
};

export type AdminSubcategoryRow = {
  id: string;
  categoryId: string;
  categoryTitle: string;
  slug: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  sortOrder: number;
  published: boolean;
  productCount: number;
};

export type DashboardKpis = {
  revenueTotal: number;
  revenueToday: number;
  revenueMonth: number;
  ordersTotal: number;
  ordersToday: number;
  ordersPending: number;
  ordersCompleted: number;
  ordersCancelled: number;
  productsTotal: number;
  productsActive: number;
  productsLowStock: number;
  customers: number;
  enquiriesPending: number;
  enquiriesCorporate: number;
  outlets: number;
};

export type SeriesPoint = { date: string; value: number };
export type NamedCount = { name: string; value: number };

/**
 * The 019 aggregate RPCs replace full `orders` scans. If one is missing the
 * fallback below it quietly reads every order on each admin render, so make
 * that visible in function logs: apply supabase/migrations/019 when seen.
 */
function warnAggregateFallback(rpc: string, error: { message: string } | null) {
  console.error(
    `[admin] ${rpc} RPC unavailable, falling back to a full orders scan. Apply migration 019.`,
    error?.message ?? "no data",
  );
}

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(0, 0, 0, 0);
  return d;
}

function dateKey(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toISOString().slice(0, 10);
}

function mockStatusToOrder(status: string): OrderStatus {
  if (status === "pending") return "pending_payment";
  if (status === "confirmed") return "confirmed";
  if (status === "dispatched") return "dispatched";
  if (status === "delivered") return "delivered";
  if (status === "cancelled") return "cancelled";
  return "confirmed";
}

function computeMockKpis(): DashboardKpis {
  const today = startOfDay();
  const month = startOfMonth();
  const orders = mockOrders;
  const revenueTotal = orders.reduce((s, o) => s + o.total, 0);
  const revenueToday = orders
    .filter((o) => new Date(o.placedAt) >= today)
    .reduce((s, o) => s + o.total, 0);
  const revenueMonth = orders
    .filter((o) => new Date(o.placedAt) >= month)
    .reduce((s, o) => s + o.total, 0);
  const ordersToday = orders.filter((o) => new Date(o.placedAt) >= today).length;
  const pending = orders.filter((o) =>
    ["pending", "confirmed"].includes(o.status),
  ).length;
  const completed = orders.filter((o) => o.status === "delivered").length;
  const cancelled = orders.filter((o) => o.status === "cancelled").length;
  const lowStock = catalogueProducts.filter((p) =>
    p.variants.some((v) => (v.stockQty ?? 20) <= 5),
  ).length;

  return {
    revenueTotal,
    revenueToday,
    revenueMonth,
    ordersTotal: orders.length,
    ordersToday,
    ordersPending: pending,
    ordersCompleted: completed,
    ordersCancelled: cancelled,
    productsTotal: catalogueProducts.length,
    productsActive: catalogueProducts.length,
    productsLowStock: lowStock || 4,
    customers: new Set(orders.map((o) => o.email)).size,
    enquiriesPending: mockEnquiries.filter((e) => e.status === "new").length,
    enquiriesCorporate: mockEnquiries.length,
    outlets: flagshipOutlets.length,
  };
}

export async function getDashboardKpis(): Promise<DashboardKpis> {
  if (!isSupabaseConfigured()) return computeMockKpis();

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("admin_dashboard_kpis");

  if (error || !data) {
    warnAggregateFallback("admin_dashboard_kpis", error);
    // Fallback: lightweight counts only (no full order dump)
    const [
      { count: ordersTotal },
      { count: productsTotal },
      { count: productsActive },
      { count: customers },
      { count: outlets },
    ] = await Promise.all([
      admin.from("orders").select("*", { count: "exact", head: true }),
      admin.from("products").select("*", { count: "exact", head: true }),
      admin
        .from("products")
        .select("*", { count: "exact", head: true })
        .eq("published", true),
      admin.from("profiles").select("*", { count: "exact", head: true }),
      admin.from("outlets").select("*", { count: "exact", head: true }),
    ]);

    return {
      revenueTotal: 0,
      revenueToday: 0,
      revenueMonth: 0,
      ordersTotal: ordersTotal ?? 0,
      ordersToday: 0,
      ordersPending: 0,
      ordersCompleted: 0,
      ordersCancelled: 0,
      productsTotal: productsTotal ?? 0,
      productsActive: productsActive ?? 0,
      productsLowStock: 0,
      customers: customers ?? 0,
      enquiriesPending: 0,
      enquiriesCorporate: 0,
      outlets: outlets ?? 0,
    };
  }

  const k = data as Record<string, number>;
  return {
    revenueTotal: Number(k.revenue_total_paise ?? 0) / 100,
    revenueToday: Number(k.revenue_today_paise ?? 0) / 100,
    revenueMonth: Number(k.revenue_month_paise ?? 0) / 100,
    ordersTotal: Number(k.orders_total ?? 0),
    ordersToday: Number(k.orders_today ?? 0),
    ordersPending: Number(k.orders_pending ?? 0),
    ordersCompleted: Number(k.orders_completed ?? 0),
    ordersCancelled: Number(k.orders_cancelled ?? 0),
    productsTotal: Number(k.products_total ?? 0),
    productsActive: Number(k.products_active ?? 0),
    productsLowStock: Number(k.products_low_stock ?? 0),
    customers: Number(k.customers ?? 0),
    enquiriesPending: Number(k.enquiries_pending ?? 0),
    enquiriesCorporate: Number(k.enquiries_corporate ?? 0),
    outlets: Number(k.outlets ?? 0),
  };
}

function buildSeriesFromOrders(
  orders: { placedAt: string; total: number }[],
  days: number,
  mode: "revenue" | "orders",
): SeriesPoint[] {
  const start = daysAgo(days - 1);
  const map = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    map.set(dateKey(d), 0);
  }
  for (const o of orders) {
    const key = dateKey(o.placedAt);
    if (!map.has(key)) continue;
    map.set(key, (map.get(key) ?? 0) + (mode === "revenue" ? o.total : 1));
  }
  return Array.from(map.entries()).map(([date, value]) => ({ date, value }));
}

type DailyOrderTotal = { day: string; orders: number; revenue: number };

/**
 * Per-day order count and revenue since `days` ago. Shared by the revenue and
 * order charts, so React `cache` runs it once per request.
 */
const getDailyOrderTotals = cache(
  async (days: number): Promise<DailyOrderTotal[]> => {
    const admin = createAdminClient();
    const since = daysAgo(days - 1).toISOString();
    const { data, error } = await admin.rpc("admin_order_daily_series", {
      p_since: since,
    });
    if (!error && data) {
      return data.map((row) => ({
        day: row.day,
        orders: Number(row.order_count),
        revenue: Number(row.revenue_paise) / 100,
      }));
    }

    // Fallback until migration 019 is applied (row-capped by PostgREST).
    warnAggregateFallback("admin_order_daily_series", error);
    const { data: rows } = await admin
      .from("orders")
      .select("total_paise, created_at, status")
      .gte("created_at", since);
    return (rows ?? []).map((o) => ({
      day: dateKey(o.created_at),
      orders: 1,
      revenue: o.status === "cancelled" ? 0 : o.total_paise / 100,
    }));
  },
);

function buildSeriesFromDaily(
  daily: DailyOrderTotal[],
  days: number,
  mode: "revenue" | "orders",
): SeriesPoint[] {
  const totals = new Map<string, number>();
  for (const d of daily) {
    totals.set(d.day, (totals.get(d.day) ?? 0) + (mode === "revenue" ? d.revenue : d.orders));
  }
  return buildSeriesFromOrders([], days, mode).map((point) => ({
    date: point.date,
    value: totals.get(point.date) ?? 0,
  }));
}

export async function getRevenueSeries(days = 14): Promise<SeriesPoint[]> {
  if (!isSupabaseConfigured()) {
    return buildSeriesFromOrders(
      mockOrders.map((o) => ({ placedAt: o.placedAt, total: o.total })),
      days,
      "revenue",
    );
  }
  return buildSeriesFromDaily(await getDailyOrderTotals(days), days, "revenue");
}

export async function getOrderSeries(days = 14): Promise<SeriesPoint[]> {
  if (!isSupabaseConfigured()) {
    return buildSeriesFromOrders(
      mockOrders.map((o) => ({ placedAt: o.placedAt, total: o.total })),
      days,
      "orders",
    );
  }
  return buildSeriesFromDaily(await getDailyOrderTotals(days), days, "orders");
}

export async function getOrderStatusDistribution(): Promise<NamedCount[]> {
  if (!isSupabaseConfigured()) {
    const map = new Map<string, number>();
    for (const o of mockOrders) {
      const s = mockStatusToOrder(o.status);
      map.set(s, (map.get(s) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }
  const admin = createAdminClient();
  const { data: counts, error } = await admin.rpc("admin_order_status_counts");
  if (!error && counts) {
    return counts.map((row) => ({
      name: row.status,
      value: Number(row.order_count),
    }));
  }

  // Fallback until migration 019 is applied (row-capped by PostgREST).
  warnAggregateFallback("admin_order_status_counts", error);
  const { data } = await admin.from("orders").select("status");
  const map = new Map<string, number>();
  for (const o of data ?? []) {
    map.set(o.status, (map.get(o.status) ?? 0) + 1);
  }
  return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
}

export async function getCategoryDistribution(): Promise<NamedCount[]> {
  if (!isSupabaseConfigured()) {
    const map = new Map<string, number>();
    for (const p of catalogueProducts) {
      const cat = String(p.category);
      map.set(cat, (map.get(cat) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }
  const admin = createAdminClient();
  const { data } = await admin
    .from("products")
    .select("categories(title, slug)");
  type Row = { categories: { title: string; slug: string } | null };
  const map = new Map<string, number>();
  for (const p of (data ?? []) as unknown as Row[]) {
    const name = p.categories?.title ?? p.categories?.slug ?? "Uncategorized";
    map.set(name, (map.get(name) ?? 0) + 1);
  }
  return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
}

export async function getTopProducts(limit = 5) {
  if (!isSupabaseConfigured()) {
    return catalogueProducts
      .slice()
      .sort((a, b) => b.reviewCount - a.reviewCount)
      .slice(0, limit)
      .map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        sold: p.reviewCount,
        revenue: p.price * Math.max(1, Math.floor(p.reviewCount / 10)),
        image: p.image,
      }));
  }

  const admin = createAdminClient();
  const { data: top, error } = await admin.rpc("admin_top_products", {
    p_limit: limit,
  });
  if (!error && top) {
    return top.map((p, i) => ({
      id: `top-${i}`,
      name: p.name,
      slug: "",
      sold: Number(p.sold),
      revenue: Number(p.revenue_paise) / 100,
      image: null as string | null,
    }));
  }

  // Fallback until migration 019 is applied (row-capped by PostgREST).
  warnAggregateFallback("admin_top_products", error);
  const { data } = await admin
    .from("order_items")
    .select("name_snapshot, qty, unit_price_paise, variant_id");
  const map = new Map<
    string,
    { name: string; sold: number; revenue: number }
  >();
  for (const item of data ?? []) {
    const key = item.name_snapshot;
    const cur = map.get(key) ?? { name: key, sold: 0, revenue: 0 };
    cur.sold += item.qty;
    cur.revenue += (item.unit_price_paise * item.qty) / 100;
    map.set(key, cur);
  }
  return Array.from(map.values())
    .sort((a, b) => b.sold - a.sold)
    .slice(0, limit)
    .map((p, i) => ({
      id: `top-${i}`,
      name: p.name,
      slug: "",
      sold: p.sold,
      revenue: p.revenue,
      image: null as string | null,
    }));
}

export async function getLowStockItems(limit = 10) {
  if (!isSupabaseConfigured()) {
    return catalogueProducts
      .flatMap((p) =>
        p.variants.map((v) => ({
          id: v.id,
          productName: p.name,
          label: v.label,
          sku: v.sku ?? v.id,
          stockQty: v.stockQty ?? 8,
          threshold: 5,
        })),
      )
      .filter((v) => v.stockQty <= 5)
      .slice(0, limit);
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("product_variants")
    .select(
      "id, label, sku, stock_qty, low_stock_threshold, products(name)",
    )
    .order("stock_qty", { ascending: true })
    .limit(100);

  type Row = {
    id: string;
    label: string;
    sku: string;
    stock_qty: number;
    low_stock_threshold: number;
    products: { name: string } | null;
  };

  return ((data ?? []) as unknown as Row[])
    .filter((v) => v.stock_qty <= (v.low_stock_threshold ?? 5))
    .slice(0, limit)
    .map((v) => ({
      id: v.id,
      productName: v.products?.name ?? "Product",
      label: v.label,
      sku: v.sku,
      stockQty: v.stock_qty,
      threshold: v.low_stock_threshold,
    }));
}

export type AdminOrderFilters = {
  q?: string;
  status?: string;
  payment?: string;
  /** 1-based. */
  page?: number;
  pageSize?: number;
};

export type AdminOrderPage = {
  orders: AdminOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
};

const ADMIN_ORDER_LIST_COLUMNS =
  "id, order_number, customer_email, customer_phone, address_snapshot, total_paise, status, payment_status, payment_method, created_at, order_items(qty)";

/** Strip characters that are syntax inside a PostgREST `or=(...)` filter. */
function orderSearchTerm(q: string | undefined): string {
  return (q ?? "").replace(/[,()*%\\:"]/g, " ").trim();
}

/** Filtered + paginated in Postgres, so the list scales past any row cap. */
export async function getAdminOrders(
  filters: AdminOrderFilters = {},
): Promise<AdminOrderPage> {
  const pageSize = Math.max(1, filters.pageSize ?? ADMIN_TABLE_PAGE_SIZE);
  const requestedPage = Math.max(1, Math.floor(filters.page ?? 1));
  const status = ORDER_STATUSES.find((s) => s === filters.status);
  const payment = PAYMENT_STATUSES.find((s) => s === filters.payment);
  const term = orderSearchTerm(filters.q);

  if (!isSupabaseConfigured()) {
    const needle = term.toLowerCase();
    const all = mockOrders
      .map((o) => ({
        id: o.id,
        dbId: o.id,
        customer: o.customer,
        email: o.email,
        phone: o.phone,
        city: o.city,
        total: o.total,
        status: mockStatusToOrder(o.status),
        paymentStatus: o.status === "pending" ? "pending" : "paid",
        paymentMethod: "razorpay",
        placedAt: o.placedAt,
        itemCount: o.items.reduce((s, i) => s + i.qty, 0),
      }))
      .filter(
        (o) =>
          (!status || o.status === status) &&
          (!payment || o.paymentStatus === payment) &&
          (!needle ||
            `${o.id} ${o.customer} ${o.email} ${o.phone} ${o.city}`
              .toLowerCase()
              .includes(needle)),
      );
    const page = Math.min(requestedPage, Math.max(1, Math.ceil(all.length / pageSize)));
    return {
      orders: all.slice((page - 1) * pageSize, page * pageSize),
      total: all.length,
      page,
      pageSize,
    };
  }

  const admin = createAdminClient();
  const fetchPage = (page: number) => {
    let query = admin
      .from("orders")
      .select(ADMIN_ORDER_LIST_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);
    if (status) query = query.eq("status", status);
    if (payment) query = query.eq("payment_status", payment);
    if (term) {
      const like = `*${term}*`;
      query = query.or(
        [
          `order_number.ilike.${like}`,
          `customer_email.ilike.${like}`,
          `customer_phone.ilike.${like}`,
          `address_snapshot->>name.ilike.${like}`,
          `address_snapshot->>city.ilike.${like}`,
        ].join(","),
      );
    }
    return query;
  };

  let page = requestedPage;
  let { data, count, error } = await fetchPage(page);
  // A page past the end (e.g. after narrowing a filter) is a range error.
  if (error && page > 1) {
    page = 1;
    ({ data, count, error } = await fetchPage(page));
  }
  if (error) throw new Error(error.message);

  type Row = {
    id: string;
    order_number: string;
    customer_email: string | null;
    customer_phone: string | null;
    address_snapshot: { name?: string; city?: string };
    total_paise: number;
    status: OrderStatus;
    payment_status: PaymentStatus;
    payment_method: string;
    created_at: string;
    order_items: { qty: number }[] | null;
  };

  const orders = ((data ?? []) as unknown as Row[]).map((o) => ({
    id: o.order_number,
    dbId: o.id,
    customer: o.address_snapshot?.name ?? "Customer",
    email: o.customer_email ?? "",
    phone: o.customer_phone ?? "",
    city: o.address_snapshot?.city ?? "",
    total: o.total_paise / 100,
    status: o.status,
    paymentStatus: o.payment_status,
    paymentMethod: o.payment_method,
    placedAt: o.created_at,
    itemCount: (o.order_items ?? []).reduce((s, i) => s + i.qty, 0),
  }));
  return { orders, total: count ?? orders.length, page, pageSize };
}

export async function getAdminOrderById(idOrNumber: string) {
  if (!isSupabaseConfigured()) {
    const order = mockOrders.find(
      (o) => o.id === idOrNumber || o.id === decodeURIComponent(idOrNumber),
    );
    if (!order) return null;
    return {
      dbId: order.id,
      orderNumber: order.id,
      customer: order.customer,
      email: order.email,
      phone: order.phone,
      city: order.city,
      total: order.total,
      subtotal: order.total,
      discount: 0,
      prepaidDiscount: 0,
      couponCode: null as string | null,
      shipping: 0,
      codFee: 0,
      status: mockStatusToOrder(order.status),
      paymentStatus: order.status === "pending" ? "pending" : "paid",
      paymentMethod: "razorpay" as const,
      razorpayOrderId: null as string | null,
      razorpayPaymentId: null as string | null,
      notes: order.notes ?? null,
      placedAt: order.placedAt,
      address: {
        name: order.customer,
        phone: order.phone,
        line1: `${order.city} delivery address`,
        line2: order.notes ? "Landmark noted in order notes" : "",
        city: order.city,
        state: ", ",
        pincode: "000000",
      },
      courierName: null as string | null,
      awbCode: null as string | null,
      shipmentId: null as string | null,
      trackingUrl: null as string | null,
      shippingStatus: null as string | null,
      shippingError: null as string | null,
      pickupScheduledAt: null as string | null,
      pickupToken: null as string | null,
      pickupError: null as string | null,
      labelUrl: null as string | null,
      manifestUrl: null as string | null,
      items: order.items.map((i) => ({
        name: i.name,
        qty: i.qty,
        unitPrice: i.price,
        sku: null as string | null,
      })),
    };
  }

  type OrderDetailRow = {
    id: string;
    order_number: string;
    customer_email: string | null;
    customer_phone: string | null;
    address_snapshot: Record<string, string | undefined> | null;
    total_paise: number;
    subtotal_paise: number;
    discount_paise: number;
    prepaid_discount_paise: number;
    cod_fee_paise?: number | null;
    coupon_code: string | null;
    shipping_paise: number;
    status: OrderStatus;
    payment_status: PaymentStatus;
    payment_method: string;
    razorpay_order_id: string | null;
    razorpay_payment_id: string | null;
    notes: string | null;
    created_at: string;
    courier_name: string | null;
    awb_code: string | null;
    shipment_id: string | null;
    shipping_error: string | null;
    pickup_scheduled_at: string | null;
    pickup_token: string | null;
    pickup_error: string | null;
    label_url: string | null;
    manifest_url: string | null;
    tracking_url: string | null;
    shipping_status: string | null;
    order_items: {
      name_snapshot: string;
      qty: number;
      unit_price_paise: number;
      sku_snapshot: string | null;
    }[] | null;
  };

  const admin = createAdminClient();
  const { data: byNumber } = await admin
    .from("orders")
    .select("*, order_items(*)")
    .eq("order_number", idOrNumber)
    .maybeSingle();

  let row = byNumber as OrderDetailRow | null;
  if (!row) {
    const { data: byId } = await admin
      .from("orders")
      .select("*, order_items(*)")
      .eq("id", idOrNumber)
      .maybeSingle();
    row = byId as OrderDetailRow | null;
  }
  if (!row) return null;

  const addr = (row.address_snapshot ?? {}) as {
    name?: string;
    phone?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };

  return {
    dbId: row.id,
    orderNumber: row.order_number,
    customer: addr.name ?? "Customer",
    email: row.customer_email ?? "",
    phone: row.customer_phone ?? addr.phone ?? "",
    city: addr.city ?? "",
    total: row.total_paise / 100,
    subtotal: row.subtotal_paise / 100,
    discount: (row.discount_paise ?? 0) / 100,
    prepaidDiscount: (row.prepaid_discount_paise ?? 0) / 100,
    couponCode: row.coupon_code ?? null,
    shipping: row.shipping_paise / 100,
    codFee: codFeePaiseOf(row) / 100,
    status: row.status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    notes: row.notes,
    placedAt: row.created_at,
    address: {
      name: addr.name ?? "",
      phone: addr.phone ?? "",
      line1: addr.line1 ?? "",
      line2: addr.line2 ?? "",
      city: addr.city ?? "",
      state: addr.state ?? "",
      pincode: addr.pincode ?? "",
    },
    courierName: row.courier_name,
    awbCode: row.awb_code,
    shipmentId: row.shipment_id,
    trackingUrl: row.tracking_url,
    shippingStatus: row.shipping_status,
    shippingError: row.shipping_error,
    pickupScheduledAt: row.pickup_scheduled_at,
    pickupToken: row.pickup_token,
    pickupError: row.pickup_error,
    labelUrl: row.label_url,
    manifestUrl: row.manifest_url,
    items: (row.order_items ?? []).map((i) => ({
      name: i.name_snapshot,
      qty: i.qty,
      unitPrice: i.unit_price_paise / 100,
      sku: i.sku_snapshot,
    })),
  };
}

export async function getAdminProducts(): Promise<AdminProductListItem[]> {
  if (!isSupabaseConfigured()) {
    return catalogueProducts.map((p, index) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      category: String(p.category),
      categoryId: null,
      price: p.price,
      mrp: p.originalPrice ?? null,
      image: p.image,
      variantCount: p.variants.length,
      stockQty: p.variants.reduce((s, v) => s + (v.stockQty ?? 12), 0),
      published: true,
      featured: Boolean(p.badge),
      rating: p.rating,
      sortOrder: index + 1,
    }));
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("products")
    .select(
      "id, slug, name, published, featured, rating, sort_order, categories(slug), product_variants(price_paise, mrp_paise, stock_qty), product_images(storage_path, sort_order)",
    )
    .order("sort_order")
    .order("name");

  type Row = {
    id: string;
    slug: string;
    name: string;
    published: boolean;
    featured: boolean;
    rating: number | null;
    sort_order: number;
    categories: { slug: string } | null;
    product_variants: { price_paise: number; mrp_paise: number | null; stock_qty: number }[] | null;
    product_images: { storage_path: string; sort_order: number }[] | null;
  };

  return ((data ?? []) as unknown as Row[]).map((p) => {
    const variants = p.product_variants ?? [];
    const images = (p.product_images ?? []).sort(
      (a, b) => a.sort_order - b.sort_order,
    );
    const minPrice = variants.length
      ? Math.min(...variants.map((v) => v.price_paise)) / 100
      : 0;
    
    // Attempt to find the highest mrp among the cheapest variants, or any mrp
    const minPricePaise = minPrice * 100;
    const cheapestVariants = variants.filter(v => v.price_paise === minPricePaise);
    const mrpPaise = cheapestVariants.length > 0 && cheapestVariants[0].mrp_paise
      ? cheapestVariants[0].mrp_paise 
      : variants.length > 0 ? variants[0].mrp_paise : null;

    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      category: p.categories?.slug ?? "uncategorized",
      categoryId: null,
      price: minPrice,
      mrp: mrpPaise ? mrpPaise / 100 : null,
      image: images[0]?.storage_path ?? null,
      variantCount: variants.length,
      stockQty: variants.reduce((s, v) => s + v.stock_qty, 0),
      published: p.published,
      featured: p.featured,
      rating: Number(p.rating ?? 0),
      sortOrder: p.sort_order,
    };
  });
}

export async function getAdminProductById(
  id: string,
): Promise<AdminProductDetail | null> {
  if (!isSupabaseConfigured()) {
    const p = catalogueProducts.find((x) => x.id === id || x.slug === id);
    if (!p) return null;
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      longDescription: p.longDescription ?? null,
      categoryId: null,
      categorySlug: String(p.category),
      subcategoryId: null,
      sourceName: null,
      spiceNote: p.spiceNote ?? null,
      dietary: p.dietary ?? [],
      badge: p.badge ?? null,
      tagline: p.tagline ?? null,
      seoTitle: null,
      seoDescription: null,
      featured: Boolean(p.badge),
      bestseller: false,
      newArrival: false,
      seasonal: false,
      origin: p.origin ?? null,
      shelfLife: p.shelfLife ?? null,
      ingredients: p.ingredients ?? [],
      shippingTitle: null,
      shippingNote: null,
      highlights: [],
      tags: p.badge ? [p.badge] : [],
      attributes: [],
      published: true,
      variants: p.variants.map((v, i) => ({
        id: v.id,
        label: v.label,
        sku: v.sku ?? `${p.slug}-${i}`,
        pricePaise: Math.round((v.price ?? p.price) * 100),
        mrpPaise: p.originalPrice
          ? Math.round(p.originalPrice * 100)
          : null,
        weightG: null,
        sellingUnit: "other",
        quantityValue: null,
        stockQty: v.stockQty ?? 12,
        lowStockThreshold: 5,
        available: true,
        sortOrder: i,
      })),
      images: [
        {
          id: "img-0",
          storagePath: p.image,
          alt: p.imageAlt,
          sortOrder: 0,
        },
      ],
      thaliImage: null,
    };
  }

  type Variant = {
    id: string;
    label: string;
    sku: string;
    price_paise: number;
    mrp_paise: number | null;
    weight_g: number | null;
    selling_unit: string;
    quantity_value: number | null;
    stock_qty: number;
    low_stock_threshold: number;
    available: boolean;
    sort_order: number;
  };
  type Image = {
    id: string;
    storage_path: string;
    alt: string | null;
    sort_order: number;
  };
  type ProductDetailRow = {
    id: string;
    slug: string;
    name: string;
    description: string;
    long_description: string | null;
    category_id: string | null;
    subcategory_id: string | null;
    source_name: string | null;
    seasonal: boolean;
    spice_note: string | null;
    dietary: string[] | null;
    badge: string | null;
    tagline: string | null;
    seo_title: string | null;
    seo_description: string | null;
    featured: boolean;
    bestseller: boolean;
    new_arrival: boolean;
    origin: string | null;
    shelf_life: string | null;
    ingredients: string[] | null;
    shipping_title: string | null;
    shipping_note: string | null;
    highlights: string[] | null;
    tags: string[] | null;
    thali_image_path: string | null;
    published: boolean;
    categories: { slug: string } | null;
    product_variants: Variant[] | null;
    product_images: Image[] | null;
    product_attribute_values: {
      attribute_id: string;
      value_text: string | null;
      value_boolean: boolean | null;
      attribute_definitions: {
        id: string;
        key: string;
        label: string;
        data_type: string;
        options: unknown;
        filterable: boolean | null;
        filter_group: string | null;
      } | null;
    }[] | null;
  };

  const admin = createAdminClient();
  const detailSchema = await productDetailSchemaReady(admin);
  const definitionColumns = detailSchema
    ? "id, key, label, data_type, options, filterable, filter_group"
    : "id, key, label, data_type, options";
  const { data: raw, error } = await admin
    .from("products")
    .select(
      `*, categories(slug), product_variants(*), product_images(*), product_attribute_values(attribute_id, value_text, value_boolean, attribute_definitions(${definitionColumns}))`,
    )
    .or(`id.eq.${id},slug.eq.${id}`)
    .maybeSingle();

  if (error || !raw) return null;
  const data = raw as unknown as ProductDetailRow;

  const variants = (data.product_variants ?? []).sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  const images = (data.product_images ?? []).sort(
    (a, b) => a.sort_order - b.sort_order,
  );

  return {
    id: data.id,
    slug: data.slug,
    name: data.name,
    description: data.description,
    longDescription: data.long_description,
    categoryId: data.category_id,
    categorySlug: data.categories?.slug ?? "",
    subcategoryId: data.subcategory_id,
    sourceName: data.source_name,
    spiceNote: data.spice_note,
    dietary: data.dietary ?? [],
    badge: data.badge,
    tagline: data.tagline,
    seoTitle: data.seo_title,
    seoDescription: data.seo_description,
    featured: data.featured,
    bestseller: data.bestseller,
    newArrival: data.new_arrival,
    seasonal: data.seasonal ?? false,
    origin: data.origin,
    shelfLife: data.shelf_life,
    ingredients: data.ingredients ?? [],
    shippingTitle: data.shipping_title,
    shippingNote: data.shipping_note,
    highlights: data.highlights ?? [],
    tags: tagsFromFlags({
      tags: data.tags,
      featured: data.featured,
      bestseller: data.bestseller,
      newArrival: data.new_arrival,
      seasonal: data.seasonal,
      badge: data.badge,
    }),
    attributes: (data.product_attribute_values ?? []).flatMap((row) => {
      const definition = row.attribute_definitions;
      if (!definition) return [];
      return [
        {
          attributeId: row.attribute_id,
          label: definition.label,
          dataType: definition.data_type,
          options: parseAttributeOptions(definition.options),
          filterGroup: definition.filter_group,
          filterable: Boolean(definition.filterable),
          valueBoolean: row.value_boolean,
          valueText: row.value_text,
        },
      ];
    }).filter(
      (row) => row.dataType === "boolean" || row.dataType === "select",
    ),
    published: data.published,
    thaliImage: data.thali_image_path,
    variants: variants.map((v) => ({
      id: v.id,
      label: v.label,
      sku: v.sku,
      pricePaise: v.price_paise,
      mrpPaise: v.mrp_paise,
      weightG: v.weight_g,
      sellingUnit: v.selling_unit ?? "other",
      quantityValue: v.quantity_value != null ? Number(v.quantity_value) : null,
      stockQty: v.stock_qty,
      lowStockThreshold: v.low_stock_threshold,
      available: v.available ?? true,
      sortOrder: v.sort_order,
    })),
    images: images.map((img) => ({
      id: img.id,
      storagePath: img.storage_path,
      alt: img.alt,
      sortOrder: img.sort_order,
    })),
  };
}

export async function getAdminAttributeDefinitions(): Promise<
  AdminAttributeDefinition[]
> {
  if (!isSupabaseConfigured()) return [];

  const admin = createAdminClient();
  const detailSchema = await productDetailSchemaReady(admin);
  const columns = detailSchema
    ? "id, key, label, data_type, options, filterable, filter_group"
    : "id, key, label, data_type, options";
  const { data } = await admin
    .from("attribute_definitions")
    .select(columns)
    .eq("active", true)
    .order("label");

  type Row = {
    id: string;
    key: string;
    label: string;
    data_type: string;
    options: unknown;
    filterable: boolean | null;
    filter_group: string | null;
  };

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    dataType: row.data_type,
    options: parseAttributeOptions(row.options),
    filterGroup: row.filter_group,
    filterable: Boolean(row.filterable),
  }));
}

export async function getAdminCategories() {
  if (!isSupabaseConfigured()) {
    return homeCategories.map((c, i) => ({
      id: c.id,
      slug: c.id,
      title: c.title,
      subtitle: c.subtitle,
      imageUrl: c.image,
      sortOrder: i,
      published: true,
      featured: false,
      productCount: catalogueProducts.filter(
        (p) => p.category === c.id || String(p.category) === c.id,
      ).length,
    }));
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("categories")
    .select("*, products(id)")
    .order("sort_order");

  type Row = {
    id: string;
    slug: string;
    title: string;
    subtitle: string | null;
    image_url: string | null;
    sort_order: number;
    published: boolean;
    featured: boolean;
    products: { id: string }[] | null;
  };

  return ((data ?? []) as unknown as Row[]).map((c) => ({
    id: c.id,
    slug: c.slug,
    title: c.title,
    subtitle: c.subtitle,
    imageUrl: c.image_url,
    sortOrder: c.sort_order,
    published: c.published,
    featured: c.featured,
    productCount: (c.products ?? []).length,
  }));
}

export async function getAdminSubcategories(categoryId?: string) {
  if (!isSupabaseConfigured()) return [] as AdminSubcategoryRow[];

  const admin = createAdminClient();
  let query = admin
    .from("subcategories")
    .select("*, categories(title), products(id)")
    .order("sort_order");

  if (categoryId) {
    query = query.eq("category_id", categoryId);
  }

  const { data } = await query;

  type Row = {
    id: string;
    category_id: string;
    slug: string;
    title: string;
    subtitle: string | null;
    image_url: string | null;
    sort_order: number;
    published: boolean;
    categories: { title: string } | null;
    products: { id: string }[] | null;
  };

  return ((data ?? []) as unknown as Row[]).map((s) => ({
    id: s.id,
    categoryId: s.category_id,
    categoryTitle: s.categories?.title ?? "",
    slug: s.slug,
    title: s.title,
    subtitle: s.subtitle,
    imageUrl: s.image_url,
    sortOrder: s.sort_order,
    published: s.published,
    productCount: (s.products ?? []).length,
  }));
}

export async function getCategoryAttributeRules(
  categoryId: string,
  subcategoryId?: string | null,
) {
  if (!isSupabaseConfigured()) return [];

  const admin = createAdminClient();
  let query = admin
    .from("category_attribute_rules")
    .select("*, attribute_definitions(*)")
    .eq("category_id", categoryId)
    .order("sort_order");

  if (subcategoryId) {
    query = query.or(`subcategory_id.is.null,subcategory_id.eq.${subcategoryId}`);
  } else {
    query = query.is("subcategory_id", null);
  }

  const { data } = await query;
  return data ?? [];
}

export async function getAdminInventory() {
  if (!isSupabaseConfigured()) {
    // Catalogue variant ids (e.g. "400g", "6") are reused across products , 
    // use a composite id so React keys stay unique.
    return catalogueProducts.flatMap((p) =>
      p.variants.map((v) => ({
        id: `${p.id}__${v.id}`,
        productId: p.id,
        productName: p.name,
        category: String(p.category),
        label: v.label,
        sku: v.sku ?? `${p.slug}-${v.id}`,
        stockQty: v.stockQty ?? 12,
        threshold: 5,
        available: true,
        price: v.price ?? p.price,
      })),
    );
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("product_variants")
    .select(
      "id, label, sku, stock_qty, low_stock_threshold, available, price_paise, product_id, products(name, categories(title))",
    )
    .order("sku");

  type Row = {
    id: string;
    product_id: string;
    label: string;
    sku: string;
    stock_qty: number;
    low_stock_threshold: number;
    available: boolean;
    price_paise: number;
    products: { name: string; categories: { title: string } | null } | null;
  };

  return ((data ?? []) as unknown as Row[]).map((v) => ({
    id: v.id,
    productId: v.product_id,
    productName: v.products?.name ?? "Product",
    category: v.products?.categories?.title ?? "Uncategorised",
    label: v.label,
    sku: v.sku,
    stockQty: v.stock_qty,
    threshold: v.low_stock_threshold,
    available: v.available ?? true,
    price: v.price_paise / 100,
  }));
}

function mapOrderListItem(o: {
  id: string;
  order_number: string;
  customer_email: string | null;
  customer_phone: string | null;
  address_snapshot: { name?: string; city?: string } | null;
  total_paise: number;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: string;
  created_at: string;
  order_items: { qty: number }[] | null;
}): AdminOrderListItem {
  return {
    id: o.order_number,
    dbId: o.id,
    customer: o.address_snapshot?.name ?? "Customer",
    email: o.customer_email ?? "",
    phone: o.customer_phone ?? "",
    city: o.address_snapshot?.city ?? "",
    total: o.total_paise / 100,
    status: o.status,
    paymentStatus: o.payment_status,
    paymentMethod: o.payment_method,
    placedAt: o.created_at,
    itemCount: (o.order_items ?? []).reduce((s, i) => s + i.qty, 0),
  };
}

async function customerOrderStats() {
  const admin = createAdminClient();
  const counts = new Map<string, { count: number; spent: number }>();

  const { data: stats, error } = await admin.rpc("admin_customer_order_stats");
  if (!error && stats) {
    for (const row of stats) {
      counts.set(row.customer_key, {
        count: Number(row.order_count),
        spent: Number(row.spent_paise) / 100,
      });
    }
    return counts;
  }

  // Fallback until migration 019 is applied (row-capped by PostgREST).
  warnAggregateFallback("admin_customer_order_stats", error);
  const { data: orders } = await admin
    .from("orders")
    .select("user_id, total_paise, customer_email, status");

  for (const o of orders ?? []) {
    const key = o.user_id ?? o.customer_email ?? "";
    if (!key) continue;
    const cur = counts.get(key) ?? { count: 0, spent: 0 };
    cur.count += 1;
    if (o.status !== "cancelled") cur.spent += o.total_paise / 100;
    counts.set(key, cur);
  }
  return counts;
}

function toAdminCustomer(
  p: {
    id: string;
    full_name: string | null;
    email: string | null;
    phone: string | null;
    role: string;
    created_at: string;
  },
  counts: Map<string, { count: number; spent: number }>,
): AdminCustomer {
  const stats = counts.get(p.id) ?? counts.get(p.email ?? "") ?? { count: 0, spent: 0 };
  return {
    id: p.id,
    name: p.full_name ?? ", ",
    email: p.email ?? "",
    phone: p.phone ?? "",
    role: p.role,
    orderCount: stats.count,
    spent: stats.spent,
    createdAt: p.created_at,
  };
}

function mockCustomers(): AdminCustomer[] {
  const map = new Map<
    string,
    { name: string; email: string; phone: string; orderCount: number; spent: number }
  >();
  for (const o of mockOrders) {
    const cur = map.get(o.email) ?? {
      name: o.customer,
      email: o.email,
      phone: o.phone,
      orderCount: 0,
      spent: 0,
    };
    cur.orderCount += 1;
    cur.spent += o.total;
    map.set(o.email, cur);
  }
  return Array.from(map.entries()).map(([email, c], i) => ({
    id: `mock-${i}`,
    ...c,
    email,
    role: "customer",
    createdAt: mockOrders.find((o) => o.email === email)?.placedAt ?? "",
  }));
}

export async function getAdminCustomers(): Promise<AdminCustomer[]> {
  if (!isSupabaseConfigured()) {
    return mockCustomers().filter((c) => c.role !== "admin");
  }

  const admin = createAdminClient();
  const { data: profiles } = await admin
    .from("profiles")
    .select("*")
    .neq("role", "admin")
    .order("created_at", { ascending: false })
    .limit(200);

  const counts = await customerOrderStats();
  return (profiles ?? [])
    .filter((p) => p.role !== "admin")
    .map((p) => toAdminCustomer(p, counts));
}

export async function getAdminCustomerById(id: string): Promise<AdminCustomer | null> {
  if (!isSupabaseConfigured()) {
    const customer = mockCustomers().find((c) => c.id === id) ?? null;
    if (!customer || customer.role === "admin") return null;
    return customer;
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!profile || profile.role === "admin") return null;

  const counts = await customerOrderStats();
  return toAdminCustomer(profile, counts);
}

export async function getAdminCustomerOrders(
  userId: string,
  email: string,
): Promise<AdminOrderListItem[]> {
  if (!isSupabaseConfigured()) {
    const customer = mockCustomers().find((c) => c.id === userId);
    const matchEmail = (customer?.email || email).toLowerCase();
    return (await getAdminOrders({ pageSize: mockOrders.length })).orders.filter(
      (o) => o.email.toLowerCase() === matchEmail,
    );
  }

  const admin = createAdminClient();
  const select =
    "id, order_number, customer_email, customer_phone, address_snapshot, total_paise, status, payment_status, payment_method, created_at, order_items(qty)";

  const { data: byUser } = await admin
    .from("orders")
    .select(select)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  const { data: byEmail } = email
    ? await admin
        .from("orders")
        .select(select)
        .eq("customer_email", email)
        .order("created_at", { ascending: false })
    : { data: [] as never[] };

  type Row = Parameters<typeof mapOrderListItem>[0];
  const merged = new Map<string, AdminOrderListItem>();
  for (const row of [...(byUser ?? []), ...(byEmail ?? [])] as unknown as Row[]) {
    merged.set(row.id, mapOrderListItem(row));
  }
  return Array.from(merged.values()).sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
  );
}

export async function getAdminEnquiries() {
  if (!isSupabaseConfigured()) {
    return mockEnquiries.map((e) => ({
      id: e.id,
      type: "corporate" as const,
      status: e.status as EnquiryStatus,
      createdAt: e.receivedAt,
      name: e.name,
      company: e.company,
      email: e.email,
      quantity: e.quantity,
      notes: e.notes,
      payload: {
        name: e.name,
        company: e.company,
        email: e.email,
        quantity: e.quantity,
        notes: e.notes,
      },
    }));
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("enquiries")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  return (data ?? []).map((e) => {
    const payload = (e.payload ?? {}) as Record<string, unknown>;
    return {
      id: e.id,
      type: e.type,
      status: e.status,
      createdAt: e.created_at,
      name: String(payload.name ?? payload.full_name ?? ", "),
      company: String(payload.company ?? ""),
      email: String(payload.email ?? ""),
      quantity: Number(payload.quantity ?? payload.qty ?? 0),
      notes: String(payload.message ?? payload.notes ?? ""),
      payload,
    };
  });
}

export type AdminSubscriber = {
  id: string;
  email: string;
  createdAt: string;
  unsubscribedAt: string | null;
  unsubscribeToken: string | null;
};

/**
 * `broadcastsReady` is false until migration 017 (unsubscribe columns) is on the
 * database; the list still loads so the page never breaks mid-deploy.
 */
export async function getAdminSubscribers(): Promise<{
  subscribers: AdminSubscriber[];
  broadcastsReady: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { subscribers: [], broadcastsReady: false };
  }

  const admin = createAdminClient();
  const full = await admin
    .from("subscribers")
    .select("id, email, created_at, unsubscribed_at, unsubscribe_token")
    .order("created_at", { ascending: false });

  if (!full.error) {
    return {
      broadcastsReady: true,
      subscribers: (full.data ?? []).map((row) => ({
        id: row.id,
        email: row.email,
        createdAt: row.created_at,
        unsubscribedAt: row.unsubscribed_at,
        unsubscribeToken: row.unsubscribe_token,
      })),
    };
  }

  const basic = await admin
    .from("subscribers")
    .select("id, email, created_at")
    .order("created_at", { ascending: false });
  return {
    broadcastsReady: false,
    subscribers: (basic.data ?? []).map((row) => ({
      id: row.id,
      email: row.email,
      createdAt: row.created_at,
      unsubscribedAt: null,
      unsubscribeToken: null,
    })),
  };
}

export async function getAdminOfferLeads() {
  if (!isSupabaseConfigured()) return [];

  const admin = createAdminClient();
  const { data } = await admin
    .from("offer_leads")
    .select("id, full_name, phone, coupon_code, created_at")
    .order("created_at", { ascending: false });

  return (data ?? []).map((row) => ({
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    couponCode: row.coupon_code,
    createdAt: row.created_at,
  }));
}

export async function getAdminOutlets() {
  if (!isSupabaseConfigured()) {
    return flagshipOutlets.map((o, i) => ({
      id: o.id,
      name: o.name,
      address: o.address,
      phone: o.phone,
      hours: o.hours ?? null,
      city: o.city,
      type: o.type,
      lat: null as number | null,
      lng: null as number | null,
      sortOrder: i,
      published: true,
    }));
  }

  const admin = createAdminClient();
  const { data } = await admin.from("outlets").select("*").order("sort_order");
  return (data ?? []).map((o) => ({
    id: o.id,
    name: o.name,
    address: o.address,
    phone: o.phone,
    hours: o.hours,
    city: "",
    type: "store",
    lat: o.lat,
    lng: o.lng,
    sortOrder: o.sort_order,
    published: o.published,
  }));
}

export async function getAdminCoupons() {
  if (!isSupabaseConfigured()) return [];

  const admin = createAdminClient();
  const { data } = await admin
    .from("coupons")
    .select("*")
    .order("created_at", { ascending: false });

  return (data ?? []).map((c) => ({
    id: c.id,
    code: c.code,
    type: c.type,
    value: c.value,
    minOrderPaise: c.min_order_paise,
    maxDiscountPaise: c.max_discount_paise,
    active: c.active,
    startsAt: c.starts_at,
    expiresAt: c.expires_at,
    usageLimit: c.usage_limit,
    usedCount: c.used_count,
  }));
}

export async function getAdminCombos() {
  if (!isSupabaseConfigured()) {
    const pool = catalogueProducts.filter((p) =>
      (comboBuilderPoolIds as readonly string[]).includes(p.id),
    );
    return {
      source: "static" as const,
      boxes: comboBoxSizes.map((b) => ({
        id: b.id,
        slug: b.id,
        name: b.name,
        description: b.description,
        price: b.basePrice,
        mrp: null as number | null,
        sku: "" as string,
        sortOrder: 0,
        slots: b.slots,
        published: true,
        featured: false,
        imageUrl: null as string | null,
        itemCount: b.slots,
      })),
      pool: pool.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
      })),
    };
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("combos")
    .select("*, combo_items(id)")
    .order("sort_order");

  type Row = {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    price_paise: number;
    mrp_paise: number | null;
    sku: string | null;
    sort_order: number;
    published: boolean;
    featured: boolean;
    image_url: string | null;
    combo_items: { id: string }[] | null;
  };

  return {
    source: "supabase" as const,
    boxes: ((data ?? []) as unknown as Row[]).map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description ?? "",
      price: c.price_paise / 100,
      mrp: c.mrp_paise != null ? c.mrp_paise / 100 : null,
      sku: c.sku ?? "",
      sortOrder: c.sort_order,
      slots: (c.combo_items ?? []).length,
      published: c.published,
      featured: c.featured,
      imageUrl: c.image_url,
      itemCount: (c.combo_items ?? []).length,
    })),
    pool: [] as { id: string; name: string; price: number }[],
  };
}

export async function getAdminMedia() {
  if (!isSupabaseConfigured()) {
    return mockMediaAssets.map((a) => ({
      id: a.id,
      storagePath: a.path,
      alt: a.name,
      folder: a.kind,
      createdAt: "",
      publicUrl: a.path,
    }));
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("media_assets")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return (data ?? []).map((a) => ({
    id: a.id,
    storagePath: a.storage_path,
    alt: a.alt,
    folder: a.folder,
    createdAt: a.created_at,
    publicUrl: a.storage_path.startsWith("http")
      ? a.storage_path
      : a.storage_path.startsWith("/")
        ? a.storage_path
        : `${base}/storage/v1/object/public/media/${a.storage_path}`,
  }));
}

/** Always fresh; admin editors use this so a save is visible immediately. */
export async function getContentBlock(pageKey: string, sectionKey: string) {
  if (!isSupabaseConfigured()) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("content_blocks")
    .select("*")
    .eq("page_key", pageKey)
    .eq("section_key", sectionKey)
    .maybeSingle();
  return data;
}

/**
 * Storefront read: cached and invalidated by revalidateTag("content") in
 * admin actions. Admin screens must use `getContentBlock` instead, since
 * "max" revalidation serves one stale read after a save.
 */
export const getStorefrontContentBlock = unstable_cache(
  getContentBlock,
  ["content-block"],
  // Content only changes through admin saves, which revalidateTag("content").
  { revalidate: 86400, tags: ["content"] },
);

type ContentReadOptions = { cached?: boolean };

function readContentBlock(
  pageKey: string,
  sectionKey: string,
  options?: ContentReadOptions,
) {
  return options?.cached
    ? getStorefrontContentBlock(pageKey, sectionKey)
    : getContentBlock(pageKey, sectionKey);
}

export async function getHeroCarouselContent(
  pageKey: CarouselPageKey = "home",
  options?: ContentReadOptions,
) {
  const block = await readContentBlock(pageKey, "hero_slides", options);
  if (block?.content && Array.isArray(block.content) && block.content.length) {
    return block.content as { id: string; src: string; alt: string; href?: string }[];
  }
  return staticCarouselFallback(pageKey);
}

export async function getAchievementMediaContent(options?: ContentReadOptions) {
  const block = await readContentBlock("home", "achievement_media", options);
  return (
    (block?.content as AchievementMedia | null) ?? achievementMediaFallback
  );
}

export async function getVideoTestimonials(options?: ContentReadOptions) {
  const block = await readContentBlock("home", "video_testimonials", options);
  if (block?.content && Array.isArray(block.content)) {
    return block.content as VideoTestimonial[];
  }
  return videoTestimonialsFallback;
}

export async function getAchievementPageContent(options?: ContentReadOptions) {
  const block = await readContentBlock("achievement", "page", options);
  return (
    (block?.content as AchievementPageContent | null) ??
    achievementPageFallback
  );
}

export function getIntegrationStatus() {
  return {
    supabase: isSupabaseConfigured(),
    razorpay: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
    ),
    shiprocket: Boolean(
      process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD,
    ),
    resend: Boolean(process.env.RESEND_API_KEY),
    storage: isSupabaseConfigured(),
  };
}
