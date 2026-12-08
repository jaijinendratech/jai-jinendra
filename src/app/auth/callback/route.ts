import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getProfileRole } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/** Sign-in link types only (no recovery / email change here). */
const EMAIL_OTP_TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup"]);

function redirectBase(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(
    /\/$/,
    "",
  );
  if (configured) return configured;
  return request.nextUrl.origin;
}

/**
 * Lands Google OAuth (PKCE `code`) and email-link sign-ins (`code`, or
 * `token_hash` + `type` when the email template links straight here), then
 * sends the customer on to the open-redirect-safe `next` path.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const otpType = params.get("type") as EmailOtpType | null;
  const next = safeRedirectPath(params.get("next"), "/account");
  const base = redirectBase(request);

  const loginUrl = new URL("/login", base);
  loginUrl.searchParams.set("next", next);
  const fail = (error: string) => {
    loginUrl.searchParams.set("error", error);
    return NextResponse.redirect(loginUrl);
  };

  // Provider-side failure: a cancelled Google prompt, or an expired / reused
  // email link (Supabase sends `error_code=otp_expired` for those).
  if (params.get("error")) {
    return fail(
      params.get("error_code") === "otp_expired"
        ? "callback_failed"
        : "google_failed",
    );
  }

  const supabase = await createClient();
  let userId: string | null = null;

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) userId = data.user?.id ?? null;
  } else if (tokenHash && otpType && EMAIL_OTP_TYPES.has(otpType)) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (!error) userId = data.user?.id ?? null;
  }

  if (!userId) return fail("callback_failed");

  const role = await getProfileRole(userId);
  if (role === "admin") {
    await supabase.auth.signOut();
    return fail("admin_use_admin_login");
  }

  return NextResponse.redirect(new URL(next, base));
}
