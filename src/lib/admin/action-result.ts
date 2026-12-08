/**
 * Result shape for admin server actions.
 *
 * Next.js hides the message of any error a server action throws in production
 * ("An error occurred in the Server Components render..."), so admin actions
 * return expected failures as values and the UI shows `error` as written.
 * Plain module (no "use server") so client components can import it.
 */
export type AdminActionResult =
  | { ok: true; notice?: string }
  | { ok: false; error: string };

export function actionOk(notice?: string): AdminActionResult {
  return notice ? { ok: true, notice } : { ok: true };
}

export function actionFail(error: string): AdminActionResult {
  return { ok: false, error };
}

export function isAdminActionResult(value: unknown): value is AdminActionResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof (value as { ok: unknown }).ok === "boolean"
  );
}

const STALE_DEPLOYMENT =
  "The admin panel was updated since this page was opened. Refresh the page and try again.";
const MASKED_SERVER_ERROR =
  "Something went wrong on the server. Refresh the page and try again. If it keeps happening, check the Vercel function logs.";
const NETWORK_ERROR =
  "Could not reach the server. Check your internet connection and try again.";

/**
 * Turns anything a server action call can throw on the client into a sentence
 * an admin can act on. Known framework messages are replaced; our own
 * messages pass through.
 */
export function friendlyActionError(err: unknown, fallback: string): string {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "";
  if (!message.trim()) return fallback;
  if (
    /Failed to find Server Action|was not found on the server/i.test(message)
  ) {
    return STALE_DEPLOYMENT;
  }
  if (/Server Components render/i.test(message)) return MASKED_SERVER_ERROR;
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) {
    return NETWORK_ERROR;
  }
  return message;
}

/** Human-readable text for a Supabase/PostgREST error message. */
export function friendlyDbError(message: string | null | undefined): string {
  const text = (message ?? "").trim();
  if (!text) return "The database did not accept the change. Try again.";
  if (/Order not found/i.test(text)) {
    return "This order no longer exists. Refresh the page.";
  }
  if (/Could not find the function|function .* does not exist/i.test(text)) {
    return "The database is missing a required update. Apply the pending Supabase migrations, then try again.";
  }
  if (/violates foreign key constraint/i.test(text)) {
    return "This record is still used elsewhere, so it cannot be deleted yet.";
  }
  if (/fetch failed|network|timed out|timeout/i.test(text)) {
    return "Could not reach the database. Try again in a moment.";
  }
  return `Database error: ${text}`;
}
