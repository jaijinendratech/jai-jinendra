"use server";

import { createHash } from "crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/env";
import {
  ADMIN_EMAIL,
  ADMIN_SESSION_COOKIE,
  verifyAdminCredentials,
} from "@/lib/admin-config";
import {
  safeAdminRedirectPath,
  safeRedirectPath,
} from "@/lib/safe-redirect";
import type { UserRole } from "@/types/database";
import { getFixedOtp, isFixedOtpEnabled } from "@/lib/auth-config";
import {
  authCallbackUrl,
  authErrorKind,
  isValidEmail,
  isValidOtp,
  normalizeEmail,
  normalizeOtp,
  passwordErrorCode,
  resolveLoginNext,
  sendCodeErrorCode,
  verifyCodeErrorCode,
  type AuthActionState,
  type EmailCodeState,
} from "@/lib/auth-login";

function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+")) return trimmed.replace(/[^\d+]/g, "");
  return `+91${trimmed.replace(/\D/g, "")}`;
}

function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

function otpLoginPassword(phone: string): string {
  const secret =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.AUTH_FIXED_OTP ??
    "dev-otp";
  return createHash("sha256")
    .update(`jj-otp-login:${phone}:${secret}`)
    .digest("hex")
    .slice(0, 48);
}

export async function getSessionUser() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function getProfile(userId: string) {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

export async function getProfileRole(
  userId: string,
): Promise<UserRole | null> {
  const profile = await getProfile(userId);
  return (profile?.role as UserRole | undefined) ?? null;
}

export async function isAdminUser(userId: string): Promise<boolean> {
  return (await getProfileRole(userId)) === "admin";
}

export async function isCustomerUser(userId: string): Promise<boolean> {
  return (await getProfileRole(userId)) === "customer";
}

export async function requireUser(redirectTo = "/login") {
  const user = await getSessionUser();
  if (!user) redirect(redirectTo);
  return user;
}

/** Customer-only gate for storefront account/checkout. */
export async function requireCustomer(redirectTo = "/login") {
  const user = await requireUser(redirectTo);
  const role = await getProfileRole(user.id);
  if (role === "admin") redirect("/cart?notice=admin_customer_required");
  if (role !== "customer") {
    const supabase = await createClient();
    await supabase.auth.signOut();
    redirect(redirectTo);
  }
  return user;
}

/** API helper: logged-in customer, or null. */
export async function getCustomerSessionUser() {
  const user = await getSessionUser();
  if (!user) return null;
  if (!(await isCustomerUser(user.id))) return null;
  return user;
}

/**
 * Fail closed: cookie demo admin only when Supabase is NOT configured.
 * When Supabase is configured, require a real admin-role session.
 */
export async function requireAdmin() {
  if (isSupabaseConfigured()) {
    const user = await requireUser("/admin/login");
    const admin = await isAdminUser(user.id);
    if (!admin) redirect("/admin/login?error=unauthorized");
    return user;
  }

  const cookieStore = await cookies();
  if (cookieStore.get(ADMIN_SESSION_COOKIE)?.value === "1") {
    return { id: "dev-admin", email: ADMIN_EMAIL };
  }
  redirect("/admin/login?error=1");
}

async function findProfileByPhone(phone: string) {
  const admin = createAdminClient();
  const digits = phoneDigits(phone);
  const variants = Array.from(
    new Set([digits, phone, `+${digits}`, normalizedOrPlus(digits)]),
  );

  const { data } = await admin
    .from("profiles")
    .select("id, role, phone, email")
    .in("phone", variants)
    .limit(1);

  return data?.[0] ?? null;
}

function normalizedOrPlus(digits: string): string {
  return digits.startsWith("91") ? `+${digits}` : `+91${digits}`;
}

async function ensureCustomerAuthUser(phone: string): Promise<
  { ok: true; userId: string } | { ok: false; reason: "admin" | "failed" }
> {
  const admin = createAdminClient();
  const normalized = normalizePhone(phone);
  const digits = phoneDigits(normalized);
  const password = otpLoginPassword(normalized);
  const syntheticEmail = `${digits}@phone.customers.local`;

  const existing = await findProfileByPhone(normalized);
  if (existing?.role === "admin") {
    return { ok: false, reason: "admin" };
  }

  if (existing) {
    const { data: authUser } = await admin.auth.admin.getUserById(existing.id);
    const updates: {
      password: string;
      phone: string;
      phone_confirm: boolean;
      email?: string;
      email_confirm?: boolean;
    } = {
      password,
      phone: normalized,
      phone_confirm: true,
    };
    if (!authUser.user?.email) {
      updates.email = syntheticEmail;
      updates.email_confirm = true;
    }
    const { error } = await admin.auth.admin.updateUserById(
      existing.id,
      updates,
    );
    if (error) return { ok: false, reason: "failed" };
    return { ok: true, userId: existing.id };
  }

  const { data: created, error: createError } =
    await admin.auth.admin.createUser({
      phone: normalized,
      email: syntheticEmail,
      password,
      phone_confirm: true,
      email_confirm: true,
    });

  if (createError || !created.user) {
    // Race: auth user may exist without matching profile phone formats
    const { data: listed } = await admin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    const match = listed?.users?.find(
      (u) => phoneDigits(u.phone ?? "") === digits,
    );
    if (!match) return { ok: false, reason: "failed" };

    const { data: profile } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", match.id)
      .maybeSingle();

    if (profile?.role === "admin") return { ok: false, reason: "admin" };

    if (!profile) {
      const { error: insertError } = await admin.from("profiles").insert({
        id: match.id,
        phone: digits,
        email: match.email ?? syntheticEmail,
        role: "customer",
      });
      if (insertError) return { ok: false, reason: "failed" };
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(
      match.id,
      {
        password,
        phone: normalized,
        phone_confirm: true,
      },
    );
    if (updateError) return { ok: false, reason: "failed" };
    return { ok: true, userId: match.id };
  }

  // Trigger creates profile as customer; normalize phone digits on profile
  await admin
    .from("profiles")
    .update({ phone: digits, email: syntheticEmail })
    .eq("id", created.user.id);

  return { ok: true, userId: created.user.id };
}

async function mintCustomerSession(phone: string, userId: string) {
  const admin = createAdminClient();
  const normalized = normalizePhone(phone);
  const password = otpLoginPassword(normalized);
  const supabase = await createClient();

  const { data } = await admin.auth.admin.getUserById(userId);
  const email = data.user?.email;

  // Hosted projects often disable phone+password; prefer email when present.
  if (email) {
    const { error: emailSignInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (!emailSignInError) return true;
  }

  const { error: phoneSignInError } = await supabase.auth.signInWithPassword({
    phone: normalized,
    password,
  });
  return !phoneSignInError;
}

async function rejectIfNotCustomer(userId: string, next: string, phone: string) {
  const role = await getProfileRole(userId);
  if (role === "admin") {
    const supabase = await createClient();
    await supabase.auth.signOut();
    redirect(
      `/login?error=admin_use_admin_login&next=${encodeURIComponent(next)}`,
    );
  }
  if (role !== "customer") {
    const supabase = await createClient();
    await supabase.auth.signOut();
    redirect(
      `/login?step=verify&error=invalid_otp&phone=${encodeURIComponent(phone)}&next=${encodeURIComponent(next)}`,
    );
  }
}

export async function sendPhoneOtpAction(formData: FormData) {
  if (!isSupabaseConfigured()) {
    redirect("/login?error=otp_failed");
  }
  const phone = String(formData.get("phone") ?? "").trim();
  const next = safeRedirectPath(
    String(formData.get("next") ?? "/account"),
    "/account",
  );

  if (!phone.match(/^\+?[0-9]{10,15}$/)) {
    redirect(`/login?error=invalid_phone&next=${encodeURIComponent(next)}`);
  }

  const normalized = normalizePhone(phone);

  const { rateLimit } = await import("@/lib/rate-limit");
  const limited = await rateLimit({
    key: `otp:${normalized}`,
    limit: 5,
    windowMs: 15 * 60_000,
  });
  if (!limited.success) {
    redirect(
      `/login?error=otp_failed&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
    );
  }

  // Fixed OTP mode: skip SMS provider entirely
  if (isFixedOtpEnabled()) {
    redirect(
      `/login?step=verify&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
    );
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ phone: normalized });

  if (error) {
    redirect(
      `/login?error=otp_failed&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
    );
  }

  redirect(
    `/login?step=verify&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
  );
}

export async function verifyPhoneOtpAction(formData: FormData) {
  if (!isSupabaseConfigured()) {
    redirect("/login?error=invalid_otp");
  }
  const phone = String(formData.get("phone") ?? "").trim();
  const token = String(formData.get("token") ?? "").trim();
  const next = safeRedirectPath(
    String(formData.get("next") ?? "/account"),
    "/account",
  );
  const normalized = normalizePhone(phone);
  const fixedOtp = getFixedOtp();

  if (fixedOtp) {
    if (token !== fixedOtp) {
      redirect(
        `/login?step=verify&error=invalid_otp&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
      );
    }

    const ensured = await ensureCustomerAuthUser(normalized);
    if (!ensured.ok) {
      if (ensured.reason === "admin") {
        redirect(
          `/login?error=admin_use_admin_login&next=${encodeURIComponent(next)}`,
        );
      }
      redirect(
        `/login?step=verify&error=invalid_otp&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
      );
    }

    const minted = await mintCustomerSession(normalized, ensured.userId);
    if (!minted) {
      redirect(
        `/login?step=verify&error=invalid_otp&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
      );
    }

    await rejectIfNotCustomer(ensured.userId, next, normalized);
    redirect(next);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    phone: normalized,
    token,
    type: "sms",
  });

  if (error || !data.user) {
    redirect(
      `/login?step=verify&error=invalid_otp&phone=${encodeURIComponent(normalized)}&next=${encodeURIComponent(next)}`,
    );
  }

  await rejectIfNotCustomer(data.user.id, next, normalized);
  redirect(next);
}

async function authRedirectOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;

  const headerList = await headers();
  const origin = headerList.get("origin")?.trim().replace(/\/$/, "");
  if (origin) return origin;

  return getSiteUrl().replace(/\/$/, "");
}

function customerLoginPath(params: {
  next: string;
  error?: string;
}): string {
  const search = new URLSearchParams();
  if (params.error) search.set("error", params.error);
  search.set("next", params.next);
  return `/login?${search.toString()}`;
}

async function requestIp(): Promise<string> {
  const headerList = await headers();
  return (
    headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headerList.get("x-real-ip") ||
    "unknown"
  );
}

/** `next` from the form, or from the posting /login page's query (pre-hydration submits). */
async function loginNextFromForm(formData: FormData): Promise<string> {
  const headerList = await headers();
  return resolveLoginNext(formData.get("next"), headerList.get("referer"));
}

async function isRateLimited(key: string, limit: number): Promise<boolean> {
  const { rateLimit } = await import("@/lib/rate-limit");
  const result = await rateLimit({ key, limit, windowMs: 15 * 60_000 });
  return !result.success;
}

async function limitAuthAttempt(key: string, failPath: string) {
  if (await isRateLimited(key, 8)) redirect(failPath);
}

/** Admins use /admin/login; drop the session and return the error code, or null for customers. */
async function rejectAdminSession(userId: string): Promise<string | null> {
  const role = await getProfileRole(userId);
  if (role !== "admin") return null;
  const supabase = await createClient();
  await supabase.auth.signOut();
  return "admin_use_admin_login";
}

/**
 * Step 1 of passwordless sign-in: email a one-time code. One flow for new and
 * returning customers (`shouldCreateUser`); the handle_new_user trigger creates
 * the customer profile on first sign-in.
 */
export async function sendEmailCodeAction(
  _prev: EmailCodeState,
  formData: FormData,
): Promise<EmailCodeState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const fail = (error: string): EmailCodeState => ({
    status: "error",
    email,
    error,
    at: Date.now(),
  });

  if (!isSupabaseConfigured()) return fail("otp_send_failed");
  if (!isValidEmail(email)) return fail("invalid_email");

  const ip = await requestIp();
  if (
    (await isRateLimited(`email-otp:${email}`, 5)) ||
    (await isRateLimited(`email-otp-ip:${ip}`, 20))
  ) {
    return fail("too_many_attempts");
  }

  const next = await loginNextFromForm(formData);
  const origin = await authRedirectOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      // Used only if the email template also carries a link: it lands on the
      // callback, still honours `next`, and `flow=email` lets the callback
      // explain a link opened in another browser instead of blaming Google.
      emailRedirectTo: authCallbackUrl(origin, next, "email"),
      // Applied to new accounts only (sign-in implies acceptance, see form copy).
      data: { terms_accepted_at: new Date().toISOString() },
    },
  });

  if (error) {
    const kind = authErrorKind(error);
    console.warn("[auth] email code send failed", {
      code: error.code ?? null,
      status: error.status ?? null,
      kind,
    });
    return fail(sendCodeErrorCode(kind));
  }

  return { status: "sent", email, at: Date.now() };
}

/** Step 2 of passwordless sign-in: verify the emailed code, then go to `next`. */
export async function verifyEmailCodeAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const token = normalizeOtp(String(formData.get("token") ?? ""));
  const fail = (error: string): AuthActionState => ({ error, at: Date.now() });

  if (!isSupabaseConfigured()) return fail("invalid_otp");
  if (!isValidEmail(email)) return fail("invalid_email");
  if (!isValidOtp(token)) return fail("invalid_otp");

  if (await isRateLimited(`email-otp-verify:${email}`, 10)) {
    return fail("too_many_attempts");
  }

  const next = await loginNextFromForm(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error || !data.user) {
    return fail(error ? verifyCodeErrorCode(authErrorKind(error)) : "invalid_otp");
  }

  const adminError = await rejectAdminSession(data.user.id);
  if (adminError) return fail(adminError);

  redirect(next);
}

/** Secondary option for customers who already have a password. */
export async function signInWithPasswordAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const fail = (error: string): AuthActionState => ({ error, at: Date.now() });

  if (!isSupabaseConfigured() || !password) return fail("invalid_credentials");
  if (!isValidEmail(email)) return fail("invalid_email");

  if (await isRateLimited(`email-login:${email}`, 8)) {
    return fail("too_many_attempts");
  }

  const next = await loginNextFromForm(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    return fail(
      error ? passwordErrorCode(authErrorKind(error)) : "invalid_credentials",
    );
  }

  const adminError = await rejectAdminSession(data.user.id);
  if (adminError) return fail(adminError);

  redirect(next);
}

/**
 * No-JS / fallback Google sign-in. The login form normally starts OAuth in the
 * browser (no server round trip) and only calls this if that fails.
 */
export async function signInWithGoogleAction(formData: FormData) {
  const next = await loginNextFromForm(formData);

  if (!isSupabaseConfigured()) {
    redirect(customerLoginPath({ next, error: "google_failed" }));
  }

  await limitAuthAttempt(
    `google-login:${await requestIp()}`,
    customerLoginPath({ next, error: "too_many_attempts" }),
  );

  const origin = await authRedirectOrigin();
  const redirectTo = authCallbackUrl(origin, next, "google");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    redirect(customerLoginPath({ next, error: "google_failed" }));
  }

  redirect(data.url);
}

export async function signOutAction() {
  if (!isSupabaseConfigured()) redirect("/");
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

async function setDevAdminSession() {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE, "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function loginAdminWithPasswordAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const safeNext = safeAdminRedirectPath(
    String(formData.get("next") ?? "/admin"),
    "/admin",
  );

  // Cookie demo path only without Supabase; never when Supabase is configured
  if (!isSupabaseConfigured()) {
    if (!verifyAdminCredentials(email, password)) {
      redirect(`/admin/login?error=1&next=${encodeURIComponent(safeNext)}`);
    }
    await setDevAdminSession();
    redirect(safeNext);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    redirect(`/admin/login?error=1&next=${encodeURIComponent(safeNext)}`);
  }

  const admin = await isAdminUser(data.user.id);
  if (!admin) {
    await supabase.auth.signOut();
    redirect(
      `/admin/login?error=unauthorized&next=${encodeURIComponent(safeNext)}`,
    );
  }

  redirect(safeNext);
}

export async function logoutAdminAction() {
  if (!isSupabaseConfigured()) {
    const cookieStore = await cookies();
    cookieStore.delete(ADMIN_SESSION_COOKIE);
    redirect("/admin/login");
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}
