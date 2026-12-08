import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getProfileRole } from "@/lib/auth";
import {
  EMAIL_LINK_OTP_TYPES,
  classifyCallbackFailure,
  parseAuthCallbackFlow,
} from "@/lib/auth-login";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

function redirectBase(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(
    /\/$/,
    "",
  );
  if (configured) return configured;
  return request.nextUrl.origin;
}

function errorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

/**
 * Lands Google OAuth (PKCE `code`, `?flow=google`) and email-link sign-ins
 * (`code` with `?flow=email`, or `token_hash` + `type` when the email template
 * links straight here), then sends the customer on to the open-redirect-safe
 * `next` path. Failures go back to /login with a message that matches what
 * actually happened (see `classifyCallbackFailure`), never "wrong password".
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const otpType = params.get("type");
  const flow = parseAuthCallbackFlow(params.get("flow"));
  const providerError = params.get("error");
  const providerErrorCode = params.get("error_code");
  const next = safeRedirectPath(params.get("next"), "/account");
  const base = redirectBase(request);

  const backToLogin = (exchangeErrorCode: string | null) => {
    const failure = classifyCallbackFailure({
      flow,
      hasCode: Boolean(code),
      hasTokenHash: Boolean(tokenHash),
      otpType,
      providerError,
      providerErrorCode,
      exchangeErrorCode,
    });
    const loginUrl = new URL("/login", base);
    loginUrl.searchParams.set("next", next);
    loginUrl.searchParams.set(failure.param, failure.value);
    return NextResponse.redirect(loginUrl);
  };

  // Provider-side failure: a cancelled Google prompt, or an expired / reused
  // email link (Supabase sends `error_code=otp_expired` for those).
  if (providerError || providerErrorCode) return backToLogin(null);

  let userId: string | null = null;
  let exchangeErrorCode: string | null = null;

  const supabase = await createClient();
  try {
    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) exchangeErrorCode = errorCode(error);
      else userId = data.user?.id ?? null;
    } else if (tokenHash && otpType && EMAIL_LINK_OTP_TYPES.has(otpType)) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType as EmailOtpType,
      });
      if (error) exchangeErrorCode = errorCode(error);
      else userId = data.user?.id ?? null;
    }
  } catch (error) {
    // auth-js can throw (e.g. a missing PKCE verifier) instead of returning.
    exchangeErrorCode = errorCode(error);
  }

  if (!userId) {
    if (code || tokenHash) {
      console.warn("[auth] callback could not start a session", {
        flow,
        kind: code ? "code" : "token_hash",
        type: otpType,
        error: exchangeErrorCode,
      });
    }
    return backToLogin(exchangeErrorCode);
  }

  const role = await getProfileRole(userId);
  if (role === "admin") {
    await supabase.auth.signOut();
    const loginUrl = new URL("/login", base);
    loginUrl.searchParams.set("next", next);
    loginUrl.searchParams.set("error", "admin_use_admin_login");
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.redirect(new URL(next, base));
}
