import { describe, expect, it } from "vitest";
import {
  authCallbackUrl,
  authErrorKind,
  classifyCallbackFailure,
  parseAuthCallbackFlow,
  parseLoginPrefillEmail,
  isValidEmail,
  isValidOtp,
  normalizeEmail,
  normalizeOtp,
  passwordErrorCode,
  resolveLoginNext,
  sendCodeErrorCode,
  verifyCodeErrorCode,
} from "@/lib/auth-login";
import { authErrorMessage, loginNoticeMessage } from "@/lib/auth-messages";

describe("resolveLoginNext", () => {
  it("uses a safe form value", () => {
    expect(resolveLoginNext("/checkout", null)).toBe("/checkout");
    expect(resolveLoginNext(" /account/orders/1 ", null)).toBe(
      "/account/orders/1",
    );
  });

  it("blocks open redirects from the form", () => {
    for (const bad of [
      "//evil.com",
      "https://evil.com",
      "/\\evil.com",
      "/foo//bar",
      "javascript:alert(1)",
    ]) {
      expect(resolveLoginNext(bad, null)).toBe("/account");
    }
  });

  it("falls back to the /login Referer query when the form value is empty", () => {
    expect(
      resolveLoginNext(
        "",
        "https://www.jaijinendrasweets.com/login?next=%2Fcheckout",
      ),
    ).toBe("/checkout");
    expect(
      resolveLoginNext(
        null,
        "https://www.jaijinendrasweets.com/login?next=%2F%2Fevil.com",
      ),
    ).toBe("/account");
  });

  it("ignores Referers that are not the login page or are malformed", () => {
    expect(
      resolveLoginNext("", "https://www.jaijinendrasweets.com/cart?next=/checkout"),
    ).toBe("/account");
    expect(resolveLoginNext("", "not a url")).toBe("/account");
    expect(resolveLoginNext(undefined, undefined)).toBe("/account");
  });

  it("prefers the form value over the Referer", () => {
    expect(
      resolveLoginNext(
        "/account",
        "https://www.jaijinendrasweets.com/login?next=/checkout",
      ),
    ).toBe("/account");
  });
});

describe("email + code helpers", () => {
  it("normalizes and validates emails", () => {
    expect(normalizeEmail("  Foo@Example.COM ")).toBe("foo@example.com");
    expect(isValidEmail("foo@example.com")).toBe(true);
    expect(isValidEmail("foo@example")).toBe(false);
    expect(isValidEmail("foo bar@example.com")).toBe(false);
  });

  it("strips separators from pasted codes and accepts 6-10 digits", () => {
    expect(normalizeOtp("123 456")).toBe("123456");
    expect(normalizeOtp("12-34-56")).toBe("123456");
    expect(isValidOtp("123456")).toBe(true);
    expect(isValidOtp("12345678")).toBe(true);
    expect(isValidOtp("12345")).toBe(false);
    expect(isValidOtp("12345a")).toBe(false);
    expect(isValidOtp("12345678901")).toBe(false);
  });
});

describe("authErrorKind", () => {
  it("maps Supabase auth errors", () => {
    expect(
      authErrorKind({ code: "invalid_credentials", message: "Invalid login credentials" }),
    ).toBe("invalid_credentials");
    expect(authErrorKind({ message: "Invalid login credentials" })).toBe(
      "invalid_credentials",
    );
    expect(
      authErrorKind({ code: "email_not_confirmed", message: "Email not confirmed" }),
    ).toBe("confirm_email");
    expect(
      authErrorKind({
        code: "otp_expired",
        message: "Token has expired or is invalid",
      }),
    ).toBe("invalid_otp");
    expect(
      authErrorKind({
        code: "over_email_send_rate_limit",
        message: "For security purposes, you can only request this after 42 seconds.",
      }),
    ).toBe("otp_rate_limited");
    expect(authErrorKind({ code: "over_request_rate_limit", message: "" })).toBe(
      "too_many_attempts",
    );
    expect(authErrorKind({ message: "Signups not allowed for otp" })).toBe(
      "signups_disabled",
    );
    expect(authErrorKind({ message: "boom" })).toBe("other");
  });

  it("maps kinds to page error codes that all have friendly copy", () => {
    const codes = [
      passwordErrorCode("invalid_credentials"),
      passwordErrorCode("confirm_email"),
      passwordErrorCode("too_many_attempts"),
      sendCodeErrorCode("otp_rate_limited"),
      sendCodeErrorCode("too_many_attempts"),
      sendCodeErrorCode("other"),
      verifyCodeErrorCode("invalid_otp"),
      verifyCodeErrorCode("too_many_attempts"),
      "invalid_email",
      "callback_failed",
      "google_failed",
      "admin_use_admin_login",
    ];
    for (const code of codes) {
      expect(authErrorMessage(code), code).toBeTruthy();
    }
    expect(passwordErrorCode("confirm_email")).toBe("email_not_confirmed");
    expect(sendCodeErrorCode("signups_disabled")).toBe("otp_send_failed");
  });

  it("nudges password failures toward the email code", () => {
    expect(authErrorMessage("invalid_credentials")).toMatch(/email code/i);
    expect(authErrorMessage("email_not_confirmed")).toMatch(/email code/i);
  });
});

