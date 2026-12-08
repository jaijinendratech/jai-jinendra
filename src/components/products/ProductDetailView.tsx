"use client";

import Link from "next/link";
import { Check, ChevronDown, Minus, Plus, ShieldCheck, Truck } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@heroui/react";
import { LazyProductGrid } from "@/components/products/LazyProductGrid";
import { ProductGallery } from "@/components/products/ProductGallery";
import { Breadcrumbs } from "@/components/shared/Breadcrumbs";
import { SafeHtml } from "@/components/shared/SafeHtml";
import { useCart } from "@/lib/cart/use-cart";
import { toast } from "@heroui/react";
import { productTagLabels } from "@/lib/catalog/tags";
import { formatINR } from "@/lib/format";
import { trackMeta } from "@/lib/meta/pixel";
import type { Product } from "@/types/catalog";
import { purityFilters, spiceFilters } from "@/data/catalogue";

function hallmarkLabels(product: Product): string[] {
  return (product.attributes ?? [])
    .filter((attr) => attr.dataType === "boolean" && attr.value === true)
    .map((attr) => attr.label);
}

function spiceNoteLabel(note: string): string {
  const key = note.trim().toLowerCase();
  return spiceFilters.find((item) => item.id === key)?.label ?? note;
}

function dietaryLabels(tags: string[]): string[] {
  return tags
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => {
      const key = tag.toLowerCase();
      return (
        purityFilters.find(
          (item) => item.id === key || item.label.toLowerCase() === key,
        )?.label ?? tag
      );
    });
}

function AccordionBlock({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b border-outline-variant/25">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 py-3.5 text-left"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="text-sm font-bold text-on-surface">{title}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-on-surface-variant transition ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open ? <div className="pb-4">{children}</div> : null}
    </div>
  );
}

/**
 * Short description for mobile: keeps the intro copy but drops the trailing
 * ingredient / storage / origin bullet list that admin copy often appends.
 */
function introOnly(html: string): string {
  const cut = html.search(/<(ul|ol)[\s>]|<p>\s*[•\-*]|(?:<br\s*\/?>|\n)\s*[•\-*]\s/i);
  return cut > 0 ? html.slice(0, cut).trim() : html;
}

