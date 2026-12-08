const AUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials:
    "That email and password don't match. Forgot your password? Sign in with an email code instead, no password needed.",
  email_not_confirmed:
    "Your email isn't confirmed yet. Sign in with an email code instead, it confirms your email too.",
  email_registered: "This email is already registered. Sign in instead.",
  weak_password: "Password must be at least 8 characters.",
  admin_use_admin_login: "Admin accounts must sign in at the admin login page.",
  too_many_attempts: "Too many attempts. Please wait a few minutes and try again.",
  google_failed: "Google sign-in could not start. Please try again.",
  callback_failed:
    "That sign-in link has expired or was opened in a different browser. Please sign in again.",
  terms_required:
    "Please agree to the Terms & Conditions and Privacy Policy to continue.",
  invalid_email: "Please enter a valid email address.",
  invalid_otp: "That code is incorrect or has expired. Check the latest email or request a new code.",
  otp_failed: "We could not send the code. Please try again.",
  otp_send_failed:
    "We couldn't send the code right now. Please try again, or continue with Google.",
  otp_rate_limited:
    "A code was just sent. Please wait a minute before requesting another one.",
  invalid_phone: "Please enter a valid phone number.",
  unauthorized: "You don't have access to that page.",
};

/** Friendly copy for a known auth error code, or null when unknown. */
export function authErrorMessage(code?: string | null): string | null {
  return code ? (AUTH_ERROR_MESSAGES[code] ?? null) : null;
}
