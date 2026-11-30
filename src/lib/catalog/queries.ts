import { unstable_cache } from "next/cache";
import { productDetailSchemaReady } from "@/lib/db/product-detail-schema";
import { festiveTagSlug, isFestiveTag } from "@/lib/catalog/festive";
import { PRODUCT_PLACEHOLDER_IMAGE } from "@/lib/catalog/placeholder";
import { createPublicClient } from "@/lib/supabase/public";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import {
  categoryHref,
  categoryQuerySlugs,
  dbSlugToCategoryId,
  GAJAK_LISTING_SLUG,
  GAJAK_PARENT_SLUG,
  normalizeCategoryRef,
  productCategorySlug,
  resolveCategorySlug,
  PRIMARY_NAV_CATEGORIES,
  STOREFRONT_CATALOGUE_SECTIONS,
} from "@/lib/catalog/aliases";
import {
  catalogueProducts,
  getProductBySlug as mockGetBySlug,
} from "@/data/catalogue";
import type {
  CatalogueFilterOption,
  Product,
  ProductAttribute,
  ProductVariant,
  SellingUnit,
} from "@/types/catalog";

type DbVariantRow = {
  id: string;
  label: string;
  sku: string;
  price_paise: number;
  mrp_paise: number | null;
  stock_qty: number;
  sort_order: number;
  available: boolean;
  selling_unit: string;
  quantity_value: number | null;
};

type DbProductRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  long_description: string | null;
  spice_note: string | null;
  dietary: string[] | null;
  badge: string | null;
  tagline: string | null;
  rating: number | null;
  review_count: number | null;
  seo_title: string | null;
  seo_description: string | null;
  featured: boolean | null;
  seasonal: boolean | null;
  origin: string | null;
  shelf_life: string | null;
  ingredients: string[] | null;
  shipping_title?: string | null;
  shipping_note: string | null;
  highlights: string[] | null;
  tags: string[] | null;
  sort_order: number | null;
  thali_image_path: string | null;
  categories: { slug: string; title: string } | null;
  subcategories: { slug: string; title: string } | null;
  product_variants: DbVariantRow[];
  product_images: { storage_path: string; alt: string | null; sort_order: number }[];
  product_attribute_values?: {
    value_text: string | null;
    value_number: number | null;
    value_boolean: boolean | null;
    value_json: unknown;
    attribute_definitions: {
      key: string;
      label: string;
      data_type: string;
      filterable?: boolean | null;
      filter_group?: string | null;
    } | null;
  }[];
};

function mapVariant(v: DbVariantRow): ProductVariant {
  return {
    id: v.id,
    label: v.label,
    sellingUnit: (v.selling_unit ?? "other") as SellingUnit,
    quantityValue: v.quantity_value != null ? Number(v.quantity_value) : null,
    price: v.price_paise / 100,
    originalPrice:
      v.mrp_paise != null && v.mrp_paise > v.price_paise
        ? v.mrp_paise / 100
        : undefined,
    sku: v.sku,
    stockQty: v.stock_qty,
    available: v.available,
    variantId: v.id,
  };
}

function mapAttributes(
  rows: DbProductRow["product_attribute_values"],
): ProductAttribute[] {
  if (!rows?.length) return [];
  return rows
    .filter((r) => r.attribute_definitions)
    .map((r) => {
      const def = r.attribute_definitions!;
      let value: unknown = r.value_text;
      if (def.data_type === "number" || def.data_type === "number_unit") {
        value = r.value_number;
      } else if (def.data_type === "boolean") {
        value = r.value_boolean;
      } else if (def.data_type === "multi_select") {
        value = r.value_json;
      }
      return {
        key: def.key,
        label: def.label,
        value,
        dataType: def.data_type,
        filterable: Boolean(def.filterable),
        filterGroup: def.filter_group,
      };
    });
}

