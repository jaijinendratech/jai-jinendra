import { Suspense } from "react";
import {
  CategoryCatalogue,
  CategoryCatalogueView,
} from "@/components/catalogue/CategoryCatalogue";
import { CatalogueSections } from "@/components/catalogue/CatalogueSections";
import { PuritySealCertification } from "@/components/catalogue/PuritySealCertification";
import { Breadcrumbs } from "@/components/shared/Breadcrumbs";
import {
  bakeryUspBadges,
  gajakUspBadges,
  namkeenUspBadges,
  priceRanges,
} from "@/data/catalogue";
import type {
  CatalogueSection,
  CatalogueSpecialtyFilter,
  StorefrontChild,
} from "@/lib/catalog/queries";
import type { CategoryId, Product } from "@/types/catalog";

export function CataloguePageView({
  products = [],
  activeCategory,
  activeCategorySlug = "",
  categoryTitle,
  subcategories = [],
  pathname = "/catalogue",
  sections,
  specialty = [],
}: {
  products?: Product[];
  activeCategory: CategoryId | "all";
  activeCategorySlug?: string;
  categoryTitle?: string;
  /** Subcategory pills; the `?sub=` choice is applied client-side. */
  subcategories?: StorefrontChild[];
  /** Requested listing path, for pill and filter links. */
  pathname?: string;
  sections?: CatalogueSection[];
  specialty?: CatalogueSpecialtyFilter[];
}) {
  const overview = Boolean(sections);
  const uspBadges =
    activeCategorySlug === "bakery"
      ? bakeryUspBadges
      : activeCategorySlug === "namkeen"
        ? namkeenUspBadges
        : activeCategorySlug === "gajak"
          ? gajakUspBadges
          : null;

  const listingProps = {
    products,
    subcategories,
    pathname,
    pillLabel: `${categoryTitle ?? "Category"} sections`,
    specialty,
    prices: priceRanges,
    activeSlug: activeCategorySlug || String(activeCategory),
  };

  return (
    <main className="container-jj py-6 md:py-8">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Collections", href: "/catalogue" },
          {
            label: categoryTitle ?? "All Authentic Namkeens & Delicacies",
          },
        ]}
      />
      {categoryTitle ? null : (
        <h1 className="font-display mt-4 text-2xl font-semibold text-on-surface md:text-4xl">
          All Authentic Namkeens & Delicacies
        </h1>
      )}

      {uspBadges ? <PuritySealCertification items={uspBadges} /> : null}

      {overview && sections ? (
        <CatalogueSections sections={sections} />
      ) : (
        // Fallback is the same listing, unfiltered and server-rendered, so the
        // cached HTML still carries every product for crawlers and first paint.
        <Suspense
          fallback={<CategoryCatalogueView {...listingProps} search="" />}
        >
          <CategoryCatalogue {...listingProps} />
        </Suspense>
      )}
    </main>
  );
}
