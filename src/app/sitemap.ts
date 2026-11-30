import type { MetadataRoute } from "next";
import { preferredCataloguePath } from "@/lib/catalog/aliases";
import { getProductSitemapEntries } from "@/lib/catalog/queries";
import { getSiteUrl } from "@/lib/env";

const STATIC_PATHS = [
  "",
  "/catalogue",
  preferredCataloguePath("namkeen"),
  preferredCataloguePath("sweets"),
  preferredCataloguePath("kachoris"),
  preferredCataloguePath("gifting"),
  preferredCataloguePath("bakery"),
  preferredCataloguePath("gajak"),
  "/catering",
  "/sweets",
  "/kachoris",
  "/hampers",
  "/combos",
  "/about",
  "/achievement",
  "/heritage",
  "/purity",
  "/freshness",
  "/outlets",
  "/corporate",
  "/contact",
  "/support",
  "/track-order",
  "/shipping-returns",
  "/refund-return-policy",
  "/terms",
  "/terms-privacy",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getSiteUrl();
  // Slugs + updated_at only (not the full catalogue), cached and tagged.
  const products = await getProductSitemapEntries();

  // No lastModified on static pages: stamping "now" on every generation tells
  // crawlers everything changed and invites full recrawls.
  const staticRoutes = [...new Set(STATIC_PATHS)].map((path) => ({
    url: `${base}${path}`,
    changeFrequency: "weekly" as const,
    priority: path === "" ? 1 : path.startsWith("/products") ? 0.8 : 0.7,
  }));

  const productRoutes = products.map((product) => ({
    url: `${base}/products/${product.slug}`,
    ...(product.updatedAt ? { lastModified: new Date(product.updatedAt) } : {}),
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));

  return [...staticRoutes, ...productRoutes];
}