function mapDbProduct(row: DbProductRow): Product {
  const images = [...(row.product_images ?? [])].sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  const image = images[0];
  const categorySlug = row.categories?.slug ?? "namkeen";

  const variants: ProductVariant[] = (row.product_variants ?? [])
    .filter((v) => v.available && v.price_paise > 0)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(mapVariant);

  const minPrice =
    variants.length > 0
      ? Math.min(...variants.map((v) => v.price ?? 0))
      : 0;

  const minMrp = variants
    .map((v) => v.originalPrice)
    .filter((p): p is number => p != null && p > minPrice);
  const originalPrice =
    minMrp.length > 0 ? Math.min(...minMrp) : undefined;

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    longDescription: row.long_description ?? undefined,
    category: {
      slug: categorySlug,
      title: row.categories?.title ?? categorySlug,
    },
    subcategory: row.subcategories
      ? { slug: row.subcategories.slug, title: row.subcategories.title }
      : null,
    image: image?.storage_path ?? PRODUCT_PLACEHOLDER_IMAGE,
    thaliImage: row.thali_image_path ?? undefined,
    sortOrder: row.sort_order ?? undefined,
    imageAlt: image?.alt ?? row.name,
    images: images.map((img) => ({
      src: img.storage_path,
      alt: img.alt ?? undefined,
    })),
    badge: row.badge ?? undefined,
    tags: row.tags?.filter(Boolean) ?? undefined,
    highlights: row.highlights?.filter(Boolean) ?? undefined,
    shippingTitle: row.shipping_title ?? undefined,
    shippingNote: row.shipping_note ?? undefined,
    tagline: row.tagline ?? undefined,
    featured: row.featured ?? undefined,
    seasonal: row.seasonal ?? undefined,
    attributes: mapAttributes(row.product_attribute_values),
    variants,
    price: minPrice,
    originalPrice,
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
    rating: Number(row.rating ?? 0),
    reviewCount: row.review_count ?? 0,
    spiceNote: (row.spice_note as Product["spiceNote"]) ?? undefined,
    dietary: row.dietary ?? undefined,
    ingredients: row.ingredients ?? undefined,
    shelfLife: row.shelf_life ?? undefined,
    origin: row.origin ?? undefined,
  };
}

/**
 * Listing shape for grids, home sections, combos and related products.
 * Cached listing entries are rewritten on every revalidation and serialised
 * into each page's RSC payload, and ISR writes are billed by size, so drop
 * what only the product page (getProductBySlug, full shape) shows: long HTML
 * description, SEO copy, ingredients, shipping notes and the image gallery.
 * Keeps filterable attributes and spiceNote, which the catalogue filters use.
 */
function toListingProduct(product: Product): Product {
  return {
    ...product,
    longDescription: undefined,
    seoTitle: undefined,
    seoDescription: undefined,
    highlights: undefined,
    shippingTitle: undefined,
    shippingNote: undefined,
    ingredients: undefined,
    shelfLife: undefined,
    origin: undefined,
    dietary: undefined,
    images: product.images?.slice(0, 1),
    attributes: product.attributes?.filter(
      (attr) => attr.filterable && attr.filterGroup?.trim(),
    ),
  };
}

/** Legacy mock mapper for static catalogue data. */
function mapMockProduct(p: Product): Product {
  const categorySlug =
    typeof p.category === "object" && p.category
      ? p.category.slug
      : String(p.category);
  return {
    ...p,
    id: p.id,
    category: {
      slug: categorySlug,
      title: categorySlug,
    },
    subcategory: p.subcategory ?? null,
    attributes: p.attributes ?? [],
    variants: p.variants.map((v) => ({
      ...v,
      id: v.variantId ?? v.id,
      sellingUnit: v.sellingUnit ?? "other",
      quantityValue: v.quantityValue ?? null,
      available: v.available ?? true,
      stockQty: v.stockQty ?? 0,
      sku: v.sku ?? `${p.slug}-${v.id}`,
    })),
  };
}

