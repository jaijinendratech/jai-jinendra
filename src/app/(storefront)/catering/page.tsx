import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CateringEnquiryForm } from "@/components/promise/CateringEnquiryForm";
import { Breadcrumbs } from "@/components/shared/Breadcrumbs";
import { cateringPage } from "@/data/promise-pages";

export const metadata: Metadata = {
  title: cateringPage.metaTitle,
  description: cateringPage.metaDescription,
  alternates: { canonical: "/catering" },
  openGraph: {
    title: cateringPage.metaTitle,
    description: cateringPage.metaDescription,
    url: "/catering",
  },
};

export default function CateringPage() {
  return (
    <main className="container-jj py-6 md:py-10">
      <Breadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Catering" }]}
      />

      <section className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <div>
          <p className="label-sm uppercase tracking-widest text-primary">
            {cateringPage.eyebrow}
          </p>
          <h1 className="font-display mt-2 text-3xl font-semibold text-on-surface md:text-4xl">
            {cateringPage.title}
          </h1>
          <p className="mt-4 text-sm leading-7 text-on-surface-variant md:text-base">
            {cateringPage.intro}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="#catering-enquiry"
              className="inline-flex rounded-lg bg-primary-container px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary"
            >
              Plan your event
            </a>
            <Link
              href="/sweets"
              className="inline-flex rounded-lg border border-primary-container px-5 py-2.5 text-sm font-semibold text-primary hover:bg-primary/5"
            >
              Browse our sweets
            </Link>
          </div>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low">
          <Image
            src={cateringPage.image}
            alt={cateringPage.imageAlt}
            fill
            sizes="(max-width:1024px) 100vw, 50vw"
            className="object-cover"
            preload
            fetchPriority="high"
          />
        </div>
      </section>

      <section className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cateringPage.benefits.map((item) => (
          <article
            key={item.title}
            className="rounded-xl border border-outline-variant/25 bg-surface-container-low p-5"
          >
            <h2 className="font-display text-lg font-semibold text-on-surface">
              {item.title}
            </h2>
            <p className="mt-2 text-sm leading-6 text-on-surface-variant">
              {item.body}
            </p>
          </article>
        ))}
      </section>

      <section className="mt-14 grid gap-8 lg:grid-cols-2 lg:gap-12">
        <div>
          <h2 className="font-display text-2xl font-semibold text-on-surface">
            Occasions we cater
          </h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {cateringPage.occasions.map((occasion) => (
              <li
                key={occasion}
                className="rounded-lg border border-outline-variant/25 bg-surface px-4 py-3 text-sm font-medium text-on-surface"
              >
                {occasion}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm leading-6 text-on-surface-variant">
            {cateringPage.occasionsNote}
          </p>
        </div>
        <div>
          <h2 className="font-display text-2xl font-semibold text-on-surface">
            How it works
          </h2>
          <ol className="mt-4 space-y-4">
            {cateringPage.steps.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-sm font-semibold text-white">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-on-surface">{step.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-on-surface-variant">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="catering-enquiry" className="mt-12 max-w-3xl scroll-mt-24">
        <CateringEnquiryForm />
      </section>
    </main>
  );
}
