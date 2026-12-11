/**
 * Shared hero-carousel frame for 16:9 promotional banners.
 * Keep mobile + desktop on the same ratio so baked-in copy/CTAs stay visible.
 */
export const HERO_BANNER_FRAME_CLASS =
  "relative aspect-[21/9] max-h-[500px] w-full overflow-hidden bg-surface";

/** Image fit: contain keeps full banner art; cream fill matches brand canvas. */
export const HERO_BANNER_IMAGE_CLASS = "object-cover object-center bg-surface";

/**
 * Where a banner click goes. Accepts site paths ("/catalogue/sweets") and
 * absolute http(s) URLs; anything else (empty, "javascript:", "//host") is no
 * link. Shared by the admin validator and the storefront carousels.
 */
export function bannerLink(
  href: string | null | undefined,
): { href: string; external: boolean } | null {
  const value = href?.trim();
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) {
    return { href: value, external: false };
  }
  if (/^https?:\/\/[^\s/]+/i.test(value)) {
    try {
      const url = new URL(value);
      return { href: url.toString(), external: true };
    } catch {
      return null;
    }
  }
  return null;
}