function productSelect(detailSchema: boolean) {
  const detailColumns = detailSchema
    ? "shipping_title, shipping_note, highlights, tags,"
    : "";
  const definitionColumns = detailSchema
    ? "key, label, data_type, filterable, filter_group"
    : "key, label, data_type";
  return `
  id, slug, name, description, long_description, spice_note, dietary,
  badge, tagline, rating, review_count, seo_title, seo_description,
  featured, seasonal, origin, shelf_life, ingredients,
  sort_order, thali_image_path,
  ${detailColumns}
  categories ( slug, title ),
  subcategories ( slug, title ),
  product_variants (
    id, label, sku, price_paise, mrp_paise, stock_qty, sort_order,
    available, selling_unit, quantity_value
  ),
  product_images ( storage_path, alt, sort_order ),
  product_attribute_values (
    value_text, value_number, value_boolean, value_json,
    attribute_definitions ( ${definitionColumns} )
  )
`;
}

/**
 * Embed filters only apply to parent rows when the relationship is inner.
 * A plain `categories.slug` filter empties the embed, so every product falls
 * through as namkeen and category pages 404.
 */
function productSelectFiltered(options: {
  category?: boolean;
  subcategory?: boolean;
  detailSchema?: boolean;
}): string {
  let select = productSelect(Boolean(options.detailSchema));
  if (options.category) {
    select = select.replace(
      "categories ( slug, title )",
      "categories!inner ( slug, title )",
    );
  }
  if (options.subcategory) {
    select = select.replace(
      "subcategories ( slug, title )",
      "subcategories!inner ( slug, title )",
    );
  }
  return select;
}

/**
 * When Supabase is configured: DB only (empty on error, never mock).
 * When offline: static catalogue for local demos.
 */
async function getPublishedProductsUncached(): Promise<Product[]> {
  if (!isSupabaseConfigured()) {
    return catalogueProducts.map((p) =>
      mapMockProduct({
        ...p,
        category: {
          slug: String(p.category),
          title: String(p.category),
        },
        attributes: [],
        variants: p.variants.map((v) => ({
          id: v.variantId ?? v.id,
          label: v.label,
          sellingUnit: "other",
          quantityValue: null,
          price: v.price ?? p.price,
          sku: v.sku ?? `${p.slug}-${v.id}`,
          stockQty: v.stockQty ?? 0,
          available: true,
          variantId: v.variantId ?? v.id,
        })),
      } as Product),
    );
  }

  const supabase = createPublicClient();
  const detailSchema = await productDetailSchemaReady(supabase);
  const { data, error } = await supabase
    .from("products")
    .select(productSelect(detailSchema))
    .eq("published", true)
    .order("sort_order")
    .order("name");

  if (error || !data?.length) return [];
  return (data as unknown as DbProductRow[])
    .map(mapDbProduct)
    .map(toListingProduct);
}

async function getProductBySlugUncached(
  slug: string,
): Promise<Product | undefined> {
  if (!isSupabaseConfigured()) {
    const p = mockGetBySlug(slug);
    if (!p) return undefined;
    return mapMockProduct({
      ...p,
      category: { slug: String(p.category), title: String(p.category) },
      attributes: [],
      variants: p.variants.map((v) => ({
        id: v.variantId ?? v.id,
        label: v.label,
        sellingUnit: "other" as const,
        quantityValue: null,
        price: v.price ?? p.price,
        sku: v.sku ?? `${p.slug}-${v.id}`,
        stockQty: v.stockQty ?? 0,
        available: true,
        variantId: v.variantId ?? v.id,
      })),
    } as Product);
  }

  const supabase = createPublicClient();
  const detailSchema = await productDetailSchemaReady(supabase);
  const { data, error } = await supabase
    .from("products")
    .select(productSelect(detailSchema))
    .eq("slug", slug)
    .eq("published", true)
    .maybeSingle();

  if (error || !data) return undefined;
  return mapDbProduct(data as unknown as DbProductRow);
}

