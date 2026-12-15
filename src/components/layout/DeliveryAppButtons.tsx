"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const SWIGGY_URL =
  "https://www.swiggy.com/city/kota/jai-jinendra-sweets-and-namkeens-jhalawar-road-dhanmandi-rest86538";
const ZOMATO_URL =
  "https://www.zomato.com/kota/jai-jinendra-sweets-namkeen-dhanmandi/order";

/**
 * Floating "Order on Swiggy / Zomato" buttons, bottom-right on every
 * storefront page. Hidden during checkout so it never pulls a shopper out
 * mid-payment; lifted on product pages to clear the mobile add-to-cart bar.
 */
export function DeliveryAppButtons() {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/checkout")) return null;
  const onProductPage = pathname.startsWith("/products/");

  const circle =
    "flex h-12 w-12 items-center justify-center overflow-hidden rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.22)] ring-2 ring-white transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(0,0,0,0.26)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:h-14 md:w-14";

  return (
    <nav
      aria-label="Order on delivery apps"
      className={cn(
        "fixed right-3 z-40 flex flex-col items-center gap-2.5 md:right-6 md:bottom-6",
        onProductPage
          ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
          : "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
      )}
    >
      <a
        href={SWIGGY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`${circle} bg-[#ff5200]`}
        aria-label="Order on Swiggy (opens in a new tab)"
        title="Order on Swiggy"
      >
        {/* Logo is a rounded orange square; scaled so the circle clips its corners. */}
        <Image
          src="/brand/swiggy-com-logo.svg"
          alt=""
          width={56}
          height={56}
          unoptimized
          className="h-full w-full scale-[1.15]"
        />
      </a>
      <a
        href={ZOMATO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`${circle} bg-[#e23744]`}
        aria-label="Order on Zomato (opens in a new tab)"
        title="Order on Zomato"
      >
        {/* Red wordmark turned white on Zomato red, like its app icon. */}
        <Image
          src="/brand/zomato-seeklogo.svg"
          alt=""
          width={44}
          height={10}
          unoptimized
          className="w-9 brightness-0 invert md:w-10"
        />
      </a>
    </nav>
  );
}
