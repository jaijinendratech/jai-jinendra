/**
 * Pure helpers + shared types for the customer sign-in flow.
 * Safe to import from client and server code (no server-only deps), and kept
 * out of `auth.ts` because a "use server" module may only export async functions.
 */
import { safeRedirectPath } from "@/lib/safe-redirect";

export const DEFAULT_LOGIN_NEXT = "/account";

/** Seconds before "Resend code" is enabled again (Supabase's default email OTP interval is 60s). */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

/** Supabase email OTP length is configurable (6 to 10 digits); accept any of them. */
const OTP_PATTERN = /^\d{6,10}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type EmailCodeState =
  | { status: "idle" }
  | { status: "sent"; email: string; at: number }
  | { status: "error"; email: string; error: string; at: number };

export type AuthActionState = { error: string | null; at: number };

export const INITIAL_EMAIL_CODE_STATE: EmailCodeState = { status: "idle" };
export const INITIAL_AUTH_ACTION_STATE: AuthActionState = { error: null, at: 0 };

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

/** Keep digits only (users paste "123 456" or "123-456"). */
export function normalizeOtp(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function isValidOtp(token: string): boolean {
  return OTP_PATTERN.test(token);
}

/**
 * Post-login destination. The hidden `next` field wins; when it is empty
 * (form submitted before hydration on the static /login page) fall back to the
 * `next` query param of the /login page that posted the form (Referer).
 * Always passes through `safeRedirectPath`, so it can never be an open redirect.
 */
export function resolveLoginNext(
  formValue: FormDataEntryValue | string | null | undefined,
  referer: string | null | undefined,
): string {
  const fromForm = typeof formValue === "string" ? formValue.trim() : "";
  if (fromForm) return safeRedirectPath(fromForm, DEFAULT_LOGIN_NEXT);

  if (referer) {
    try {
      const url = new URL(referer);
      if (url.pathname === "/login") {
        return safeRedirectPath(
          url.searchParams.get("next"),
          DEFAULT_LOGIN_NEXT,
        );
      }
    } catch {
      // Malformed Referer: use the default.
    }
  }
  return DEFAULT_LOGIN_NEXT;
}

/**
 * Email from a legacy `/login?notice=confirm_email&email=...` link, used only
 * to prefill the form. Returns null for anything that is not a plain, valid
 * address (never trust the query string).
 */
export function parseLoginPrefillEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const email = normalizeEmail(raw);
  return isValidEmail(email) ? email : null;
}

/** `?notice=` values the login card shows itself (not as a toast). */
export const LOGIN_CARD_NOTICES = new Set(["email_confirmed", "confirm_email"]);

/**
 * Marker on `/auth/callback?flow=` so the callback can tell an email link from
 * a Google return without guessing. Links sent before this marker existed
 * carry none; see `classifyCallbackFailure`.
 */
export type AuthCallbackFlow = "email" | "google";

export function parseAuthCallbackFlow(
  raw: string | null | undefined,
): AuthCallbackFlow | null {
  return raw === "email" || raw === "google" ? raw : null;
}

/** Absolute `/auth/callback` URL with a safe `next` and the flow marker. */
export function authCallbackUrl(
  origin: string,
  next: string,
  flow: AuthCallbackFlow,
): string {
  const search = new URLSearchParams({
    next: safeRedirectPath(next, DEFAULT_LOGIN_NEXT),
    flow,
  });
  return `${origin.replace(/\/$/, "")}/auth/callback?${search.toString()}`;
}

/** Email-link sign-in types the callback accepts (no recovery / email change). */
export const EMAIL_LINK_OTP_TYPES = new Set(["email", "magiclink", "signup"]);

/** Supabase `error_code`s that only email links produce. */
const EMAIL_LINK_ERROR_CODES = new Set([
  "otp_expired",
  "otp_disabled",
  "email_not_confirmed",
  "flow_state_expired",
  "flow_state_not_found",
]);

export type CallbackFailureInput = {
  flow: AuthCallbackFlow | null;
  /** A PKCE `code` was present (Google return, or an email link Supabase already verified). */
  hasCode: boolean;
  hasTokenHash: boolean;
  otpType: string | null;
  /** `?error=` / `?error_code=` that Supabase put on the redirect. */
  providerError: string | null;
  providerErrorCode: string | null;
  /** `error.code` from exchangeCodeForSession, e.g. `pkce_code_verifier_not_found`. */
  exchangeErrorCode: string | null;
};