async function getProductsByCategoryUncached(
  category: string,
): Promise<Product[]> {
  const resolved = resolveCategorySlug(category) ?? category;
  const categorySlugs = categoryQuerySlugs(resolved);

  if (!isSupabaseConfigured()) {
    const allowed = new Set(categorySlugs);
    return catalogueProducts
      .filter((p) => allowed.has(String(p.category)))
      .map((p) =>
        mapMockProduct({
          ...p,
          category: { slug: String(p.category), title: String(p.category) },
          variants: p.variants.map((v) => ({
            id: v.variantId ?? v.id,
            label: v.label,
            sellingUnit: "other" as const,
            quantityValue: null,
            price: v.price ?? p.price,
            sku: v.sku ?? `${p.slug}-${v.id}`,
            stockQty: v.stockQty ?? 0,
            available: true,
            variantId: v.variantId ?? v.id,
          })),
        } as Product),
      );
  }

  const supabase = createPublicClient();
  const detailSchema = await productDetailSchemaReady(supabase);
  const { data, error } = await supabase
    .from("products")
    .select(productSelectFiltered({ category: true, detailSchema }))
    .eq("published", true)
    .in("categories.slug", categorySlugs)
    .order("sort_order")
    .order("name");

  if (error || !data?.length) return [];
  const allowed = new Set(categorySlugs);
  return (data as unknown as DbProductRow[])
    .map(mapDbProduct)
    .filter((product) => allowed.has(productCategorySlug(product)))
    .map(toListingProduct);
}

export type StorefrontChild = {
  slug: string;
  title: string;
};

export type CatalogueSection = {
  slug: string;
  title: string;
  showBakeryMarks: boolean;
  children: StorefrontChild[];
  products: Product[];
};

type PublishedTaxonomySerial = {
  titles: [string, string][];
  children: [string, StorefrontChild[]][];
};

type PublishedTaxonomy = {
  titles: Map<string, string>;
  childrenByCategorySlug: Map<string, StorefrontChild[]>;
};

/**
 * Published category and subcategory titles.
 * Empty when Supabase is unavailable, callers must not fall back to mock catalog data.
 */
async function loadPublishedTaxonomyUncached(): Promise<PublishedTaxonomySerial | null> {
  if (!isSupabaseConfigured()) return null;

  const supabase = createPublicClient();
  const [categoriesResult, subcategoriesResult] = await Promise.all([
    supabase.from("categories").select("id, slug, title").eq("published", true),
    supabase
      .from("subcategories")
      .select("category_id, slug, title, sort_order")
      .eq("published", true)
      .order("sort_order"),
  ]);

  if (
    categoriesResult.error ||
    !categoriesResult.data ||
    subcategoriesResult.error ||
    !subcategoriesResult.data
  ) {
    return null;
  }

  const idToSlug = new Map(
    categoriesResult.data.map((category) => [category.id, category.slug]),
  );
  const titles = new Map(
    categoriesResult.data.map((category) => [category.slug, category.title]),
  );
  const childrenByCategorySlug = new Map<string, StorefrontChild[]>();

  for (const row of subcategoriesResult.data) {
    const parentSlug = idToSlug.get(row.category_id);
    if (!parentSlug) continue;
    const list = childrenByCategorySlug.get(parentSlug) ?? [];
    list.push({ slug: row.slug, title: row.title });
    childrenByCategorySlug.set(parentSlug, list);
  }

  return {
    titles: [...titles.entries()],
    children: [...childrenByCategorySlug.entries()],
  };
}

function childrenForResolvedSlug(
  resolvedSlug: string,
  taxonomy: PublishedTaxonomy,
): StorefrontChild[] {
  return taxonomy.childrenByCategorySlug.get(resolvedSlug) ?? [];
}

/** Subcategory pills for a storefront category. */
export async function getStorefrontCategoryChildren(
  categorySlug: string,
): Promise<StorefrontChild[]> {
  const resolved = resolveCategorySlug(categorySlug) ?? categorySlug;
  const taxonomy = await loadPublishedTaxonomy();
  if (!taxonomy) return [];
  return childrenForResolvedSlug(resolved, taxonomy);
}

