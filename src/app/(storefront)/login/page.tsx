import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Jai Jinendra account to check out and view orders.",
  robots: { index: false, follow: false },
};

/**
 * Static on purpose: no searchParams/cookies here, so the page is prerendered,
 * prefetched by <Link>, and opens instantly instead of waiting on a server
 * render behind the full-screen route loader. LoginForm reads `?next=` and
 * `?error=` in the browser; the server actions re-validate `next`.
 */
export default function LoginPage() {
  return (
    <main className="container-jj flex min-h-[70vh] items-start justify-center py-8 sm:items-center sm:py-12">
      <LoginForm />
    </main>
  );
}
