import type { Metadata } from "next";
import { AccountProfileForm } from "@/components/account/AccountProfileForm";
import { getProfile, requireUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Profile",
  robots: { index: false, follow: false },
};

export default async function AccountProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { notice, error } = await searchParams;
  const user = await requireUser("/login?next=/account/profile");
  const profile = await getProfile(user.id);

  return (
    <AccountProfileForm
      fullName={profile?.full_name ?? ""}
      email={profile?.email ?? user.email ?? ""}
      phone={profile?.phone ?? user.phone ?? ""}
      supabaseReady={isSupabaseConfigured()}
      notice={notice}
      error={error}
    />
  );
}