/**
 * `/catalogue/gajak` is not a storefront section. Products live under sweets
 * with subcategory slug `gajak`. Also include anything still on the legacy
 * gajak category until that category is unpublished.
 */
async function getGajakListingProducts(): Promise<Product[]> {
  const [moved, legacy] = await Promise.all([
    getProductsBySubcategory(GAJAK_PARENT_SLUG, GAJAK_LISTING_SLUG),
    getProductsByCategory(GAJAK_LISTING_SLUG),
  ]);
  const seen = new Set<string>();
  const products: Product[] = [];
  for (const product of [...moved, ...legacy]) {
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    products.push(product);
  }
  products.sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
  );
  return products;
}

/**
 * Products for a category page, honoring `?sub=`.
 * Subcategories use the subcategory relation.
 * The gajak route lists the gajak subcategory of sweets when no `?sub=` is set.
 */
export async function getCategoryListingProducts(
  categorySlug: string,
  subcategorySlug: string | null,
): Promise<Product[]> {
  const resolved = resolveCategorySlug(categorySlug) ?? categorySlug;
  if (subcategorySlug) {
    return getProductsBySubcategory(resolved, subcategorySlug);
  }
  if (resolved === GAJAK_LISTING_SLUG) return getGajakListingProducts();
  return getProductsByCategory(resolved);
}

/** One block per parent category for /catalogue. Empty groups when Supabase is off. */
export async function getCatalogueOverview(): Promise<CatalogueSection[]> {
  if (!isSupabaseConfigured()) {
    return STOREFRONT_CATALOGUE_SECTIONS.map((section) => ({
      slug: section.slug,
      title: section.title,
      showBakeryMarks: section.slug === "bakery",
      children: [],
      products: [],
    }));
  }

  const [taxonomy, products, tiles] = await Promise.all([
    loadPublishedTaxonomy(),
    getPublishedProducts(),
    getHomeCategoryTiles(),
  ]);

  return tiles.map((tile) => ({
    slug: tile.slug,
    title: tile.title,
    showBakeryMarks: false,
    children: taxonomy ? childrenForResolvedSlug(tile.slug, taxonomy) : [],
    products: products
      .filter((product) => productCategorySlug(product) === tile.slug)
      .slice(0, 4),
  }));
}

async function getProductsBySubcategoryUncached(
  categorySlug: string,
  subcategorySlug: string,
): Promise<Product[]> {
  if (!isSupabaseConfigured()) return [];

  const resolved = resolveCategorySlug(categorySlug) ?? categorySlug;
  const supabase = createPublicClient();
  const detailSchema = await productDetailSchemaReady(supabase);
  const categorySlugs = categoryQuerySlugs(resolved);
  const { data, error } = await supabase
    .from("products")
    .select(
      productSelectFiltered({ category: true, subcategory: true, detailSchema }),
    )
    .eq("published", true)
    .in("categories.slug", categorySlugs)
    .eq("subcategories.slug", subcategorySlug)
    .order("sort_order")
    .order("name");

  if (error || !data?.length) return [];
  const allowedCategories = new Set(categoryQuerySlugs(resolved));
  return (data as unknown as DbProductRow[])
    .map(mapDbProduct)
    .filter((product) => {
      const subSlug =
        product.subcategory && typeof product.subcategory === "object"
          ? product.subcategory.slug
          : null;
      return (
        allowedCategories.has(productCategorySlug(product)) &&
        subSlug === subcategorySlug
      );
    })
    .map(toListingProduct);
}

export async function searchProducts(query: string): Promise<Product[]> {
  if (!isSupabaseConfigured()) {
    const products = catalogueProducts;
    const q = query.trim().toLowerCase();
    if (!q) return products as unknown as Product[];
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q),
    ) as unknown as Product[];
  }

  const q = query.trim();
  if (!q) return getPublishedProducts();

  const supabase = createPublicClient();
  const detailSchema = await productDetailSchemaReady(supabase);
  const { data, error } = await supabase
    .from("products")
    .select(productSelect(detailSchema))
    .eq("published", true)
    .or(`name.ilike.%${q}%,description.ilike.%${q}%`)
    .order("sort_order")
    .order("name")
    .limit(50);

  if (error || !data?.length) return [];
  return (data as unknown as DbProductRow[]).map(mapDbProduct);
}

