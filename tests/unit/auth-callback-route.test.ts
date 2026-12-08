import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = {
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
};
let role: string | null = "customer";

async function loadRoute() {
  vi.resetModules();
  vi.doMock("@/lib/supabase/server", () => ({
    createClient: async () => ({ auth }),
  }));
  vi.doMock("@/lib/auth", () => ({
    getProfileRole: async () => role,
  }));
  return import("@/app/auth/callback/route");
}

function req(query: string) {
  return new NextRequest(`https://www.jaijinendrasweets.com/auth/callback?${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "customer";
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.jaijinendrasweets.com";
  auth.exchangeCodeForSession.mockResolvedValue({
    data: { user: { id: "u1" } },
    error: null,
  });
  auth.verifyOtp.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe("/auth/callback", () => {
  it("exchanges the OAuth code and returns to next", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&next=%2Fcheckout"));
    expect(res.headers.get("location")).toBe(
      "https://www.jaijinendrasweets.com/checkout",
    );
  });

  it("verifies email-link token_hash sign-ins", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("token_hash=th&type=email&next=%2Fcheckout"));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "th", type: "email" });
    expect(res.headers.get("location")).toBe(
      "https://www.jaijinendrasweets.com/checkout",
    );
  });

  it("does not accept recovery links as sign-ins", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("token_hash=th&type=recovery"));
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("error=callback_failed");
  });

  it("blocks open redirects in next", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&next=%2F%2Fevil.com"));
    expect(res.headers.get("location")).toBe(
      "https://www.jaijinendrasweets.com/account",
    );
  });

  it("reports a failed exchange without blaming the password", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: null },
      error: { message: "invalid flow state" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&next=%2Fcheckout"));
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBe("callback_failed");
    expect(location.searchParams.get("next")).toBe("/checkout");
  });

  it("maps a cancelled Google prompt to google_failed", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("error=access_denied&next=%2Fcheckout"));
    expect(res.headers.get("location")).toContain("error=google_failed");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("maps an expired email link to callback_failed, not a Google error", async () => {
    const { GET } = await loadRoute();
    const res = await GET(
      req("error=access_denied&error_code=otp_expired&next=%2Fcheckout"),
    );
    expect(res.headers.get("location")).toContain("error=callback_failed");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("tells the customer their email is confirmed when an email link is opened in another browser", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "pkce_code_verifier_not_found", message: "verifier missing" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&flow=email&next=%2Fcheckout"));
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("notice")).toBe("email_confirmed");
    expect(location.searchParams.get("error")).toBeNull();
    expect(location.searchParams.get("next")).toBe("/checkout");
  });

  it("treats legacy (unmarked) confirm links with a missing verifier as confirmed, never invalid_credentials", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "pkce_code_verifier_not_found", message: "verifier missing" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&next=%2Faccount"));
    const location = res.headers.get("location")!;
    expect(location).toContain("notice=email_confirmed");
    expect(location).not.toContain("invalid_credentials");
  });

  it("survives an exchange that throws instead of returning an error", async () => {
    auth.exchangeCodeForSession.mockRejectedValue(
      Object.assign(new Error("verifier missing"), {
        code: "pkce_code_verifier_not_found",
      }),
    );
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&flow=email"));
    expect(res.headers.get("location")).toContain("notice=email_confirmed");
  });

  it("reports a failed Google exchange as a Google error", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "pkce_code_verifier_not_found", message: "verifier missing" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&flow=google&next=%2Fcheckout"));
    expect(res.headers.get("location")).toContain("error=google_failed");
  });

  it("maps an expired email link with the flow marker to callback_failed", async () => {
    const { GET } = await loadRoute();
    const res = await GET(req("error=access_denied&flow=email&next=%2Fcheckout"));
    expect(res.headers.get("location")).toContain("error=callback_failed");
  });

  it("maps a failed token_hash link to callback_failed", async () => {
    auth.verifyOtp.mockResolvedValue({
      data: { user: null },
      error: { code: "otp_expired", message: "Token has expired or is invalid" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("token_hash=th&type=signup&next=%2Faccount"));
    expect(res.headers.get("location")).toContain("error=callback_failed");
  });

  it("keeps next open-redirect safe on failures", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: null },
      error: { code: "pkce_code_verifier_not_found", message: "x" },
    });
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc&flow=email&next=%2F%2Fevil.com"));
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe("https://www.jaijinendrasweets.com");
    expect(location.searchParams.get("next")).toBe("/account");
  });

  it("signs admins out", async () => {
    role = "admin";
    const { GET } = await loadRoute();
    const res = await GET(req("code=abc"));
    expect(auth.signOut).toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("error=admin_use_admin_login");
  });
});
