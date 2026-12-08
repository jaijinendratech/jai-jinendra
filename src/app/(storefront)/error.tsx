"use client";

import { useEffect } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { Button } from "@heroui/react";
import { RefreshCw } from "lucide-react";
import { SITE_UPDATED_RELOAD_KEY } from "@/components/shared/SearchParamToasts";

const RELOAD_GUARD_KEY = "jj:stale-reload-at";
const RELOAD_GUARD_MS = 60_000;

/**
 * True when the page in this tab was built by an older (or newer) deployment
 * than the server it is talking to: a form posted a Server Action id the
 * current build no longer has, or a JS chunk from the old build is gone.
 * Reloading the page is the fix.
 */
function isStaleDeploymentError(error: unknown): boolean {
  if (unstable_isUnrecognizedActionError(error)) return true;
  if (!(error instanceof Error)) return false;
  return /was not found on the server|Failed to find Server Action|ChunkLoadError|Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(
    `${error.name} ${error.message}`,
  );
}

/** Reload once per minute at most, so a persistent error cannot loop. */
function reloadOntoNewDeploy(): void {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return;
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
    window.sessionStorage.setItem(SITE_UPDATED_RELOAD_KEY, "1");
  } catch {
    return;
  }
  window.location.reload();
}

/**
 * Storefront error boundary: keeps the header/footer (the storefront layout
 * sits above this file) instead of blanking the whole site via global-error.
 */
export default function StorefrontError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const stale = isStaleDeploymentError(error);

  useEffect(() => {
    if (stale) reloadOntoNewDeploy();
    else console.error(error);
  }, [error, stale]);

  return (
    <main className="container-jj flex flex-1 flex-col items-center justify-center py-20 text-center">
      <p className="label-sm uppercase tracking-widest text-primary">
        {stale ? "Site updated" : "Something went wrong"}
      </p>
      <h1 className="font-display mt-2 text-3xl font-semibold text-on-surface sm:text-4xl">
        {stale ? "We just refreshed the shop" : "This page hit a snag"}
      </h1>
      <p className="mt-3 max-w-md text-sm text-on-surface-variant">
        {stale
          ? "A newer version of the site is live. Reload the page and try again."
          : "Please try again. If it keeps happening, go back home and continue from there."}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button
          variant="primary"
          onPress={() => (stale ? window.location.reload() : retry())}
          className="inline-flex items-center gap-2 rounded-lg bg-primary-container px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary"
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          {stale ? "Reload page" : "Try again"}
        </Button>
        <Link
          href="/"
          className="inline-flex rounded-lg border border-outline-variant/60 px-5 py-2.5 text-sm font-semibold text-on-surface hover:bg-surface-container-low"
        >
          Go home
        </Link>
      </div>
      {error.digest ? (
        <p className="mt-6 text-xs text-on-surface-variant/70">Ref: {error.digest}</p>
      ) : null}
    </main>
  );
}
