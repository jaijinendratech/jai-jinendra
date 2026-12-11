import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({
  default: (props: { src: string; alt: string }) => createElement("img", { src: props.src, alt: props.alt }),
}));

import { HeroCarousel } from "@/components/home/HeroCarousel";
import { PageHeroCarousel } from "@/components/shared/PageHeroCarousel";
import { bannerLink } from "@/lib/hero-banner";
import { heroSlideSchema } from "@/lib/validation/schemas";

describe("bannerLink", () => {
  it.each([
    ["/catalogue/sweets", { href: "/catalogue/sweets", external: false }],
    ["  /combos ", { href: "/combos", external: false }],
    ["https://wa.me/919828802188", { href: "https://wa.me/919828802188", external: true }],
  ])("accepts %s", (input, expected) => {
    expect(bannerLink(input)).toEqual(expected);
  });

  it.each(["", "   ", "javascript:alert(1)", "//evil.com", "catalogue/sweets", "ftp://x.y", "data:text/html,hi"])(
    "rejects %j",
    (input) => {
      expect(bannerLink(input)).toBeNull();
    },
  );
});

describe("heroSlideSchema href", () => {
  const base = { id: "s1", src: "/images/a.png", alt: "Offer" };
  it("keeps a valid link and drops an empty one", () => {
    expect(heroSlideSchema.parse({ ...base, href: "/sweets" }).href).toBe("/sweets");
    expect(heroSlideSchema.parse({ ...base, href: "" }).href).toBeUndefined();
    expect(heroSlideSchema.parse(base).href).toBeUndefined();
  });
  it("rejects unsafe links", () => {
    expect(heroSlideSchema.safeParse({ ...base, href: "javascript:alert(1)" }).success).toBe(false);
  });
});

describe("carousels render clickable slides", () => {
  const slides = [
    { id: "a", src: "/a.png", alt: "Diwali hampers", href: "/hampers" },
    { id: "b", src: "/b.png", alt: "No link" },
    { id: "c", src: "/c.png", alt: "Order on WhatsApp", href: "https://wa.me/919828802188" },
  ];

  it("home carousel links the visible slide and keeps hidden ones out of tab order", () => {
    const html = renderToStaticMarkup(createElement(HeroCarousel, { slides }));
    expect(html).toMatch(/<a[^>]*href="\/hampers"[^>]*>/);
    expect(html).toMatch(/<a[^>]*aria-label="Diwali hampers"[^>]*tabindex="0"|<a[^>]*tabindex="0"[^>]*aria-label="Diwali hampers"/);
    expect(html).toMatch(/href="https:\/\/wa\.me\/919828802188"[^>]*target="_blank"[^>]*rel="noopener noreferrer"|target="_blank"[^>]*href="https:\/\/wa\.me/);
    expect(html.match(/<a /g)).toHaveLength(2); // the slide without href has no link
    expect(html).toMatch(/tabindex="-1"/);
  });

  it("page carousels (sweets, kachoris, hampers, combos) link slides too", () => {
    const html = renderToStaticMarkup(createElement(PageHeroCarousel, { slides, label: "Sweets" }));
    expect(html).toMatch(/href="\/hampers"/);
    expect(html).toMatch(/href="https:\/\/wa\.me/);
  });
});
