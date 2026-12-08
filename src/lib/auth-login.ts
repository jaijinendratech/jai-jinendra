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
