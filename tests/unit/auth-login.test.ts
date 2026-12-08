import { describe, expect, it } from "vitest";
import {
  authErrorKind,
  isValidEmail,
  isValidOtp,
  normalizeEmail,
  normalizeOtp,
  passwordErrorCode,
  resolveLoginNext,
  sendCodeErrorCode,
  verifyCodeErrorCode,
} from "@/lib/auth-login";
import { authErrorMessage } from "@/lib/auth-messages";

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
