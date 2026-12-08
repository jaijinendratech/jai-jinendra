"use client";

import {
  Suspense,
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { Alert, Button, Card, Input, Label } from "@heroui/react";
import { BrandSpinner } from "@/components/shared/BrandSpinner";
import {
  sendEmailCodeAction,
  signInWithGoogleAction,
  signInWithPasswordAction,
  verifyEmailCodeAction,
} from "@/lib/auth";
import {
  DEFAULT_LOGIN_NEXT,
  INITIAL_AUTH_ACTION_STATE,
  INITIAL_EMAIL_CODE_STATE,
  LOGIN_CARD_NOTICES,
  OTP_RESEND_COOLDOWN_SECONDS,
  authCallbackUrl,
  normalizeOtp,
  parseLoginPrefillEmail,
} from "@/lib/auth-login";
import { authErrorMessage, loginNoticeMessage } from "@/lib/auth-messages";
import { safeRedirectPath } from "@/lib/safe-redirect";

type View = "email" | "code" | "password";
type SupabaseBrowserClient = ReturnType<
  typeof import("@/lib/supabase/client").createClient
>;

/** Errors where the best next step is the password-free email code. */
const SUGGEST_CODE_ERRORS = new Set(["invalid_credentials", "email_not_confirmed"]);

const primaryButtonClass =
  "flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary-container text-base font-bold text-white hover:bg-primary disabled:cursor-not-allowed disabled:opacity-60";
const linkButtonClass =
  "inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-on-surface-variant disabled:no-underline";

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"
      />
    </svg>
  );
}

/**
 * The `next` hidden field. Isolated in its own Suspense boundary so reading the
 * query string does not opt the whole static page out of prerendering. Before
 * hydration it is empty and the server action falls back to the Referer.
 */
function NextFieldInner() {
  const searchParams = useSearchParams();
  const next = safeRedirectPath(searchParams.get("next"), DEFAULT_LOGIN_NEXT);
  return <input type="hidden" name="next" value={next} />;
}

function NextField() {
  return (
    <Suspense fallback={<input type="hidden" name="next" value="" />}>
      <NextFieldInner />
    </Suspense>
  );
}

function ErrorAlert({ code }: { code: string }) {
  const message = authErrorMessage(code) ?? "Something went wrong. Please try again.";
  return (
    <Alert status="danger" role="alert">
      <Alert.Description>
        {message}
        {code === "admin_use_admin_login" ? (
          <>
            {" "}
            <Link href="/admin/login" className="font-semibold underline">
              Admin login
            </Link>
          </>
        ) : null}
      </Alert.Description>
    </Alert>
  );
}

/**
 * `?error=` from the OAuth / email-link callback. SearchParamToasts strips it
 * from the URL after toasting, so latch the first value to keep it on the card.
 */
function UrlErrorInner() {
  const urlError = useSearchParams().get("error");
  const [latched, setLatched] = useState<string | null>(null);
  if (urlError && urlError !== latched) setLatched(urlError);
  return latched ? <ErrorAlert code={latched} /> : null;
}

function UrlError() {
  return (
    <Suspense fallback={null}>
      <UrlErrorInner />
    </Suspense>
  );
}

type UrlNoticeState = { notice: string | null; email: string | null };

/**
 * `?notice=email_confirmed` (from the callback) and legacy
 * `?notice=confirm_email&email=...` links from the old password sign-up.
 * Latches the values, prefills a valid email, then removes `notice`/`email`
 * from the address bar (keeps `next`). SearchParamToasts leaves these to us.
 */
