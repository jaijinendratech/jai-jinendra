import { getPublishedProducts } from "@/lib/catalog/queries";
import { PRODUCT_PLACEHOLDER_IMAGE } from "@/lib/catalog/placeholder";
import { getSiteUrl } from "@/lib/env";
import { htmlToPlainText } from "@/lib/sanitize-html";
import type { Product } from "@/types/catalog";

/**
 * Product feed for Meta Commerce Manager (Catalog → Data sources → Data feed,
 * scheduled URL). One row per variant; `id` is the variant UUID, which is the
 * same content id the Pixel and Conversions API send, so catalog (dynamic)
 * ads can match viewers and buyers to products.
 *
 * Rendered per request and cached at the CDN (not ISR) so a daily fetch by
 * Meta costs one function call rather than hourly regenerations.
 */
export const dynamic = "force-dynamic";

const COLUMNS = [
  "id",
  "item_group_id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "sale_price",
  "link",
  "image_link",
  "additional_image_link",
  "brand",
  "product_type",
  "inventory",
] as const;

function csvCell(value: string | number | null | undefined) {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function absolute(base: string, src: string | undefined) {
  const path = src || PRODUCT_PLACEHOLDER_IMAGE;
  return /^https?:\/\//i.test(path) ? path : `${base}${path.startsWith("/") ? "" : "/"}${path}`;
}

function money(rupees: number) {
  return `${rupees.toFixed(2)} INR`;
}

function categoryTitle(product: Product) {
  return typeof product.category === "string"
    ? product.category
    : product.category.title;
}

export async function GET() {
  const base = getSiteUrl();
  const products = await getPublishedProducts();
  const rows: string[] = [COLUMNS.join(",")];

  for (const product of products) {
    const description =
      htmlToPlainText(product.description).slice(0, 5000) || product.name;
    const extraImages = (product.images ?? [])
      .map((img) => img.src)
      .filter((src) => src && src !== product.image)
      .slice(0, 10)
      .map((src) => absolute(base, src))
      .join(",");

    for (const variant of product.variants) {
      const price = variant.price ?? product.price;
      const mrp = variant.originalPrice ?? product.originalPrice;
      const onSale = mrp != null && mrp > price;
      const stock = variant.stockQty;
      const inStock =
        variant.available !== false && (stock === undefined || stock > 0);
      const title =
        product.variants.length > 1 || variant.label
          ? `${product.name} - ${variant.label}`
          : product.name;

      const record: Record<(typeof COLUMNS)[number], string | number | undefined> = {
        id: variant.id,
        item_group_id: product.id,
        title: title.slice(0, 200),
        description,
        availability: inStock ? "in stock" : "out of stock",
        condition: "new",
        price: money(onSale ? mrp : price),
        sale_price: onSale ? money(price) : "",
        link: `${base}/products/${product.slug}`,
        image_link: absolute(base, product.image),
        additional_image_link: extraImages,
        brand: "Jai Jinendra",
        product_type: categoryTitle(product),
        inventory: stock ?? "",
      };
      rows.push(COLUMNS.map((col) => csvCell(record[col])).join(","));
    }
  }

  return new Response(rows.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
