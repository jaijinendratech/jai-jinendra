import { AccountNav } from "@/components/account/AccountNav";
import { Breadcrumbs } from "@/components/shared/Breadcrumbs";

/**
 * Page frame for every /account route: breadcrumb, greeting, nav and content.
 *
 * Mobile: one column whose track is `minmax(0,1fr)`. A plain implicit grid
 * column sizes to the nav's min-content width (all pills side by side, ~560px),
 * which pushed the whole dashboard wider than the phone screen.
 */
export function AccountShell({
  greeting,
  children,
}: {
  greeting: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex-1">
      <main className="container-jj py-5 md:py-10">
        <Breadcrumbs
          items={[{ label: "Home", href: "/" }, { label: "Account" }]}
        />

        <div className="mt-3 min-w-0 md:mt-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
            My account
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold text-on-surface [overflow-wrap:anywhere] sm:text-3xl md:text-4xl">
            Namaste, {greeting}
          </h1>
        </div>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-5 md:mt-8 md:grid-cols-[200px_minmax(0,1fr)] md:gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
          <AccountNav />
          <div className="min-w-0">{children}</div>
        </div>
      </main>
    </div>
  );
}
