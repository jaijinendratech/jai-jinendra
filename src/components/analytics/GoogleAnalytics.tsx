"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { trackGaPageView } from "@/lib/analytics/ga";

/**
 * Loads Google Analytics 4 (when NEXT_PUBLIC_GA_MEASUREMENT_ID is set) and
 * records a page_view on every client navigation. Admin routes are skipped.
 */
export function GoogleAnalytics() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    if (last.current === pathname) return;
    last.current = pathname;
    trackGaPageView();
  }, [pathname]);

  return null;
}
