"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  Store,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { signOutAction } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { AdminConfirmDialog } from "@/components/admin/AdminConfirmDialog";

const NAV: {
  href: string;
  label: string;
  exact?: boolean;
  icon: LucideIcon;
}[] = [
  { href: "/account", label: "Overview", exact: true, icon: LayoutDashboard },
  { href: "/account/orders", label: "Orders", icon: Package },
  { href: "/account/profile", label: "Profile", icon: UserRound },
  { href: "/account/addresses", label: "Addresses", icon: MapPin },
];

// Mobile: rounded pills in a horizontal scroller that bleeds to the screen
// edges (container-jj is 90vw + 1rem padding). md+: vertical sidebar list.
const itemBase =
  "flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition md:rounded-lg md:border-transparent md:px-3";
const itemIdle =
  "border-outline-variant/40 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-primary md:bg-transparent";
const itemActive = "border-primary bg-primary text-white";

export function AccountNav() {
  const pathname = usePathname();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const signOutForm = useRef<HTMLFormElement>(null);
  const scroller = useRef<HTMLUListElement>(null);

  // On phones the active pill (e.g. "Addresses") can start off-screen; scroll
  // the strip itself (never the page) so it is visible.
  useEffect(() => {
    const list = scroller.current;
    const active = list?.querySelector<HTMLElement>("[aria-current=page]");
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    const listBox = list.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left < listBox.left || box.right > listBox.right) {
      list.scrollLeft += box.left - listBox.left - 16;
    }
  }, [pathname]);

  const openSignOut = () => setConfirmOpen(true);

  return (
    <nav aria-label="Account" className="min-w-0 md:space-y-4">
      <ul
        ref={scroller}
        className="-mx-[calc(5vw+1rem)] flex gap-2 overflow-x-auto px-[calc(5vw+1rem)] pb-1 [scrollbar-width:none] md:mx-0 md:flex-col md:gap-1 md:overflow-visible md:px-0 md:pb-0 [&::-webkit-scrollbar]:hidden"
      >
        {NAV.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(itemBase, active ? itemActive : itemIdle)}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
        <li className="shrink-0">
          <Link href="/" className={cn(itemBase, itemIdle)}>
            <Store className="size-[18px] shrink-0" aria-hidden />
            Back to store
          </Link>
        </li>
        {/* Mobile only: sign out lives at the end of the pill strip. */}
        <li className="shrink-0 md:hidden">
          <button
            type="button"
            onClick={openSignOut}
            className={cn(itemBase, itemIdle)}
          >
            <LogOut className="size-[18px] shrink-0" aria-hidden />
            Sign out
          </button>
        </li>
      </ul>

      <form ref={signOutForm} action={signOutAction} className="hidden md:block">
        <button
          type="button"
          onClick={openSignOut}
          className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-outline-variant/40 px-3 text-sm font-semibold text-on-surface-variant hover:border-primary hover:text-primary"
        >
          <LogOut className="size-[18px] shrink-0" aria-hidden />
          Sign out
        </button>
      </form>

      <AdminConfirmDialog
        isOpen={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Sign out?"
        message="You will need to sign in again to view your orders or check out."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        danger={false}
        onConfirm={() => {
          setConfirmOpen(false);
          signOutForm.current?.requestSubmit();
        }}
      />
    </nav>
  );
}