export function ProductDetailView({
  product,
  related,
  categoryLabel,
  categoryHref,
}: {
  product: Product;
  related: Product[];
  categoryLabel: string;
  categoryHref: string;
}) {
  const router = useRouter();
  const { updateItem } = useCart();
  const [activeVariant, setActiveVariant] = useState(product.variants[0]?.id);
  const [quantity, setQuantity] = useState(1);
  const [cartError, setCartError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const activeVariantData = useMemo(
    () => product.variants.find((v) => v.id === activeVariant),
    [activeVariant, product.variants],
  );

  const unitPrice = useMemo(() => {
    return (
      product.variants.find((variant) => variant.id === activeVariant)?.price ??
      product.price
    );
  }, [activeVariant, product]);

  const struckPrice = activeVariantData?.originalPrice ?? product.originalPrice;
  const showStruck = struckPrice != null && struckPrice > unitPrice;
  const highlights = (product.highlights ?? []).filter(Boolean);
  const tags = productTagLabels(product);
  const hallmarks = hallmarkLabels(product);
  const spiceLabel = product.spiceNote?.trim()
    ? spiceNoteLabel(product.spiceNote)
    : null;
  const dietLabels = dietaryLabels(product.dietary ?? []);
  const showDietBlock = Boolean(spiceLabel || dietLabels.length || hallmarks.length);
  const showShipping = Boolean(product.shippingTitle || product.shippingNote);
  const showFreshness = Boolean(product.shelfLife || product.origin);

  // Meta ViewContent once per product (variant switches are not new views).
  useEffect(() => {
    const variant = product.variants[0];
    if (!variant) return;
    const price = variant.price ?? product.price;
    trackMeta("ViewContent", {
      currency: "INR",
      value: price,
      content_type: "product",
      content_ids: [variant.id],
      content_name: product.name,
      content_category:
        typeof product.category === "string"
          ? product.category
          : product.category.title,
      contents: [{ id: variant.id, quantity: 1, item_price: price }],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  const shortDescription = introOnly(product.description);
  const longCopy = product.longDescription ?? product.description;

  async function addToCart(redirectToCheckout = false) {
    if (!activeVariant) return;
    setAdding(true);
    setCartError(null);
    try {
      const sku =
        activeVariantData?.sku ?? `${product.slug}-${activeVariant}`;
      await updateItem({ sku, qty: quantity });
      toast.success("Added to cart", { description: product.name });
      if (redirectToCheckout) router.push("/checkout");
      else router.push("/cart");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not add to cart";
      setCartError(message);
      toast.danger(message);
    } finally {
      setAdding(false);
    }
  }

  const purchaseDisabled = adding || activeVariantData?.stockQty === 0;

  return (
    <main className="container-jj pb-24 pt-4 md:py-10 md:pb-10">
      <div className="hidden md:block">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "Catalogue", href: "/catalogue" },
            { label: categoryLabel, href: categoryHref },
            { label: product.name },
          ]}
        />
      </div>
      <div className="mb-3 md:hidden">
        <Link
          href={categoryHref}
          className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
        >
          ← {categoryLabel}
        </Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 lg:gap-10">
        <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-6 lg:self-start">
          <ProductGallery
            key={product.id}
            images={product.images}
            image={product.image}
            alt={product.imageAlt ?? product.name}
            badges={tags}
          />
          {highlights.length > 0 ? (
            <ul
              className="mt-4 flex flex-wrap gap-2"
              aria-label="Product highlights"
            >
              {highlights.map((item) => (
                <li
                  key={item}
                  className="inline-flex items-center gap-1.5 rounded-full border border-secondary/20 bg-secondary-container/30 px-3 py-1.5 text-xs font-semibold text-on-secondary-container"
                >
                  <Check className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="veg-mark" aria-hidden>
              <span className="veg-mark-dot" />
            </span>
            <span className="label-sm uppercase tracking-widest text-secondary">
              {product.tagline ?? "100% Shuddh Pure Veg"}
            </span>
          </div>

          <h1 className="mt-2 text-2xl font-semibold text-on-surface md:mt-3 md:text-4xl">
            {product.name}
          </h1>

          {dietLabels.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {dietLabels.map((label) => (
                <span
                  key={label}
                  className="rounded-full border border-secondary/20 bg-secondary-container/40 px-2.5 py-1 text-[11px] font-semibold text-on-secondary-container"
                >
                  {label}
                </span>
              ))}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-baseline gap-2 md:mt-5 md:gap-3">
            <p className="price text-2xl font-bold text-on-surface md:text-3xl">
              {formatINR(unitPrice)}
            </p>
            {showStruck && struckPrice ? (
              <>
                <p className="price text-sm text-outline line-through">
                  {formatINR(struckPrice)}
                </p>
                {product.discountLabel ? (
                  <span className="rounded bg-secondary-container/50 px-2 py-0.5 text-xs font-bold text-on-secondary-container">
                    {product.discountLabel}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>

          {/* Mobile: short description */}
          <div className="mt-3 md:hidden">
            <SafeHtml
              html={shortDescription}
              className="text-sm leading-6 text-on-surface-variant"
            />
          </div>

          {/* Desktop: full long description */}
          <SafeHtml
            html={longCopy}
            className="mt-3 hidden max-w-xl text-sm leading-6 text-on-surface-variant md:mt-3 md:block md:text-base md:leading-7"
          />

          {product.variants.length > 0 ? (
            <div className="mt-5 md:mt-6">
              <p className="text-xs font-bold uppercase tracking-wider text-on-surface">
                Pack Size
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setActiveVariant(variant.id)}
                    className={`rounded border px-3 py-2 text-xs font-bold ${
                      activeVariant === variant.id
                        ? "border-[#F4A06A] bg-[#F4A06A] text-white"
                        : "border-outline-variant/40 bg-white text-on-surface-variant hover:border-primary"
                    }`}
                  >
                    {variant.label}
                    {variant.price ? (
                      <span className="price ml-2 hidden font-semibold opacity-80 sm:inline">
                        {formatINR(variant.price)}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              {activeVariantData?.stockQty === 0 ? (
                <p
                  className="mt-2 text-sm font-semibold text-error"
                  role="status"
                  aria-live="polite"
                >
                  Out of stock
                </p>
              ) : null}
            </div>
          ) : null}

          {cartError ? (
            <p className="mt-4 rounded-lg border border-error/30 bg-error-container/40 px-3 py-2 text-sm text-error">
              {cartError}
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-3 md:mt-6">
            <div className="inline-flex h-11 items-stretch overflow-hidden rounded border border-outline-variant/40 bg-white md:h-12">
              <button
                type="button"
                aria-label="Decrease quantity"
                className="flex w-11 items-center justify-center text-on-surface hover:bg-surface-container-low"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="numeric flex min-w-12 items-center justify-center border-x border-outline-variant/40 text-sm font-bold">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                className="flex w-11 items-center justify-center text-on-surface hover:bg-surface-container-low"
                onClick={() => setQuantity((q) => q + 1)}
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {/* Desktop purchase buttons */}
            <Button
              type="button"
              isDisabled={purchaseDisabled}
              onClick={() => void addToCart(false)}
              className="hidden h-12 min-h-12 flex-1 rounded bg-primary-container px-6 text-sm font-semibold text-white hover:bg-primary sm:flex-none sm:min-w-48 md:inline-flex"
            >
              {adding ? "Adding…" : "Add to Cart"} , {" "}
              <span className="price">{formatINR(unitPrice * quantity)}</span>
            </Button>
            <Button
              type="button"
              isDisabled={purchaseDisabled}
              onClick={() => void addToCart(true)}
              className="hidden h-12 min-h-12 rounded border border-primary bg-transparent px-5 text-sm font-semibold text-primary hover:bg-primary/5 md:inline-flex"
            >
              Buy Now
            </Button>
          </div>

          {showShipping || showFreshness ? (
            <div
              className={`mt-5 grid gap-2.5 md:mt-6 md:gap-3 ${
                showShipping && showFreshness ? "sm:grid-cols-2" : ""
              }`}
            >
              {showShipping ? (
                <div className="flex items-start gap-3 rounded-lg border border-outline-variant/20 p-3">
                  <Truck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <div>
                    {product.shippingTitle ? (
                      <p className="text-xs font-bold text-on-surface">
                        {product.shippingTitle}
                      </p>
                    ) : null}
                    {product.shippingNote ? (
                      <p className="text-xs text-on-surface-variant">
                        {product.shippingNote}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {showFreshness ? (
                <div className="flex items-start gap-3 rounded-lg border border-outline-variant/20 p-3">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-secondary" aria-hidden />
                  <div>
                    {product.shelfLife ? (
                      <p className="text-xs font-bold text-on-surface">
                        {product.shelfLife}
                      </p>
                    ) : null}
                    {product.origin ? (
                      <p className="text-xs text-on-surface-variant">
                        Origin: {product.origin}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Mobile: details as accordions; desktop: open cards */}
          <div className="mt-6 md:hidden">
            {product.longDescription && longCopy !== product.description ? (
              <AccordionBlock title="Full Description">
                <SafeHtml
                  html={longCopy}
                  className="text-sm leading-6 text-on-surface-variant"
                />
              </AccordionBlock>
            ) : null}
            {spiceLabel ? (
              <AccordionBlock title="Spice note">
                <p className="text-xs text-on-surface-variant">{spiceLabel}</p>
              </AccordionBlock>
            ) : null}
            {dietLabels.length ? (
              <AccordionBlock title="Dietary tags" defaultOpen>
                <ul className="space-y-1.5 text-xs text-on-surface-variant">
                  {dietLabels.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </AccordionBlock>
            ) : null}
            {hallmarks.length ? (
              <AccordionBlock title="Dietary Hallmarks">
                <ul className="space-y-1.5 text-xs text-on-surface-variant">
                  {hallmarks.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </AccordionBlock>
            ) : null}
            {product.ingredients?.length ? (
              <AccordionBlock title="Key Ingredients">
                <ul className="space-y-1.5 text-xs text-on-surface-variant">
                  {product.ingredients.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </AccordionBlock>
            ) : null}
          </div>

          {showDietBlock || product.ingredients?.length ? (
            <div className="mt-8 hidden gap-4 sm:grid-cols-2 md:grid">
              {showDietBlock ? (
                <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-4">
                  <h2 className="text-sm font-bold text-on-surface">Taste & diet</h2>
                  <ul className="mt-2 space-y-1.5 text-xs text-on-surface-variant">
                    {spiceLabel ? <li>• Spice note: {spiceLabel}</li> : null}
                    {dietLabels.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                    {hallmarks.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {product.ingredients?.length ? (
                <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-4">
                  <h2 className="text-sm font-bold text-on-surface">Key Ingredients</h2>
                  <ul className="mt-2 space-y-1.5 text-xs text-on-surface-variant">
                    {product.ingredients.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {related.length > 0 ? (
        <section className="mt-10 border-t border-outline-variant/20 pt-8 md:mt-16 md:pt-10">
          <div className="mb-4 flex items-end justify-between gap-4 md:mb-6">
            <div>
              <p className="label-sm uppercase tracking-widest text-primary">You May Also Love</p>
              <h2 className="font-display mt-1 text-xl font-semibold text-on-surface md:text-2xl">
                <span className="md:hidden">Related picks</span>
                <span className="hidden md:inline">Related from this collection</span>
              </h2>
            </div>
            <Link
              href={categoryHref}
              className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              <span className="md:hidden">View all</span>
              <span className="hidden md:inline">View collection</span>
            </Link>
          </div>
          <LazyProductGrid
            products={related}
            initialCount={4}
            pageSize={4}
            priorityCount={0}
            className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4"
          />
        </section>
      ) : null}

      {/* Sticky mobile purchase bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant/30 bg-surface/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md md:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-2">
          <div className="min-w-0 shrink-0 pr-1">
            <p className="price text-base font-bold leading-none text-on-surface">
              {formatINR(unitPrice * quantity)}
            </p>
            <p className="mt-0.5 text-[10px] text-on-surface-variant">
              {quantity > 1 ? `${quantity} × ${formatINR(unitPrice)}` : "Incl. pack size"}
            </p>
          </div>
          <Button
            type="button"
            isDisabled={purchaseDisabled}
            onClick={() => void addToCart(false)}
            className="h-11 min-h-11 flex-1 rounded-lg bg-primary-container text-sm font-semibold text-white hover:bg-primary"
          >
            {adding ? "Adding…" : "Add to Cart"}
          </Button>
          <Button
            type="button"
            isDisabled={purchaseDisabled}
            onClick={() => void addToCart(true)}
            className="h-11 min-h-11 rounded-lg border border-primary bg-transparent px-3 text-sm font-semibold text-primary hover:bg-primary/5"
          >
            Buy
          </Button>
        </div>
      </div>
    </main>
  );
}
