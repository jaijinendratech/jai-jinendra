import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  INITIAL_AUTH_ACTION_STATE,
  INITIAL_EMAIL_CODE_STATE,
} from "@/lib/auth-login";

class RedirectError extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT ${url}`);
  }
}

const auth = {
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
};
let profileRole: string | null = "customer";
let rateLimitOk = true;
let referer: string | null = null;

function fakeClient() {
  return {
    auth,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRole ? { role: profileRole } : null,
          }),
        }),
      }),
    }),
  };
}

async function loadActions() {
  vi.resetModules();
  vi.doMock("next/navigation", () => ({
    redirect: (url: string) => {
      throw new RedirectError(url);
    },
  }));
  vi.doMock("next/headers", () => ({
    headers: async () =>
      new Headers({
        "x-forwarded-for": "203.0.113.9",
        ...(referer ? { referer } : {}),
      }),
    cookies: async () => ({ get: () => undefined }),
  }));
  vi.doMock("@/lib/supabase/server", () => ({
    createClient: async () => fakeClient(),
  }));
  vi.doMock("@/lib/supabase/admin", () => ({
    createAdminClient: () => fakeClient(),
  }));
  vi.doMock("@/lib/env", () => ({
    isSupabaseConfigured: () => true,
    getSiteUrl: () => "https://www.jaijinendrasweets.com",
  }));
  vi.doMock("@/lib/rate-limit", () => ({
    rateLimit: async () => ({ success: rateLimitOk, remaining: 1 }),
  }));
  return import("@/lib/auth");
}

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  profileRole = "customer";
  rateLimitOk = true;
  referer = null;
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.jaijinendrasweets.com";
  auth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
  auth.verifyOtp.mockResolvedValue({
    data: { user: { id: "user-1" }, session: {} },
    error: null,
  });
  auth.signInWithPassword.mockResolvedValue({
    data: { user: { id: "user-1" } },
    error: null,
  });
  auth.signOut.mockResolvedValue({ error: null });
});

describe("sendEmailCodeAction", () => {
  it("sends a code that also creates new accounts and keeps next", async () => {
    const { sendEmailCodeAction } = await loadActions();
    const state = await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: " Asha@Example.com ", next: "/checkout" }),
    );

    expect(state.status).toBe("sent");
    expect(state).toMatchObject({ email: "asha@example.com" });
    expect(auth.signInWithOtp).toHaveBeenCalledTimes(1);
    const arg = auth.signInWithOtp.mock.calls[0][0];
    expect(arg.email).toBe("asha@example.com");
    expect(arg.options.shouldCreateUser).toBe(true);
    expect(arg.options.emailRedirectTo).toBe(
      "https://www.jaijinendrasweets.com/auth/callback?next=%2Fcheckout&flow=email",
    );
  });

  it("uses the login page Referer when next is empty (pre-hydration submit)", async () => {
    referer = "https://www.jaijinendrasweets.com/login?next=%2Fcheckout";
    const { sendEmailCodeAction } = await loadActions();
    await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: "asha@example.com", next: "" }),
    );
    expect(auth.signInWithOtp.mock.calls[0][0].options.emailRedirectTo).toContain(
      "next=%2Fcheckout",
    );
  });

  it("never puts an external next into the email link", async () => {
    const { sendEmailCodeAction } = await loadActions();
    await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: "asha@example.com", next: "//evil.com" }),
    );
    expect(auth.signInWithOtp.mock.calls[0][0].options.emailRedirectTo).toBe(
      "https://www.jaijinendrasweets.com/auth/callback?next=%2Faccount&flow=email",
    );
  });

  it("rejects invalid emails without calling Supabase", async () => {
    const { sendEmailCodeAction } = await loadActions();
    const state = await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: "nope" }),
    );
    expect(state).toMatchObject({ status: "error", error: "invalid_email" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("maps Supabase's resend interval error", async () => {
    auth.signInWithOtp.mockResolvedValue({
      data: {},
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "For security purposes, you can only request this after 30 seconds.",
      },
    });
    const { sendEmailCodeAction } = await loadActions();
    const state = await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: "asha@example.com" }),
    );
    expect(state).toMatchObject({ status: "error", error: "otp_rate_limited" });
  });

  it("applies the app rate limit", async () => {
    rateLimitOk = false;
    const { sendEmailCodeAction } = await loadActions();
    const state = await sendEmailCodeAction(
      INITIAL_EMAIL_CODE_STATE,
      form({ email: "asha@example.com" }),
    );
    expect(state).toMatchObject({ status: "error", error: "too_many_attempts" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });
});

describe("verifyEmailCodeAction", () => {
  it("verifies the code and redirects to next", async () => {
    const { verifyEmailCodeAction } = await loadActions();
    await expect(
      verifyEmailCodeAction(
        INITIAL_AUTH_ACTION_STATE,
        form({ email: "asha@example.com", token: "123 456", next: "/checkout" }),
      ),
    ).rejects.toMatchObject({ url: "/checkout" });
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: "asha@example.com",
      token: "123456",
      type: "email",
    });
  });

  it("returns invalid_otp for a wrong or expired code", async () => {
    auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "otp_expired", message: "Token has expired or is invalid" },
    });
    const { verifyEmailCodeAction } = await loadActions();
    const state = await verifyEmailCodeAction(
      INITIAL_AUTH_ACTION_STATE,
      form({ email: "asha@example.com", token: "000000" }),
    );
    expect(state.error).toBe("invalid_otp");
  });

  it("does not call Supabase for malformed codes", async () => {
    const { verifyEmailCodeAction } = await loadActions();
    const state = await verifyEmailCodeAction(
      INITIAL_AUTH_ACTION_STATE,
      form({ email: "asha@example.com", token: "12" }),
    );
    expect(state.error).toBe("invalid_otp");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("signs admins out and sends them to the admin login", async () => {
    profileRole = "admin";
    const { verifyEmailCodeAction } = await loadActions();
    const state = await verifyEmailCodeAction(
      INITIAL_AUTH_ACTION_STATE,
      form({ email: "owner@example.com", token: "123456" }),
    );
    expect(state.error).toBe("admin_use_admin_login");
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe("signInWithPasswordAction", () => {
  it("returns a friendly error instead of redirecting on bad passwords", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    const { signInWithPasswordAction } = await loadActions();
    const state = await signInWithPasswordAction(
      INITIAL_AUTH_ACTION_STATE,
      form({ email: "asha@example.com", password: "wrong-pass" }),
    );
    expect(state.error).toBe("invalid_credentials");
  });

  it("points unconfirmed accounts to the email code", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "email_not_confirmed", message: "Email not confirmed" },
    });
    const { signInWithPasswordAction } = await loadActions();
    const state = await signInWithPasswordAction(
      INITIAL_AUTH_ACTION_STATE,
      form({ email: "asha@example.com", password: "whatever1" }),
    );
    expect(state.error).toBe("email_not_confirmed");
  });

  it("redirects to a safe next on success", async () => {
    const { signInWithPasswordAction } = await loadActions();
    await expect(
      signInWithPasswordAction(
        INITIAL_AUTH_ACTION_STATE,
        form({
          email: "asha@example.com",
          password: "correct-horse",
          next: "https://evil.com",
        }),
      ),
    ).rejects.toMatchObject({ url: "/account" });
  });
});