export async function getVariantSku(productSlug: string, variantId: string) {
  return `${productSlug}-${variantId}`;
}

export async function getRelatedProducts(
  product: Product,
  limit = 4,
): Promise<Product[]> {
  const categoryId = dbSlugToCategoryId(normalizeCategoryRef(product.category).slug);
  const products = await getProductsByCategory(categoryId);
  return products
    .filter((item) => item.id !== product.id)
    .slice(0, limit);
}

export async function getAllVariantSkus(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!isSupabaseConfigured()) {
    for (const p of catalogueProducts) {
      for (const v of p.variants) {
        map.set(`${p.slug}:${v.id}`, `${p.slug}-${v.id}`);
      }
    }
    return map;
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("product_variants")
    .select("id, sku, products(slug)")
    .returns<{ id: string; sku: string; products: { slug: string } }[]>();

  for (const row of data ?? []) {
    map.set(`${row.products.slug}:${row.id}`, row.sku);
  }
  return map;
}

/** Lightweight index for search UI (id/name/slug + price). */
export async function getProductSearchIndex(): Promise<
  { id: string; name: string; slug: string; price: number; description: string }[]
> {
  if (!isSupabaseConfigured()) {
    return catalogueProducts.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      price: p.price,
      description: p.description,
    }));
  }

  // Use service-role client, this runs inside unstable_cache (no request cookies).
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      "id, name, slug, description, product_variants ( price_paise, available )",
    )
    .eq("published", true)
    .order("sort_order")
    .order("name");

  if (error || !data) return [];

  return data.map((row) => {
    const variants = ((row.product_variants ?? []) as unknown as {
      price_paise: number;
      available: boolean;
    }[]).filter((v) => v.available);
    const minPaise =
      variants.length > 0
        ? Math.min(...variants.map((v) => v.price_paise))
        : 0;
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      price: minPaise / 100,
    };
  });
}

export type SpecialAttentionCategory = {
  id: string;
  title: string;
  slug: string;
  href: string;
};

export type CatalogueSpecialtyFilter = CatalogueFilterOption & {
  href: string;
  /** Parent category title shown as a group heading; null for standalone categories. */
  group?: string | null;
};

/** Subcategories (or the category itself when it has none) with live product counts for the catalogue sidebar. */
async function getCatalogueSpecialtyFiltersUncached(): Promise<
  CatalogueSpecialtyFilter[]
> {
  if (!isSupabaseConfigured()) {
    const counts = new Map<string, { label: string; count: number }>();
    for (const product of catalogueProducts) {
      const slug = String(product.category);
      const current = counts.get(slug);
      counts.set(slug, {
        label: current?.label ?? slug,
        count: (current?.count ?? 0) + 1,
      });
    }
    return [...counts.entries()].map(([slug, item]) => ({
      id: slug,
      label: item.label,
      count: item.count,
      href: categoryHref(slug),
    }));
  }

  const supabase = createPublicClient();
  const [categoriesResult, subcategoriesResult, productsResult] =
    await Promise.all([
      supabase
        .from("categories")
        .select("id, slug, title")
        .eq("published", true)
        .order("sort_order"),
      supabase
        .from("subcategories")
        .select("id, category_id, slug, title")
        .eq("published", true)
        .order("sort_order"),
      supabase
        .from("products")
        .select("category_id, subcategory_id")
        .eq("published", true),
    ]);

  const categoryCounts = new Map<string, number>();
  const subCounts = new Map<string, number>();
  for (const row of productsResult.data ?? []) {
    if (row.category_id) {
      categoryCounts.set(row.category_id, (categoryCounts.get(row.category_id) ?? 0) + 1);
    }
    if (row.subcategory_id) {
      subCounts.set(row.subcategory_id, (subCounts.get(row.subcategory_id) ?? 0) + 1);
    }
  }

  const filters: CatalogueSpecialtyFilter[] = [];
  for (const category of categoriesResult.data ?? []) {
    const subs = (subcategoriesResult.data ?? []).filter(
      (sub) => sub.category_id === category.id,
    );
    if (subs.length === 0) {
      filters.push({
        id: category.slug,
        label: category.title,
        count: categoryCounts.get(category.id) ?? 0,
        href: categoryHref(category.slug),
        group: null,
      });
      continue;
    }
    for (const sub of subs) {
      filters.push({
        id: `${category.slug}/${sub.slug}`,
        label: sub.title,
        count: subCounts.get(sub.id) ?? 0,
        href: `${categoryHref(category.slug)}?sub=${sub.slug}`,
        group: category.title,
      });
    }
  }
  return filters;
}