function UrlNoticeInner({
  onEmail,
  hidden,
}: {
  onEmail: (email: string) => void;
  hidden: boolean;
}) {
  const searchParams = useSearchParams();
  const rawNotice = searchParams.get("notice");
  const notice = rawNotice && LOGIN_CARD_NOTICES.has(rawNotice) ? rawNotice : null;
  const email = parseLoginPrefillEmail(searchParams.get("email"));
  const [latched, setLatched] = useState<UrlNoticeState | null>(null);
  if (
    (notice || email) &&
    (latched?.notice !== notice || latched?.email !== email)
  ) {
    setLatched({ notice, email });
  }

  useEffect(() => {
    if (!latched) return;
    if (latched.email) onEmail(latched.email);
    const url = new URL(window.location.href);
    if (url.searchParams.has("notice") || url.searchParams.has("email")) {
      if (latched.notice) url.searchParams.delete("notice");
      url.searchParams.delete("email");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }, [latched, onEmail]);

  const message = loginNoticeMessage(latched?.notice);
  if (hidden || !message) return null;
  return (
    <Alert status="success" role="status">
      <Alert.Description>{message}</Alert.Description>
    </Alert>
  );
}

function UrlNotice(props: { onEmail: (email: string) => void; hidden: boolean }) {
  return (
    <Suspense fallback={null}>
      <UrlNoticeInner {...props} />
    </Suspense>
  );
}

export function LoginForm() {
  const [view, setView] = useState<View>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeEmail, setCodeEmail] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const [handled, setHandled] = useState({ send: 0, verify: 0, password: 0 });

  const [sendState, sendCode, sending] = useActionState(
    sendEmailCodeAction,
    INITIAL_EMAIL_CODE_STATE,
  );
  const [verifyState, verifyCode, verifying] = useActionState(
    verifyEmailCodeAction,
    INITIAL_AUTH_ACTION_STATE,
  );
  const [passwordState, signInWithPassword, signingIn] = useActionState(
    signInWithPasswordAction,
    INITIAL_AUTH_ACTION_STATE,
  );

  const codeFormRef = useRef<HTMLFormElement>(null);
  const supabaseRef = useRef<Promise<SupabaseBrowserClient> | null>(null);

  // Apply each new action result once (keyed by its timestamp).
  if (sendState.status !== "idle" && sendState.at !== handled.send) {
    setHandled((h) => ({ ...h, send: sendState.at }));
    setTouched(true);
    if (sendState.status === "sent") {
      setView("code");
      setCodeEmail(sendState.email);
      setEmail(sendState.email);
      setCode("");
      setSentAt(sendState.at);
      setSecondsLeft(OTP_RESEND_COOLDOWN_SECONDS);
      setError(null);
    } else {
      setError(sendState.error);
      // Supabase refuses a new code while the last one is still fresh (e.g. the
      // customer went back and tapped "Email me a code" again). Show the code
      // box so they can type the code already in their inbox.
      if (sendState.error === "otp_rate_limited" && sendState.email) {
        setView("code");
        setCodeEmail(sendState.email);
        setEmail(sendState.email);
        setSentAt(sendState.at);
        setSecondsLeft(OTP_RESEND_COOLDOWN_SECONDS);
      }
    }
  }
  if (verifyState.at && verifyState.at !== handled.verify) {
    setHandled((h) => ({ ...h, verify: verifyState.at }));
    setTouched(true);
    setError(verifyState.error);
    setCode("");
  }
  if (passwordState.at && passwordState.at !== handled.password) {
    setHandled((h) => ({ ...h, password: passwordState.at }));
    setTouched(true);
    setError(passwordState.error);
  }

  // Resend cooldown, measured on the client clock.
  useEffect(() => {
    if (!sentAt) return;
    const endsAt = Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000;
    const tick = () =>
      setSecondsLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [sentAt]);

  // Coming back from Google via the back button restores this page from bfcache.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setGooglePending(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // Prefill from a legacy `?email=` link, without overwriting typed input.
  const prefillEmail = useCallback((value: string) => {
    setEmail((current) => current || value);
  }, []);

  function switchView(nextView: View) {
    setView(nextView);
    setError(null);
  }

  function loadSupabase() {
    supabaseRef.current ??= import("@/lib/supabase/client").then((mod) =>
      mod.createClient(),
    );
    return supabaseRef.current;
  }

  /** Start Google OAuth in the browser: no server round trip before Google opens. */
  async function onGoogleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (googlePending) return;
    setGooglePending(true);
    setError(null);
    const form = event.currentTarget;
    try {
      const supabase = await loadSupabase();
      const next = safeRedirectPath(
        new URLSearchParams(window.location.search).get("next"),
        DEFAULT_LOGIN_NEXT,
      );
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: authCallbackUrl(window.location.origin, next, "google"),
          skipBrowserRedirect: true,
        },
      });
      if (oauthError || !data.url) throw oauthError ?? new Error("no url");
      window.location.assign(data.url);
    } catch {
      // Fall back to the server action (redirects to Google or back with ?error=).
      // Client state survives a same-route ?error= redirect, so always clear the
      // pending flag, otherwise every button on the card stays disabled.
      startTransition(async () => {
        try {
          await signInWithGoogleAction(new FormData(form));
        } catch {
          setError("google_failed");
        } finally {
          setGooglePending(false);
        }
      });
    }
  }

  function onCodeChange(raw: string) {
    const digits = normalizeOtp(raw).slice(0, 10);
    const jumped = digits.length - code.length > 1;
    setCode(digits);
    // Pasted or autofilled (one-time-code) codes submit straight away.
    if (jumped && digits.length >= 6 && !verifying) {
      window.setTimeout(() => codeFormRef.current?.requestSubmit(), 0);
    }
  }

  function sendCodeInstead() {
    const formData = new FormData();
    formData.set("email", email);
    formData.set(
      "next",
      safeRedirectPath(
        new URLSearchParams(window.location.search).get("next"),
        DEFAULT_LOGIN_NEXT,
      ),
    );
    startTransition(() => sendCode(formData));
  }

  const busy = sending || verifying || signingIn || googlePending;

  const googleForm = (
    <form action={signInWithGoogleAction} onSubmit={onGoogleSubmit}>
      <NextField />
      <button
        type="submit"
        disabled={busy}
        onPointerEnter={() => void loadSupabase()}
        onFocus={() => void loadSupabase()}
        onTouchStart={() => void loadSupabase()}
        className="flex h-12 w-full items-center justify-center gap-3 rounded-lg border-2 border-on-surface/15 bg-white text-base font-bold text-on-surface shadow-sm transition hover:border-on-surface/30 hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-60"
      >
        {googlePending ? (
          <BrandSpinner size={20} label="Opening Google" />
        ) : (
          <>
            <GoogleMark />
            Continue with Google
          </>
        )}
      </button>
    </form>
  );

  const divider = (label: string) => (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-outline-variant/40" />
      <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
        {label}
      </span>
      <span className="h-px flex-1 bg-outline-variant/40" />
    </div>
  );

  return (
    <Card className="w-full max-w-md border border-outline-variant/30 bg-surface-container-lowest shadow-sm">
      <Card.Header className="flex flex-col items-start gap-1.5 px-6 pt-7 sm:px-8 sm:pt-8">
        <h1 className="font-display text-2xl font-semibold text-on-surface">
          {view === "code" ? "Check your email" : "Sign in or sign up"}
        </h1>
        <Card.Description className="text-sm text-on-surface-variant">
          {view === "code"
            ? "Enter the code to continue. It's valid for a few minutes."
            : "New here? Your account is created automatically. No password needed."}
        </Card.Description>
      </Card.Header>

      <Card.Content className="space-y-4 px-6 pb-7 pt-3 sm:px-8 sm:pb-8">
        <div aria-live="polite" className="space-y-2 empty:hidden">
          {error ? <ErrorAlert code={error} /> : null}
          {!error && !touched ? <UrlError /> : null}
          <UrlNotice onEmail={prefillEmail} hidden={Boolean(error) || touched} />
        </div>

        {view === "email" ? (
          <>
            {googleForm}
            {divider("or use your email")}
            <form action={sendCode} className="flex flex-col gap-3">
              <NextField />
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="login-email"
                  className="text-sm font-semibold text-on-surface"
                >
                  Email
                </Label>
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  required
                  autoFocus
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="send"
                  placeholder="you@email.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-12 w-full text-base"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy}
                className={primaryButtonClass}
              >
                {sending ? (
                  <BrandSpinner size={18} label="Sending code" />
                ) : (
                  <>
                    <Mail className="h-4 w-4" aria-hidden />
                    Email me a sign-in code
                  </>
                )}
              </Button>
            </form>
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => switchView("password")}
                disabled={busy}
                className={linkButtonClass}
              >
                <KeyRound className="h-4 w-4" aria-hidden />
                Sign in with password instead
              </button>
            </div>
          </>
        ) : null}

        {view === "code" ? (
          <>
            <p className="text-sm leading-6 text-on-surface-variant">
              We sent a sign-in code to{" "}
              <span className="font-semibold text-on-surface">{codeEmail}</span>
              . Can&apos;t find it? Check Spam or Promotions.
            </p>
            <form
              ref={codeFormRef}
              action={verifyCode}
              className="flex flex-col gap-3"
            >
              <NextField />
              <input type="hidden" name="email" value={codeEmail} />
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="login-code"
                  className="text-sm font-semibold text-on-surface"
                >
                  Sign-in code
                </Label>
                <Input
                  id="login-code"
                  name="token"
                  type="text"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6,10}"
                  minLength={6}
                  maxLength={10}
                  enterKeyHint="done"
                  placeholder="Enter code"
                  value={code}
                  onChange={(event) => onCodeChange(event.target.value)}
                  className="h-14 w-full text-center font-mono text-2xl tracking-[0.4em]"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy || code.length < 6}
                className={primaryButtonClass}
              >
                {verifying ? (
                  <BrandSpinner size={18} label="Verifying" />
                ) : (
                  "Verify and continue"
                )}
              </Button>
            </form>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => switchView("email")}
                disabled={busy}
                className={linkButtonClass}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Change email
              </button>
              <form action={sendCode}>
                <NextField />
                <input type="hidden" name="email" value={codeEmail} />
                <button
                  type="submit"
                  disabled={busy || secondsLeft > 0}
                  className={linkButtonClass}
                >
                  {sending
                    ? "Sending..."
                    : secondsLeft > 0
                      ? `Resend code in ${secondsLeft}s`
                      : "Resend code"}
                </button>
              </form>
            </div>
          </>
        ) : null}

        {view === "password" ? (
          <>
            {googleForm}
            {divider("or use your password")}
            <form action={signInWithPassword} className="flex flex-col gap-3">
              <NextField />
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="login-password-email"
                  className="text-sm font-semibold text-on-surface"
                >
                  Email
                </Label>
                <Input
                  id="login-password-email"
                  name="email"
                  type="email"
                  required
                  autoFocus={!email}
                  autoComplete="username"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="you@email.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-12 w-full text-base"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="login-password"
                  className="text-sm font-semibold text-on-surface"
                >
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoFocus={Boolean(email)}
                    autoComplete="current-password"
                    enterKeyHint="go"
                    placeholder="Your password"
                    className="h-12 w-full pr-11 text-base"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-on-surface-variant hover:text-on-surface"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                  </button>
                </div>
              </div>
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy}
                className={primaryButtonClass}
              >
                {signingIn ? (
                  <BrandSpinner size={18} label="Signing in" />
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>
            {error && SUGGEST_CODE_ERRORS.has(error) && email ? (
              <Button
                variant="secondary"
                onPress={sendCodeInstead}
                isDisabled={busy}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-primary/40 bg-white font-semibold text-primary hover:bg-surface-container-low"
              >
                {sending ? (
                  <BrandSpinner size={18} label="Sending code" />
                ) : (
                  <>
                    <Mail className="h-4 w-4" aria-hidden />
                    Email me a code instead
                  </>
                )}
              </Button>
            ) : null}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => switchView("email")}
                disabled={busy}
                className={linkButtonClass}
              >
                <Mail className="h-4 w-4" aria-hidden />
                Forgot password? Use an email code
              </button>
            </div>
          </>
        ) : null}

        <p className="text-center text-xs leading-5 text-on-surface-variant">
          By continuing, you agree to our{" "}
          <Link
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-primary hover:underline"
          >
            Terms &amp; Conditions
          </Link>{" "}
          and{" "}
          <Link
            href="/terms-privacy#privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-primary hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </p>
        <p className="text-center text-xs text-on-surface-variant">
          <Link href="/catalogue" className="text-primary hover:underline">
            Continue browsing
          </Link>
        </p>
      </Card.Content>
    </Card>
  );
}
