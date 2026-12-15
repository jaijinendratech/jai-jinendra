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

  const pill =
    "flex h-10 items-center justify-center gap-2 rounded-full border border-black/5 bg-white px-3 shadow-[0_6px_20px_rgba(0,0,0,0.18)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(0,0,0,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:h-12 md:px-4";

  return (
    <nav
      aria-label="Order on delivery apps"
      className={cn(
        "fixed right-3 z-40 flex flex-col items-end gap-2 md:right-6 md:bottom-6",
        onProductPage
          ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
          : "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
      )}
    >
      <a
        href={SWIGGY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={pill}
        aria-label="Order on Swiggy (opens in a new tab)"
      >
        <Image
          src="/brand/swiggy-com-logo.svg"
          alt=""
          width={28}
          height={28}
          unoptimized
          className="h-6 w-6 rounded-md md:h-7 md:w-7"
        />
        <span className="hidden text-sm font-semibold text-[#ff5200] md:inline">
          Order on Swiggy
        </span>
      </a>
      <a
        href={ZOMATO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={pill}
        aria-label="Order on Zomato (opens in a new tab)"
      >
        <span className="hidden text-sm font-semibold text-on-surface md:inline">
          Order on
        </span>
        <Image
          src="/brand/zomato-seeklogo.svg"
          alt=""
          width={70}
          height={15}
          unoptimized
          className="h-3.5 w-auto md:h-4"
        />
      </a>
    </nav>
  );
}
