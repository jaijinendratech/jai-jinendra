import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import { Analytics } from "@vercel/analytics/next";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { AppToastProvider } from "@/components/shared/AppToastProvider";
import { SearchParamToasts } from "@/components/shared/SearchParamToasts";
import { siteConfig } from "@/data/home";
import { getSiteUrl } from "@/lib/env";
import "./globals.css";

/*
 * Self-hosted (latin, variable weight) instead of next/font/google: Google now
 * serves font URLs with "&" in them to Next's fetcher, which Turbopack fails
 * to resolve ("next/font/google queries have exactly one entry"), breaking
 * dev and builds. Local files also mean builds never depend on Google.
 */
const playfair = localFont({
  src: "./fonts/playfair-display-latin-var.woff2",
  variable: "--font-playfair",
  weight: "500 800",
  display: "swap",
  // Admin shell does not use display headings, avoid unused preload warnings.
  preload: false,
  fallback: ["Georgia", "Times New Roman", "serif"],
});

const jakarta = localFont({
  src: "./fonts/plus-jakarta-sans-latin-var.woff2",
  variable: "--font-jakarta",
  weight: "300 700",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});

const googleVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();
// Meta Business Manager → Brand safety → Domains → "Meta-tag verification".
const metaDomainVerification = process.env.META_DOMAIN_VERIFICATION?.trim();

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: `${siteConfig.name} | ${siteConfig.tagline}`,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  keywords: [
    "Jai Jinendra",
    "namkeen",
    "mithai",
    "Rajasthani snacks",
    "gift hampers",
    "pure vegetarian sweets",
    "online namkeen store",
  ],
  authors: [{ name: siteConfig.name }],
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "/",
    siteName: siteConfig.name,
    title: `${siteConfig.name} | ${siteConfig.tagline}`,
    description: siteConfig.description,
  },
  twitter: {
    card: "summary_large_image",
    title: `${siteConfig.name} | ${siteConfig.tagline}`,
    description: siteConfig.description,
  },
  robots: {
    index: true,
    follow: true,
  },
  ...(googleVerification
    ? { verification: { google: googleVerification } }
    : {}),
  ...(metaDomainVerification
    ? { other: { "facebook-domain-verification": metaDomainVerification } }
    : {}),
  // Icons come from the app/ file conventions (favicon.ico, icon.png,
  // apple-icon.png): square, crawlable and multiples of 48px as Google
  // Search requires. Do not point icons at the non-square brand mark.
};

/**
 * Storefront chrome (header/footer) lives in `(storefront)/layout.tsx`; admin
 * and account routes sit outside that group. Keep this layout free of request
 * APIs (headers/cookies) or every page becomes dynamic and uncacheable.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${playfair.variable} ${jakarta.variable} h-full scroll-smooth`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-on-surface antialiased">
        <AppToastProvider />
        <Suspense fallback={null}>
          <SearchParamToasts />
        </Suspense>
        {children}
        <Analytics />
        <MetaPixel />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