describe("login page prefill + notices", () => {
  it("accepts only valid emails for prefill", () => {
    expect(parseLoginPrefillEmail(" Foo@Example.com ")).toBe("foo@example.com");
    expect(parseLoginPrefillEmail("not-an-email")).toBeNull();
    expect(parseLoginPrefillEmail("<script>@x")).toBeNull();
    expect(parseLoginPrefillEmail("")).toBeNull();
    expect(parseLoginPrefillEmail(null)).toBeNull();
  });

  it("has friendly copy for card notices", () => {
    expect(loginNoticeMessage("email_confirmed")).toMatch(/email is confirmed/i);
    expect(loginNoticeMessage("confirm_email")).toBeTruthy();
    expect(loginNoticeMessage("nope")).toBeNull();
  });

  it("never describes a link failure as a wrong password", () => {
    expect(authErrorMessage("callback_failed")).not.toMatch(/password/i);
    expect(authErrorMessage("callback_failed")).toMatch(/different browser/i);
  });
});

describe("auth callback URLs", () => {
  it("builds a callback URL with a safe next and the flow marker", () => {
    const url = new URL(
      authCallbackUrl("https://www.jaijinendrasweets.com/", "/checkout", "email"),
    );
    expect(url.pathname).toBe("/auth/callback");
    expect(url.searchParams.get("next")).toBe("/checkout");
    expect(url.searchParams.get("flow")).toBe("email");
    expect(
      new URL(authCallbackUrl("https://x.test", "//evil.com", "google")).searchParams.get(
        "next",
      ),
    ).toBe("/account");
  });

  it("parses only known flows", () => {
    expect(parseAuthCallbackFlow("email")).toBe("email");
    expect(parseAuthCallbackFlow("google")).toBe("google");
    expect(parseAuthCallbackFlow("other")).toBeNull();
    expect(parseAuthCallbackFlow(null)).toBeNull();
  });
});

describe("classifyCallbackFailure", () => {
  const base = {
    flow: null,
    hasCode: false,
    hasTokenHash: false,
    otpType: null,
    providerError: null,
    providerErrorCode: null,
    exchangeErrorCode: null,
  } as const;

  it("email link code that could not be exchanged: email is confirmed", () => {
    expect(
      classifyCallbackFailure({ ...base, flow: "email", hasCode: true }),
    ).toEqual({ param: "notice", value: "email_confirmed" });
    expect(
      classifyCallbackFailure({
        ...base,
        hasCode: true,
        exchangeErrorCode: "pkce_code_verifier_not_found",
      }),
    ).toEqual({ param: "notice", value: "email_confirmed" });
    expect(
      classifyCallbackFailure({ ...base, hasCode: true, otpType: "signup" }),
    ).toEqual({ param: "notice", value: "email_confirmed" });
  });

  it("Google failures stay Google failures", () => {
    expect(
      classifyCallbackFailure({
        ...base,
        flow: "google",
        hasCode: true,
        exchangeErrorCode: "pkce_code_verifier_not_found",
      }),
    ).toEqual({ param: "error", value: "google_failed" });
    expect(
      classifyCallbackFailure({ ...base, flow: "google", providerError: "access_denied" }),
    ).toEqual({ param: "error", value: "google_failed" });
    expect(
      classifyCallbackFailure({ ...base, providerError: "access_denied" }),
    ).toEqual({ param: "error", value: "google_failed" });
  });

  it("expired / unknown email links fall back to callback_failed", () => {
    expect(
      classifyCallbackFailure({
        ...base,
        providerError: "access_denied",
        providerErrorCode: "otp_expired",
      }),
    ).toEqual({ param: "error", value: "callback_failed" });
    expect(
      classifyCallbackFailure({ ...base, flow: "email", providerError: "access_denied" }),
    ).toEqual({ param: "error", value: "callback_failed" });
    expect(
      classifyCallbackFailure({ ...base, hasTokenHash: true, otpType: "signup" }),
    ).toEqual({ param: "error", value: "callback_failed" });
    expect(classifyCallbackFailure(base)).toEqual({
      param: "error",
      value: "callback_failed",
    });
    expect(
      classifyCallbackFailure({ ...base, hasCode: true, exchangeErrorCode: "flow_state_expired" }),
    ).toEqual({ param: "error", value: "callback_failed" });
  });
});
