"use client";

import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { toast } from "@heroui/react";
import {
  CircleAlert,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  Eye,
  Gift,
  Images,
  Info,
  Layers,
  Link2,
  Megaphone,
  MousePointerClick,
  Package,
  Settings2,
  Sparkles,
  Tag,
} from "lucide-react";
import { isNextRedirectError } from "@/lib/admin/is-redirect-error";
import { saveHomepageContentAction } from "@/lib/admin/actions";
import { fieldClassName, labelClassName } from "@/components/admin/ui";
import { AdminIconButton } from "@/components/admin/AdminIconButton";
import {
  FESTIVE_SPECIAL_MAX_PRODUCTS,
  festiveTagSlug,
  isFestiveTag,
  type FestiveSpecialContent,
} from "@/lib/catalog/festive";
import {
  FestiveProductPicker,
  type FestiveProductOption,
} from "./FestiveProductPicker";

type Slide = { id: string; src: string; alt: string };

/** Festive text fields are cut to this length on save (see the action). */
const FESTIVE_MAX = 300;

/** Numbered, collapsible card. Closed sections stay in the form and still save. */
function Section({
  n,
  title,
  icon,
  children,
  defaultOpen = true,
}: {
  n?: number;
  title: string;
  icon: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-xl border border-outline-variant/25 bg-white shadow-sm"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="text-primary" aria-hidden>
          {icon}
        </span>
        <h2 className="flex-1 text-lg font-bold text-on-surface">
          {n ? `${n}. ` : ""}
          {title}
        </h2>
        <ChevronDown
          className="h-5 w-5 text-on-surface-variant transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="border-t border-outline-variant/15 px-5 py-4">{children}</div>
    </details>
  );
}

/** Tinted sub-panel inside a section (General settings, Call to action, …). */
function Panel({
  title,
  icon,
  hint,
  children,
  className = "",
}: {
  title: string;
  icon: ReactNode;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-lg border border-outline-variant/25 ${className}`}
    >
      <div className="flex items-center gap-2 bg-surface-container-low px-4 py-2.5">
        <span className="text-primary" aria-hidden>
          {icon}
        </span>
        <h3 className="text-sm font-bold text-on-surface">
          {title}
          {hint ? (
            <span className="font-normal text-on-surface-variant"> {hint}</span>
          ) : null}
        </h3>
      </div>
      <div className="space-y-3 p-4">{children}</div>
    </div>
  );
}

/** Label on the left, field on the right (stacks on small screens). */
function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center sm:gap-4">
      <span className="text-sm font-semibold text-on-surface">{label}</span>
      {children}
    </div>
  );
}

/** Text input with a live character count inside the right edge. */
function CountedInput({
  value,
  max,
  wrapperClassName = "",
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  value: string;
  max?: number;
  wrapperClassName?: string;
}) {
  return (
    <div className={`relative ${wrapperClassName}`}>
      <input
        {...props}
        value={value}
        maxLength={max}
        className={`${fieldClassName()} mt-0! pr-16`}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-on-surface-variant">
        {max ? `${value.length}/${max}` : value.length}
      </span>
    </div>
  );
}

function Switch({
  name,
  checked,
  onChange,
  label,
}: {
  name: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer items-center">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
        aria-label={label}
      />
      <span className="h-6 w-11 rounded-full bg-outline-variant/50 transition-colors peer-checked:bg-primary-container peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary" />
      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
    </label>
  );
}

/**
 * Save status badge + save button. Uses useFormStatus, so it must render
 * inside the form: state set inside a form action only commits once the
 * action finishes, which would hide the pending state entirely.
 */
function SaveBar({ dirty }: { dirty: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
          pending
            ? "border-outline-variant/40 text-on-surface-variant"
            : dirty
              ? "border-amber-300 bg-amber-50 text-amber-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
        }`}
        role="status"
      >
        {pending ? (
          "Saving…"
        ) : dirty ? (
          <>
            <CircleAlert className="h-3.5 w-3.5" aria-hidden />
            Unsaved changes
          </>
        ) : (
          <>
            <CircleCheck className="h-3.5 w-3.5" aria-hidden />
            All changes live
          </>
        )}
      </span>
      <AdminIconButton
        type="submit"
        label={pending ? "Saving…" : "Save homepage content"}
        icon="save"
        variant="primary"
        showLabel
        loading={pending}
        className="h-10! px-4!"
      />
    </div>
  );
}