/** Products tagged with a festive tag ("... Special") whose slug matches, e.g. `diwali-special`. */
export async function getFestiveCollection(
  slug: string,
): Promise<{ title: string; products: Product[] } | null> {
  const products = await getPublishedProducts();
  let title: string | null = null;
  const matched = products.filter((product) =>
    (product.tags ?? []).some((tag) => {
      if (!isFestiveTag(tag) || festiveTagSlug(tag) !== slug) return false;
      title ??= tag.trim();
      return true;
    }),
  );
  if (!title || matched.length === 0) return null;
  return { title, products: matched };
}

export type HomeCategoryTile = {
  id: string;
  slug: string;
  title: string;
  href: string;
  image: string | null;
  featured: boolean;
};

/** Published categories for the homepage favourites row. */
async function getHomeCategoryTilesUncached(): Promise<HomeCategoryTile[]> {
  if (!isSupabaseConfigured()) return [];

  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id, slug, title, image_url, featured")
    .eq("published", true)
    .order("sort_order");

  if (error || !data) return [];

  return data.map((category) => ({
    id: category.id,
    slug: category.slug,
    title: category.title,
    href: categoryHref(category.slug),
    image: category.image_url,
    featured: category.featured,
  }));
}

/** Featured categories for storefront navbar + CTA (no cookies, safe in layout). */
async function getSpecialAttentionCategoriesUncached(): Promise<
  SpecialAttentionCategory[]
> {
  if (!isSupabaseConfigured()) return [];

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("categories")
    .select("id, title, slug")
    .eq("published", true)
    .eq("featured", true)
    .order("sort_order");

  if (error || !data) return [];

  return data.map((c) => ({
    id: c.id,
    title: c.title,
    slug: c.slug,
    href: categoryHref(c.slug),
  }));
}

/** `true` / `false` when a category row exists; omitted when there is no row. */
async function loadCategoryPublishEntries(): Promise<[string, boolean][] | null> {
  if (!isSupabaseConfigured()) return null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("categories")
    .select("slug, published");

  if (error || !data) return null;
  return data.map((row) => [row.slug, row.published] as [string, boolean]);
}

function navCategoryIsLive(
  slug: string,
  published: Map<string, boolean>,
): boolean {
  if (published.has(slug)) return published.get(slug) === true;
  return true;
}

/** Primary nav/footer links, omitting categories unpublished in admin. */
export async function getStorefrontNavLinks(): Promise<
  { label: string; href: string; special: boolean }[]
> {
  const published = await getCategoryPublishMap();
  return PRIMARY_NAV_CATEGORIES.filter((category) =>
    published ? navCategoryIsLive(category.slug, published) : true,
  ).map((category) => ({
    label: category.title,
    href: categoryHref(category.slug),
    special: category.special,
  }));
}

/** False when the Gajak category row exists and is unpublished. */
export async function isGajakCategoryPublished(): Promise<boolean> {
  const published = await getCategoryPublishMap();
  if (!published) return true;
  if (!published.has(GAJAK_LISTING_SLUG)) return true;
  return published.get(GAJAK_LISTING_SLUG) === true;
}

