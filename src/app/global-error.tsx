"use client";

import { useEffect } from "react";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { brandColors } from "@/lib/design-tokens";

const RELOAD_GUARD_KEY = "jj:stale-reload-at";
const SITE_UPDATED_RELOAD_KEY = "jj:site-updated-reload";

/** Page from an older deploy (missing Server Action id or JS chunk): reload fixes it. */
function isStaleDeploymentError(error: unknown): boolean {
  if (unstable_isUnrecognizedActionError(error)) return true;
  if (!(error instanceof Error)) return false;
  return /was not found on the server|Failed to find Server Action|ChunkLoadError|Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(
    `${error.name} ${error.message}`,
  );
}

const styles = {
  body: {
    margin: 0,
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: brandColors.background,
    color: brandColors.onBackground,
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    textAlign: "center" as const,
    padding: "24px",
  },
  title: {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 28,
    fontWeight: 600,
    margin: "8px 0 12px",
  },
  text: { fontSize: 15, lineHeight: 1.6, maxWidth: 420, margin: "0 auto" },
  actions: {
    marginTop: 24,
    display: "flex",
    gap: 12,
    justifyContent: "center",
    flexWrap: "wrap" as const,
  },
  primary: {
    background: brandColors.primary,
    color: "#fff",
    border: 0,
    borderRadius: 8,
    padding: "10px 20px",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  secondary: {
    color: brandColors.onBackground,
    border: `1px solid ${brandColors.outlineVariant}`,
    borderRadius: 8,
    padding: "10px 20px",
    fontSize: 14,
    fontWeight: 600,
    textDecoration: "none",
  },
};

/**
 * Last-resort boundary (root layout failed). Renders its own document, so it
 * cannot use the app's CSS; keep it self-contained with inline styles.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const stale = isStaleDeploymentError(error);

  useEffect(() => {
    console.error(error);
    if (!stale) return;
    try {
      const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0);
      if (Date.now() - last < 60_000) return;
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
      window.sessionStorage.setItem(SITE_UPDATED_RELOAD_KEY, "1");
    } catch {
      return;
    }
    window.location.reload();
  }, [error, stale]);

  return (
    <html lang="en">
      <head>
        <title>Something went wrong | Jai Jinendra Namkeens</title>
        <meta name="robots" content="noindex" />
      </head>
      <body style={styles.body}>
        <main>
          <p style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: brandColors.primary }}>
            Jai Jinendra Namkeens
          </p>
          <h1 style={styles.title}>
            {stale ? "We just refreshed the shop" : "Something went wrong"}
          </h1>
          <p style={styles.text}>
            {stale
              ? "A newer version of the site is live. Reload the page and try again."
              : "Please reload the page. If it keeps happening, go back home and continue from there."}
          </p>
          <div style={styles.actions}>
            {/* A full reload, not retry(): the root layout itself failed. */}
            <button type="button" style={styles.primary} onClick={() => window.location.reload()}>
              Reload page
            </button>
            {/* Plain <a>: a full document load, since the app shell is gone. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={styles.secondary}>
              Go home
            </a>
          </div>
          {error.digest ? (
            <p style={{ marginTop: 24, fontSize: 12, opacity: 0.6 }}>Ref: {error.digest}</p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
