# Auth email templates

Branded HTML for Supabase Auth emails. Local dev picks them up from `supabase/config.toml`.

**Hosted project (production):** Supabase Dashboard → Authentication → Emails → Templates.
Paste the file contents into the template's message body and set the subject.

| Template (Dashboard name) | Subject | File |
|----------|---------|------|
| Confirm signup | `{{ .Token }} is your Jai Jinendra code` | `confirmation.html` |
| Magic Link | `{{ .Token }} is your Jai Jinendra sign-in code` | `magic_link.html` |
| Reset password | `Reset your password \| Jai Jinendra Namkeens` | `recovery.html` |
| Password changed (notification) | `Your password was changed \| Jai Jinendra Namkeens` | `password_changed.html` |

## Why code-only (no link)

Customers sign in with a 6-digit code (`signInWithOtp` + `verifyOtp`).
**Confirm signup** (new customers) and **Magic Link** (returning customers) show only `{{ .Token }}` and
deliberately contain **no** `{{ .ConfirmationURL }}` / `{{ .TokenHash }}` link:

- Gmail and other mail scanners open links in emails, which uses up the one-time token, so the
  customer's real click (or code) then fails with "expired".
- A PKCE link opened in a different browser than the one used to sign in cannot create a session.

Do not add a sign-in link back without accounting for both.

## Dashboard settings these templates assume

- Authentication → Sign In / Providers → Email: Email enabled, "Allow new users to sign up" on,
  **Email OTP Length = 6**, **Email OTP Expiration = 900** seconds (the copy says 15 minutes).
- Authentication → SMTP Settings: custom SMTP via Resend (Supabase's built-in mailer sends only a few emails per hour).

The logo loads from `https://www.jaijinendrasweets.com/brand/logo-namkeens.png`.
