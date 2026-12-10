import Link from "next/link";
import {
  ChevronRight,
  MapPinHouse,
  PackageOpen,
  ShoppingBag,
  UserPen,
  type LucideIcon,
} from "lucide-react";
import { OrderStatusChip } from "@/components/account/OrderBadges";
import { formatINR } from "@/lib/format";
import { orderDisplayTitle } from "@/lib/orders/display";

export type OverviewOrder = {
  id: string;
  order_items: { name_snapshot: string; qty: number }[];
  status: string;
  total_paise: number;
  created_at: string;
};

const QUICK_LINKS = [
  {
    href: "/account/orders",
    label: "View orders",
    body: "Track status and history",
    icon: ShoppingBag,
  },
  {
    href: "/account/profile",
    label: "Edit profile",
    body: "Name, email, phone",
    icon: UserPen,
  },
  {
    href: "/account/addresses",
    label: "Addresses",
    body: "Delivery locations",
    icon: MapPinHouse,
  },
] satisfies { href: string; label: string; body: string; icon: LucideIcon }[];

export function AccountOverviewView({
  phone,
  email,
  name,
  recentOrders,
}: {
  phone: string | null;
  email: string | null;
  name: string | null;
  recentOrders: OverviewOrder[];
}) {
  const details = [
    { label: "Phone", value: phone },
    { label: "Email", value: email },
    { label: "Name", value: name },
  ];

  return (
    <div className="space-y-5 md:space-y-6">
      <section className="rounded-xl border border-outline-variant/30 bg-[linear-gradient(145deg,#fff8f0_0%,#ffffff_55%,#f7efe4_100%)] p-4 sm:p-6">
        <h2 className="font-display text-xl font-semibold text-on-surface sm:text-2xl">
          Overview
        </h2>
        <p className="mt-2 text-sm text-on-surface-variant">
          Manage orders, profile details, and delivery addresses in one place.
        </p>
        <dl className="mt-4 grid gap-3 sm:mt-5 sm:grid-cols-3">
          {details.map((d) => (
            <div key={d.label} className="min-w-0">
              <dt className="text-xs text-on-surface-variant">{d.label}</dt>
              {/* Long emails have no spaces: allow breaks anywhere. */}
              <dd className="font-semibold [overflow-wrap:anywhere]">
                {d.value || (
                  <span className="font-normal text-on-surface-variant">
                    Not added
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {QUICK_LINKS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-w-0 items-center gap-3 rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 transition hover:border-primary/40 sm:block"
            >
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="block min-w-0 flex-1">
                <span className="block font-semibold text-primary sm:mt-3">
                  {item.label}
                </span>
                <span className="mt-0.5 block text-sm text-on-surface-variant sm:mt-1">
                  {item.body}
                </span>
              </span>
              <ChevronRight
                className="size-5 shrink-0 text-on-surface-variant sm:hidden"
                aria-hidden
              />
            </Link>
          );
        })}
      </section>

      <section className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold">Recent orders</h3>
          <Link
            href="/account/orders"
            className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-primary hover:underline"
          >
            See all
          </Link>
        </div>

        {!recentOrders.length ? (
          <div className="mt-3 flex items-start gap-3 text-sm text-on-surface-variant">
            <PackageOpen className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <p>
              No orders yet.{" "}
              <Link href="/catalogue" className="text-primary hover:underline">
                Start shopping
              </Link>
            </p>
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-outline-variant/20">
            {recentOrders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/account/orders/${order.id}`}
                  className="group flex items-start justify-between gap-3 py-3 text-sm"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-primary [overflow-wrap:anywhere] group-hover:underline">
                      {orderDisplayTitle(order.order_items)}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-on-surface-variant sm:gap-x-2">
                      <span>
                        {new Date(order.created_at).toLocaleDateString("en-IN")}
                      </span>
                      <span aria-hidden className="hidden sm:inline">·</span>
                      <OrderStatusChip status={order.status} />
                    </span>
                  </span>
                  <span className="price shrink-0 font-bold">
                    {formatINR(order.total_paise / 100)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