export type CallbackFailure =
  | { param: "notice"; value: "email_confirmed" }
  | { param: "error"; value: "callback_failed" | "google_failed" };

/**
 * What to tell the customer when `/auth/callback` could not start a session.
 * Never blames the password: none was involved.
 *
 * Key fact: Supabase only redirects an email link here with `?code=` after it
 * has verified the link (which confirms the email). So a failed exchange for
 * an email link means "confirmed, but no session in this browser", usually
 * because the link was opened in another browser / app than the one that
 * requested it and the PKCE code verifier cookie is missing.
 */
export function classifyCallbackFailure(input: CallbackFailureInput): CallbackFailure {
  const emailLink =
    input.flow === "email" ||
    input.hasTokenHash ||
    (input.otpType !== null && EMAIL_LINK_OTP_TYPES.has(input.otpType));
  const google = input.flow === "google" && !emailLink;

  if (input.providerError || input.providerErrorCode) {
    if (google) return { param: "error", value: "google_failed" };
    if (
      emailLink ||
      (input.providerErrorCode !== null &&
        EMAIL_LINK_ERROR_CODES.has(input.providerErrorCode))
    ) {
      return { param: "error", value: "callback_failed" };
    }
    // Legacy return with no marker: Supabase's OAuth failures (cancelled
    // Google prompt) are the remaining case.
    return { param: "error", value: "google_failed" };
  }

  if (input.hasCode) {
    if (google) return { param: "error", value: "google_failed" };
    if (emailLink) return { param: "notice", value: "email_confirmed" };
    // Legacy link with no marker. Google returns to the same browser, so a
    // missing code verifier means an email link opened somewhere else.
    if (input.exchangeErrorCode === "pkce_code_verifier_not_found") {
      return { param: "notice", value: "email_confirmed" };
    }
  }

  return { param: "error", value: "callback_failed" };
}

export type AuthErrorKind =
  | "email_registered"
  | "weak_password"
  | "invalid_credentials"
  | "too_many_attempts"
  | "otp_rate_limited"
  | "invalid_otp"
  | "confirm_email"
  | "signups_disabled"
  | "other";

/** Map a Supabase Auth error to a stable, user-facing error code. */
export function authErrorKind(error: {
  message?: string | null;
  code?: string | null;
}): AuthErrorKind {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  if (
    code === "email_exists" ||
    code === "user_already_exists" ||
    message.includes("already registered") ||
    message.includes("already been registered") ||
    message.includes("user already exists")
  ) {
    return "email_registered";
  }
  if (
    code === "weak_password" ||
    (message.includes("password") &&
      (message.includes("at least") || message.includes("weak")))
  ) {
    return "weak_password";
  }
  if (code === "invalid_credentials" || message.includes("invalid login")) {
    return "invalid_credentials";
  }
  if (
    code === "over_email_send_rate_limit" ||
    message.includes("only request this after") ||
    message.includes("email rate limit")
  ) {
    return "otp_rate_limited";
  }
  if (code === "over_request_rate_limit" || code === "too_many_requests") {
    return "too_many_attempts";
  }
  if (
    code === "otp_expired" ||
    code === "otp_disabled" ||
    message.includes("token has expired") ||
    message.includes("token is invalid") ||
    message.includes("invalid otp")
  ) {
    return "invalid_otp";
  }
  if (code === "email_not_confirmed" || message.includes("not confirmed")) {
    return "confirm_email";
  }
  if (code === "signup_disabled" || message.includes("signups not allowed")) {
    return "signups_disabled";
  }
  return "other";
}

/** Error codes shown on the login page for a failed "send code" request. */
export function sendCodeErrorCode(kind: AuthErrorKind): string {
  if (kind === "otp_rate_limited") return "otp_rate_limited";
  if (kind === "too_many_attempts") return "too_many_attempts";
  return "otp_send_failed";
}

/** Error codes shown on the login page for a failed code verification. */
export function verifyCodeErrorCode(kind: AuthErrorKind): string {
  if (kind === "too_many_attempts" || kind === "otp_rate_limited") {
    return "too_many_attempts";
  }
  return "invalid_otp";
}

/** Error codes shown on the login page for a failed password sign-in. */
export function passwordErrorCode(kind: AuthErrorKind): string {
  if (kind === "confirm_email") return "email_not_confirmed";
  if (kind === "too_many_attempts" || kind === "otp_rate_limited") {
    return "too_many_attempts";
  }
  return "invalid_credentials";
}
