"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { trackMetaPageView } from "@/lib/meta/pixel";

/**
 * Loads the Meta Pixel and records a PageView on every client navigation.
 * Admin routes are skipped. Renders nothing; safe in the static root layout.
 */
export function MetaPixel() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    if (last.current === pathname) return;
    last.current = pathname;
    trackMetaPageView();
  }, [pathname]);

  return null;
}
