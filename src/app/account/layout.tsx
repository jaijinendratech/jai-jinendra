import type { Metadata } from "next";
import { requireCustomer, getProfile } from "@/lib/auth";
import { AccountShell } from "@/components/account/AccountShell";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireCustomer("/login?next=/account");
  const profile = await getProfile(user.id);
  const greeting =
    profile?.full_name?.split(" ")[0] ||
    profile?.phone ||
    user.phone ||
    "there";

  return <AccountShell greeting={greeting}>{children}</AccountShell>;
}