// Cached public reads: cookieless + tagged so catalog pages stop hitting
// Postgres on every request. Admin actions call revalidateTag("products" |
// "categories"), see lib/admin/actions.ts, so these windows only bound how
// stale data can get without an admin edit (e.g. stock sold through checkout,
// which checkout itself still enforces).
//
// Keep these long: unstable_cache's revalidate also becomes the ISR interval
// of every page that reads it, and StorefrontChrome (every storefront page)
// reads the category entries. Each ISR regeneration is a billed write.
const CATALOG_REVALIDATE_SECONDS = 3600;
/** Category/taxonomy rows change only through admin actions (tag-invalidated). */
const TAXONOMY_REVALIDATE_SECONDS = 86400;

export const getPublishedProducts = unstable_cache(
  getPublishedProductsUncached,
  ["catalog:published-products"],
  { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ["products"] },
);

export const getProductBySlug = unstable_cache(
  getProductBySlugUncached,
  ["catalog:product-by-slug"],
  { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ["products"] },
);

export const getProductsByCategory = unstable_cache(
  getProductsByCategoryUncached,
  ["catalog:products-by-category"],
  { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ["products", "categories"] },
);

export const getProductsBySubcategory = unstable_cache(
  getProductsBySubcategoryUncached,
  ["catalog:products-by-subcategory"],
  { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ["products", "categories"] },
);

export const getHomeCategoryTiles = unstable_cache(
  getHomeCategoryTilesUncached,
  ["catalog:home-category-tiles"],
  { revalidate: TAXONOMY_REVALIDATE_SECONDS, tags: ["categories"] },
);

export const getCatalogueSpecialtyFilters = unstable_cache(
  getCatalogueSpecialtyFiltersUncached,
  ["catalog:specialty-filters"],
  { revalidate: CATALOG_REVALIDATE_SECONDS, tags: ["products", "categories"] },
);

export const getSpecialAttentionCategories = unstable_cache(
  getSpecialAttentionCategoriesUncached,
  ["catalog:special-attention"],
  { revalidate: TAXONOMY_REVALIDATE_SECONDS, tags: ["categories"] },
);

const loadPublishedTaxonomyCached = unstable_cache(
  loadPublishedTaxonomyUncached,
  ["catalog:taxonomy"],
  { revalidate: TAXONOMY_REVALIDATE_SECONDS, tags: ["categories"] },
);

async function loadPublishedTaxonomy(): Promise<PublishedTaxonomy | null> {
  const data = await loadPublishedTaxonomyCached();
  if (!data) return null;
  return {
    titles: new Map(data.titles),
    childrenByCategorySlug: new Map(data.children),
  };
}

const loadCategoryPublishEntriesCached = unstable_cache(
  loadCategoryPublishEntries,
  ["catalog:category-publish-map"],
  { revalidate: TAXONOMY_REVALIDATE_SECONDS, tags: ["categories"] },
);

/** Slugs + last edit time of published products, for sitemap.xml. */
async function getProductSitemapEntriesUncached(): Promise<
  { slug: string; updatedAt: string | null }[]
> {
  if (!isSupabaseConfigured()) {
    return catalogueProducts.map((p) => ({ slug: p.slug, updatedAt: null }));
  }
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("products")
    .select("slug, updated_at")
    .eq("published", true)
    .order("sort_order");
  if (error || !data) return [];
  return data.map((row) => ({ slug: row.slug, updatedAt: row.updated_at }));
}

export const getProductSitemapEntries = unstable_cache(
  getProductSitemapEntriesUncached,
  ["catalog:sitemap-entries"],
  { revalidate: TAXONOMY_REVALIDATE_SECONDS, tags: ["products"] },
);

/** `true` / `false` when a category row exists; omitted when there is no row. */
export async function getCategoryPublishMap(): Promise<Map<string, boolean> | null> {
  const entries = await loadCategoryPublishEntriesCached();
  return entries ? new Map(entries) : null;
}
