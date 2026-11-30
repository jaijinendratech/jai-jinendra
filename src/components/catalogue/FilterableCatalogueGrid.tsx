"use client";

import { useMemo } from "react";
import { LazyProductGrid } from "@/components/products/LazyProductGrid";
import { CatalogueGiftBanner } from "@/components/catalogue/CatalogueGiftBanner";
import { CataloguePagination } from "@/components/catalogue/CatalogueToolbar";
import { productMatchesAttribute } from "@/lib/catalog/filters";
import type { Product } from "@/types/catalog";

function matchesPrice(product: Product, rangeId: string | null): boolean {
  if (!rangeId) return true;
  const price = product.price;
  switch (rangeId) {
    case "under-250":
      return price < 250;
    case "250-500":
      return price >= 250 && price <= 500;
    case "500-1000":
      return price >= 500 && price <= 1000;
    case "1000-plus":
      return price >= 1000;
    default:
      return true;
  }
}

/**
 * `search` is the URL query string (without "?"). It is passed in rather than
 * read with useSearchParams() so the same grid can be server-rendered as the
 * unfiltered Suspense fallback of a statically cached catalogue page.
 */
export function FilterableCatalogueGrid({
  products,
  search,
}: {
  products: Product[];
  search: string;
}) {
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const attr = searchParams.get("attr");
  const spice = searchParams.get("spice");
  const price = searchParams.get("price");

  const filtered = useMemo(() => {
    return products.filter((product) => {
      if (!productMatchesAttribute(product, attr)) return false;
      if (spice && product.spiceNote !== spice) return false;
      if (!matchesPrice(product, price)) return false;
      return true;
    });
  }, [products, attr, spice, price]);

  return (
    <section className="space-y-8 lg:col-span-9">
      {(attr || spice || price) && filtered.length !== products.length ? (
        <p className="text-sm text-on-surface-variant">
          Showing {filtered.length} of {products.length} products
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-outline-variant/30 bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">
          No products match these filters.{" "}
          <a href="?" className="font-semibold text-primary hover:underline">
            Clear filters
          </a>
        </p>
      ) : (
        <LazyProductGrid
          products={filtered}
          initialCount={8}
          pageSize={8}
          priorityCount={4}
          midAfter={6}
          className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4"
          midSlot={<CatalogueGiftBanner />}
        />
      )}

      <CataloguePagination shown={filtered.length} total={filtered.length} />
    </section>
  );
}
