"use client";

import { useSearchParams } from "next/navigation";
import { CatalogueFilters } from "@/components/catalogue/CatalogueFilters";
import {
  CategoryPillRow,
  hrefWithSub,
} from "@/components/catalogue/CategoryPillRow";
import { FilterableCatalogueGrid } from "@/components/catalogue/FilterableCatalogueGrid";
import type { CatalogueSpecialtyFilter, StorefrontChild } from "@/lib/catalog/queries";
import type { PriceRangeOption, Product } from "@/types/catalog";

export type CategoryCatalogueProps = {
  /** Every product in the category; `?sub=` narrows it here, in the browser. */
  products: Product[];
  subcategories: StorefrontChild[];
  /** `/catalogue/<category>` as requested, used for pill and filter links. */
  pathname: string;
  pillLabel: string;
  specialty: CatalogueSpecialtyFilter[];
  prices: PriceRangeOption[];
  activeSlug: string;
};

/**
 * Category listing driven by the URL query (`sub`, `attr`, `spice`, `price`).
 *
 * The page itself never reads searchParams, so it stays a statically cached
 * (ISR) page instead of a server render per visit. Wrap this in <Suspense>
 * with <CategoryCatalogueView search="" /> as the fallback: the prerendered
 * HTML then carries the full, unfiltered grid, and the browser swaps in the
 * filtered view.
 */
export function CategoryCatalogue(props: CategoryCatalogueProps) {
  const searchParams = useSearchParams();
  return <CategoryCatalogueView {...props} search={searchParams.toString()} />;
}

export function CategoryCatalogueView({
  products,
  subcategories,
  pathname,
  pillLabel,
  specialty,
  prices,
  activeSlug,
  search,
}: CategoryCatalogueProps & { search: string }) {
  const params = new URLSearchParams(search);
  const requestedSub = params.get("sub")?.trim() || null;
  // Same rule the server applied before: an unknown `sub` shows the whole category.
  const activeSub =
    requestedSub && subcategories.some((child) => child.slug === requestedSub)
      ? requestedSub
      : null;
  const scoped = activeSub
    ? products.filter((product) => product.subcategory?.slug === activeSub)
    : products;

  const query = Object.fromEntries(params.entries());
  const pills =
    subcategories.length === 0
      ? []
      : [
          {
            key: "all",
            label: "All",
            href: hrefWithSub(pathname, query, null),
            active: !activeSub,
          },
          ...subcategories.map((child) => ({
            key: child.slug,
            label: child.title,
            href: hrefWithSub(pathname, query, child.slug),
            active: activeSub === child.slug,
          })),
        ];

  return (
    <>
      <CategoryPillRow label={pillLabel} pills={pills} className="mb-6" />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <CatalogueFilters
          specialty={specialty}
          products={scoped}
          prices={prices}
          activeSlug={activeSlug}
          pathname={pathname}
          search={search}
        />
        <FilterableCatalogueGrid products={scoped} search={search} />
      </div>
    </>
  );
}