type EditorValues = {
  announcement: string;
  celebrationTitle: string;
  celebrationBody: string;
  thaliDiscountPercent: number;
  festive: FestiveSpecialContent;
};

export function HomepageContentEditor({
  announcement: initialAnnouncement,
  celebrationTitle: initialTitle,
  celebrationBody: initialBody,
  thaliDiscountPercent: initialThaliDiscountPercent,
  festive: initialFestive,
  productOptions,
  slides,
}: {
  announcement: string;
  celebrationTitle: string;
  celebrationBody: string;
  thaliDiscountPercent: number;
  festive: FestiveSpecialContent;
  productOptions: FestiveProductOption[];
  slides: Slide[];
}) {
  const [announcement, setAnnouncement] = useState(initialAnnouncement);
  const [celebrationTitle, setCelebrationTitle] = useState(initialTitle);
  const [celebrationBody, setCelebrationBody] = useState(initialBody);
  const [thaliDiscountPercent, setThaliDiscountPercent] = useState(
    initialThaliDiscountPercent,
  );
  const [festive, setFestive] = useState(initialFestive);
  // Last saved values, to tell the admin whether anything is unsaved.
  const [saved, setSaved] = useState<EditorValues>({
    announcement: initialAnnouncement,
    celebrationTitle: initialTitle,
    celebrationBody: initialBody,
    thaliDiscountPercent: initialThaliDiscountPercent,
    festive: initialFestive,
  });
  const current: EditorValues = {
    announcement,
    celebrationTitle,
    celebrationBody,
    thaliDiscountPercent,
    festive,
  };
  const dirty = JSON.stringify(current) !== JSON.stringify(saved);

  const setFest = <K extends keyof FestiveSpecialContent>(
    key: K,
    value: FestiveSpecialContent[K],
  ) => setFestive((f) => ({ ...f, [key]: value }));
  const previewSlide = slides[0];
  const tag = festive.collectionTag.trim();
  const tagSlug = tag ? festiveTagSlug(tag) : "";
  const tagValid = !tag || isFestiveTag(tag);

  return (
    <form
      action={async (formData) => {
        try {
          await saveHomepageContentAction(formData);
          setSaved(current);
          toast.success("Homepage content saved and live");
        } catch (err) {
          if (isNextRedirectError(err)) throw err;
          toast.danger(
            err instanceof Error ? err.message : "Could not save homepage content.",
          );
        }
      }}
      className="space-y-6"
    >
      {/* Header: breadcrumb, title, save status and the save button. */}
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-end justify-between gap-3 border-b border-outline-variant/20 bg-surface/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <div>
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1 text-xs text-on-surface-variant"
          >
            <span>Content</span>
            <ChevronRight className="h-3 w-3" aria-hidden />
            <span>Homepage content</span>
          </nav>
          <h1 className="mt-1 text-2xl font-bold text-on-surface">
            Homepage content
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Tune the welcome, announcements and celebration moments.
          </p>
        </div>
        <SaveBar dirty={dirty} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,420px)]">
        {/* Left: editable sections */}
        <div className="min-w-0 space-y-5">
          <Section n={1} title="Announcement" icon={<Megaphone className="h-5 w-5" />}>
            <Row label="Announcement bar text">
              <CountedInput
                name="announcement"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Free shipping on orders above ₹999!"
              />
            </Row>
          </Section>

          <Section n={2} title="Celebration banner" icon={<Gift className="h-5 w-5" />}>
            <div className="space-y-3">
              <Row label="Title">
                <CountedInput
                  name="celebrationTitle"
                  value={celebrationTitle}
                  onChange={(e) => setCelebrationTitle(e.target.value)}
                />
              </Row>
              <Row label="Body / description">
                <CountedInput
                  name="celebrationBody"
                  value={celebrationBody}
                  onChange={(e) => setCelebrationBody(e.target.value)}
                />
              </Row>
            </div>
          </Section>

          <Section
            n={3}
            title="Festive special section"
            icon={<Sparkles className="h-5 w-5" />}
          >
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="General settings" icon={<Settings2 className="h-4 w-4" />}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-on-surface">
                      Show section on homepage
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Display the festive special section on the home page.
                    </p>
                  </div>
                  <Switch
                    name="festiveEnabled"
                    checked={festive.enabled}
                    onChange={(v) => setFest("enabled", v)}
                    label="Show festive section on homepage"
                  />
                </div>
                <label className={labelClassName()}>
                  Small label
                  <CountedInput
                    name="festiveEyebrow"
                    value={festive.eyebrow}
                    max={FESTIVE_MAX}
                    onChange={(e) => setFest("eyebrow", e.target.value)}
                    wrapperClassName="mt-1.5"
                  />
                </label>
                <label className={labelClassName()}>
                  Heading (e.g. Diwali Specials)
                  <CountedInput
                    name="festiveTitle"
                    value={festive.title}
                    max={FESTIVE_MAX}
                    onChange={(e) => setFest("title", e.target.value)}
                    wrapperClassName="mt-1.5"
                  />
                </label>
                <label className={labelClassName()}>
                  Subtitle
                  <CountedInput
                    name="festiveSubtitle"
                    value={festive.subtitle}
                    max={FESTIVE_MAX}
                    onChange={(e) => setFest("subtitle", e.target.value)}
                    wrapperClassName="mt-1.5"
                  />
                </label>
              </Panel>

              <div className="space-y-4">
                <Panel
                  title="Call to action"
                  hint="(optional)"
                  icon={<MousePointerClick className="h-4 w-4" />}
                >
                  <Row label="Button text">
                    <CountedInput
                      name="festiveButtonLabel"
                      value={festive.buttonLabel}
                      max={FESTIVE_MAX}
                      onChange={(e) => setFest("buttonLabel", e.target.value)}
                      placeholder="Blank hides the button"
                    />
                  </Row>
                  <Row label="Button link / URL">
                    <div className="relative">
                      <Link2
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
                        aria-hidden
                      />
                      <input
                        name="festiveButtonHref"
                        value={festive.buttonHref}
                        onChange={(e) => setFest("buttonHref", e.target.value)}
                        placeholder="/catalogue/sweets"
                        className={`${fieldClassName()} mt-0! pl-9`}
                      />
                    </div>
                  </Row>
                </Panel>

                <Panel title="Festival configuration" icon={<Tag className="h-4 w-4" />}>
                  <Row label="Festival tag">
                    <div className="relative">
                      <input
                        name="festiveCollectionTag"
                        value={festive.collectionTag}
                        onChange={(e) => setFest("collectionTag", e.target.value)}
                        placeholder="Navratri Special"
                        aria-invalid={!tagValid}
                        className={`${fieldClassName()} mt-0! pr-9`}
                      />
                      {tag ? (
                        tagValid ? (
                          <CircleCheck
                            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-600"
                            aria-label="Valid festival tag"
                          />
                        ) : (
                          <CircleAlert
                            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-600"
                            aria-label="Tag must end with Special"
                          />
                        )
                      ) : null}
                    </div>
                  </Row>
                  <ul className="space-y-1.5 text-xs text-on-surface-variant">
                    <li className="flex items-start gap-2">
                      <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span>
                        Catalogue page (auto-generated):{" "}
                        {tagSlug && tagValid ? (
                          <a
                            href={`/catalogue/${tagSlug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-primary hover:underline"
                          >
                            /catalogue/{tagSlug}
                          </a>
                        ) : (
                          <span>/catalogue/&lt;tag&gt;</span>
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Package className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      Add this exact tag to any product (Products → Tags) and it
                      joins the festival page automatically.
                    </li>
                    <li className="flex items-start gap-2">
                      <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      Festival tag must end with &ldquo;Special&rdquo; (e.g.
                      Diwali Special).
                    </li>
                  </ul>
                </Panel>
              </div>

              <Panel
                title="Product management"
                hint={`(maximum ${FESTIVE_SPECIAL_MAX_PRODUCTS}, in this order)`}
                icon={<Package className="h-4 w-4" />}
                className="xl:col-span-2"
              >
                <FestiveProductPicker
                  options={productOptions}
                  selected={festive.productIds}
                  onChange={(ids) => setFest("productIds", ids)}
                  max={FESTIVE_SPECIAL_MAX_PRODUCTS}
                  fallbackTag={tag}
                />
              </Panel>
            </div>
          </Section>

          <Section
            n={4}
            title="Build Your Thali offer"
            icon={<Layers className="h-5 w-5" />}
          >
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-3 text-sm font-semibold text-on-surface">
                Discount percentage
                <span className="relative">
                  <input
                    name="thaliDiscountPercent"
                    type="number"
                    min={1}
                    max={100}
                    value={thaliDiscountPercent}
                    onChange={(e) =>
                      setThaliDiscountPercent(Number(e.target.value))
                    }
                    className={`${fieldClassName()} mt-0! w-28 pr-8`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-on-surface-variant">
                    %
                  </span>
                </span>
              </label>
              <p className="flex min-w-0 flex-1 items-start gap-2 rounded-lg bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                Shown as a badge on the home page once every thali slot is
                filled. Items still add to the cart at their regular price.
              </p>
            </div>
          </Section>

          <Section n={5} title="Hero slides" icon={<Images className="h-5 w-5" />}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-on-surface-variant">
                Managed through the Carousels module.
              </p>
              <Link
                href="/admin/content/carousels"
                className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-white px-3 py-2 text-sm font-semibold text-primary hover:bg-surface-container-low"
              >
                <ExternalLink className="h-4 w-4" aria-hidden />
                Go to Carousels → Home page
              </Link>
            </div>
          </Section>
        </div>

        {/* Right: live preview + help */}
        <aside className="space-y-5 lg:sticky lg:top-32 lg:self-start">
          <Section n={6} title="Live preview" icon={<Eye className="h-5 w-5" />}>
            <div className="overflow-hidden rounded-lg border border-outline-variant/25">
              <div className="flex items-center justify-center gap-1.5 bg-[linear-gradient(160deg,#5c1a1a_0%,#8b2e2e_45%,#c4a574_100%)] px-3 py-2 text-center text-[11px] font-semibold text-white">
                <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">{announcement || "Announcement bar"}</span>
              </div>

              <div className="relative aspect-video bg-surface-container-low">
                {previewSlide?.src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewSlide.src}
                    alt={previewSlide.alt || "Hero slide"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-on-surface-variant">
                    No home slides yet
                  </div>
                )}
              </div>

              <div className="border-t border-outline-variant/15 bg-[#faf6f0] p-4 text-center">
                <p className="font-display text-lg font-semibold text-on-surface">
                  {celebrationTitle || "Celebration title"}
                </p>
                <p className="mt-1 text-sm text-on-surface-variant">
                  {celebrationBody || "Celebration body"}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-center">
              <a
                href="/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-white px-3 py-2 text-sm font-semibold text-primary hover:bg-surface-container-low"
              >
                <ExternalLink className="h-4 w-4" aria-hidden />
                Open live site
              </a>
            </div>
          </Section>

          <Section n={7} title="Page information" icon={<Info className="h-5 w-5" />}>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="font-semibold text-on-surface">Saving</dt>
                <dd className="mt-0.5 text-xs text-on-surface-variant">
                  &ldquo;Save homepage content&rdquo; puts every section live on
                  the website at once. The badge at the top shows whether
                  anything is still unsaved.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-on-surface">Festive products</dt>
                <dd className="mt-0.5 text-xs text-on-surface-variant">
                  Pick up to {FESTIVE_SPECIAL_MAX_PRODUCTS} products and use the
                  arrows to set their order. With none picked, products with the
                  festival tag are shown.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-on-surface">Thali discount</dt>
                <dd className="mt-0.5 text-xs text-on-surface-variant">
                  The percentage shows as a badge only after every thali slot
                  is filled.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-on-surface">Collapsing sections</dt>
                <dd className="mt-0.5 text-xs text-on-surface-variant">
                  Click a section title to fold it away. Folded sections are
                  still saved.
                </dd>
              </div>
            </dl>
          </Section>
        </aside>
      </div>
    </form>
  );
}
