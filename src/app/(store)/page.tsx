import Link from "next/link";
import { ArrowRight, ChevronDown, Search, Star, TicketPercent } from "lucide-react";
import { getSettings } from "@/server/settings";
import { listCategories, listProducts } from "@/server/catalog/queries";
import { getHomeContent } from "@/server/content/queries";
import { ProductGrid } from "@/components/store/product-card";
import { DynamicIcon } from "@/components/store/icon";
import { ButtonLink } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/misc";
import { mediaUrl } from "@/lib/utils";
import { LogoMark } from "@/components/store/logo";

export default async function HomePage() {
  const [settings, content, featured, popular, recent, categories] = await Promise.all([
    getSettings(),
    getHomeContent(),
    listProducts({ featured: true, take: 8 }),
    listProducts({ popular: true, take: 8 }),
    listProducts({ sort: "newest", take: 4 }),
    listCategories(),
  ]);
  const hero = content.banners[0];
  const secondaryBanners = content.banners.slice(1, 3);
  const heroImage = mediaUrl(hero?.imageKey);

  return (
    <>
      {/* HERO */}
      <section className="relative overflow-hidden border-b border-line">
        <div className="grid-bg absolute inset-0" aria-hidden />
        <div className="absolute -left-40 -top-40 size-[34rem] rounded-full bg-neon/20 blur-[120px]" aria-hidden />
        <div className="absolute -right-40 top-20 size-[28rem] rounded-full bg-violet/25 blur-[120px]" aria-hidden />
        <div className="container-x relative grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[1.15fr_1fr] lg:py-24">
          <div>
            <p className="eyebrow mb-4 flex items-center gap-2">
              <span className="size-1.5 animate-pulse-glow rounded-full bg-neon shadow-glow-sm" />
              {hero?.eyebrow ?? settings.store.tagline}
            </p>
            <h1 className="text-4xl font-bold leading-[1.05] sm:text-5xl lg:text-6xl">
              {hero ? (
                <HeroTitle title={hero.title} />
              ) : (
                <>
                  Power up your <span className="neon-text">game</span>
                </>
              )}
            </h1>
            {hero?.subtitle && <p className="mt-5 max-w-xl text-base text-muted sm:text-lg">{hero.subtitle}</p>}

            <form action="/games" className="mt-8 flex max-w-xl gap-2" role="search">
              <label className="relative flex-1">
                <span className="sr-only">Search</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 z-10 size-5 -translate-y-1/2 text-faint" aria-hidden />
                <input
                  name="q"
                  placeholder={settings.homepage.searchPlaceholder}
                  className="h-13 w-full rounded-2xl border border-line-strong bg-coal/80 pl-12 pr-4 text-sm backdrop-blur placeholder:text-faint focus:border-neon focus:outline-none focus:ring-4 focus:ring-neon/15 sm:text-base"
                />
              </label>
              <button className="h-13 rounded-2xl bg-gradient-to-r from-neon to-violet px-5 font-semibold text-white shadow-glow-sm transition hover:brightness-110 sm:px-7">
                Search
              </button>
            </form>

            <div className="mt-6 flex flex-wrap gap-3">
              {hero?.ctaHref && hero.ctaLabel && (
                <ButtonLink href={hero.ctaHref} size="lg">
                  {hero.ctaLabel} <ArrowRight className="size-4" />
                </ButtonLink>
              )}
              <ButtonLink href="/track" variant="secondary" size="lg">
                Track an order
              </ButtonLink>
            </div>
          </div>

          <div className="relative mx-auto hidden aspect-square w-full max-w-md lg:block" aria-hidden>
            {heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={heroImage} alt="" className="h-full w-full rounded-[2rem] border border-line object-cover shadow-glow" />
            ) : (
              <HeroEmblem />
            )}
          </div>
        </div>
      </section>

      {/* WHY / TRUST STRIP */}
      <section className="border-b border-line bg-coal/60">
        <div className="container-x grid gap-px py-2 sm:grid-cols-3">
          {settings.homepage.whyItems.map((w) => (
            <div key={w.title} className="flex items-start gap-4 px-2 py-6 sm:px-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-neon/30 bg-neon/10 text-neon-soft">
                <DynamicIcon name={w.icon} className="size-5" />
              </span>
              <div>
                <h3 className="font-semibold">{w.title}</h3>
                <p className="mt-1 text-sm text-muted">{w.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="container-x space-y-20 py-16 sm:space-y-24 sm:py-20">
        {/* CATEGORIES */}
        <section>
          <SectionHeading eyebrow="Browse" title="Shop by category" action={<Link href="/categories" className="text-sm font-semibold text-neon-soft hover:text-fg">All categories →</Link>} />
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {categories.map((c) => (
              <Link
                key={c.id}
                href={`/categories/${c.slug}`}
                className="group surface relative overflow-hidden p-5 transition hover:border-neon/50 hover:shadow-glow"
              >
                <div className="absolute -right-6 -top-6 size-24 rounded-full bg-neon/10 blur-2xl transition group-hover:bg-neon/25" />
                <DynamicIcon name={c.icon} className="size-7 text-neon-soft" />
                <h3 className="mt-4 font-display text-base font-semibold sm:text-lg">{c.name}</h3>
                <p className="mt-1 text-xs text-faint">{c._count.products} {c._count.products === 1 ? "product" : "products"}</p>
              </Link>
            ))}
          </div>
        </section>

        {/* FEATURED */}
        {featured.length > 0 && (
          <section>
            <SectionHeading eyebrow="Featured" title={<>Top picks <span className="neon-text">this week</span></>} action={<Link href="/games" className="text-sm font-semibold text-neon-soft hover:text-fg">View all games →</Link>} />
            <ProductGrid products={featured} />
          </section>
        )}

        {/* SPECIAL OFFERS */}
        {content.promotions.length > 0 && (
          <section>
            <SectionHeading eyebrow="Special offers" title="Deals & promotions" />
            <div className="grid gap-4 md:grid-cols-2">
              {content.promotions.map((p) => (
                <div key={p.id} className="relative overflow-hidden rounded-[var(--radius-card)] border border-neon/30 bg-gradient-to-br from-violet-deep/40 via-coal to-coal p-6 sm:p-8">
                  <div className="absolute -right-10 -top-10 size-40 rounded-full bg-neon/25 blur-3xl" />
                  {p.badge && <span className="relative rounded-full border border-neon/40 bg-neon/15 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-neon-soft">{p.badge}</span>}
                  <h3 className="relative mt-4 text-xl font-semibold sm:text-2xl">{p.title}</h3>
                  {p.description && <p className="relative mt-2 text-sm text-muted">{p.description}</p>}
                  <div className="relative mt-5 flex flex-wrap items-center gap-3">
                    {p.couponCode && (
                      <span className="flex items-center gap-2 rounded-xl border border-dashed border-neon/60 px-3 py-2 font-mono text-sm font-bold text-fg">
                        <TicketPercent className="size-4 text-neon-soft" /> {p.couponCode}
                      </span>
                    )}
                    {p.ctaHref && p.ctaLabel && (
                      <ButtonLink href={p.ctaHref} size="sm">
                        {p.ctaLabel} <ArrowRight className="size-4" />
                      </ButtonLink>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {secondaryBanners.length > 0 && (
          <section className="grid gap-4 md:grid-cols-2">
            {secondaryBanners.map((b) => (
              <div key={b.id} className="surface relative overflow-hidden p-6 sm:p-8">
                {b.imageKey && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={mediaUrl(b.imageKey)!} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />
                )}
                <div className="relative">
                  {b.eyebrow && <p className="eyebrow">{b.eyebrow}</p>}
                  <h3 className="mt-2 text-xl font-semibold sm:text-2xl">{b.title}</h3>
                  {b.subtitle && <p className="mt-2 text-sm text-muted">{b.subtitle}</p>}
                  {b.ctaHref && b.ctaLabel && <ButtonLink href={b.ctaHref} size="sm" className="mt-5">{b.ctaLabel}</ButtonLink>}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* POPULAR */}
        {popular.length > 0 && (
          <section>
            <SectionHeading eyebrow="Popular" title="Most-loved top-ups" />
            <ProductGrid products={popular} />
          </section>
        )}

        {/* RECENTLY ADDED */}
        {recent.length > 0 && (
          <section>
            <SectionHeading eyebrow="New" title="Recently added" action={<Link href="/games?sort=newest" className="text-sm font-semibold text-neon-soft hover:text-fg">See newest →</Link>} />
            <ProductGrid products={recent} />
          </section>
        )}

        {/* HOW IT WORKS */}
        <section className="surface relative overflow-hidden p-6 sm:p-10">
          <div className="absolute -bottom-20 left-1/3 size-72 rounded-full bg-violet/20 blur-3xl" aria-hidden />
          <SectionHeading eyebrow="How it works" title={settings.homepage.whyTitle} />
          <ol className="relative grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Choose", "Pick your game and package, then enter your Player ID."],
              ["Pay with Fonepay", "Scan our QR from any bank or wallet app and pay the exact amount."],
              ["Upload proof", "Upload your payment screenshot and transaction ID."],
              ["Get delivered", "We verify your payment and deliver your top-up. Track it live."],
            ].map(([t, d], i) => (
              <li key={t} className="relative">
                <span className="font-display text-4xl font-bold text-neon/30">0{i + 1}</span>
                <h3 className="mt-2 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* TESTIMONIALS */}
        {content.testimonials.length > 0 && (
          <section>
            <SectionHeading eyebrow="Reviews" title="What players say" />
            <div className="grid gap-4 md:grid-cols-3">
              {content.testimonials.map((t) => (
                <figure key={t.id} className="surface p-6">
                  <div className="flex gap-0.5 text-neon-soft" aria-label={`${t.rating} out of 5 stars`}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className={`size-4 ${i < t.rating ? "fill-current" : "opacity-25"}`} />
                    ))}
                  </div>
                  <blockquote className="mt-4 text-sm leading-relaxed text-fg/90">“{t.quote}”</blockquote>
                  <figcaption className="mt-5 text-sm">
                    <span className="font-semibold">{t.name}</span>
                    {t.context && <span className="block text-xs text-faint">{t.context}</span>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* FAQ */}
        {content.faqs.length > 0 && (
          <section className="grid gap-10 lg:grid-cols-[1fr_1.6fr]">
            <div>
              <p className="eyebrow mb-2">FAQ</p>
              <h2 className="text-2xl font-semibold sm:text-3xl">Questions, answered</h2>
              <p className="mt-3 text-muted">Still need help? Our support team is one message away.</p>
              <ButtonLink href="/contact" variant="secondary" className="mt-6">Contact support</ButtonLink>
            </div>
            <div className="space-y-3">
              {content.faqs.map((f) => (
                <details key={f.id} className="group surface p-0 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 font-semibold">
                    {f.question}
                    <ChevronDown className="size-4 shrink-0 text-faint transition group-open:rotate-180" />
                  </summary>
                  <p className="whitespace-pre-line px-5 pb-5 text-sm leading-relaxed text-muted">{f.answer}</p>
                </details>
              ))}
              <Link href="/faq" className="inline-block pt-2 text-sm font-semibold text-neon-soft hover:text-fg">All FAQs →</Link>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

/** Highlights the last word of the admin-entered hero title. */
function HeroTitle({ title }: { title: string }) {
  const words = title.trim().split(/\s+/);
  const last = words.pop();
  return (
    <>
      {words.join(" ")} <span className="neon-text">{last}</span>
    </>
  );
}

function HeroEmblem() {
  return (
    <div className="relative h-full w-full">
      <div className="absolute inset-[8%] rounded-full border border-neon/30" />
      <div className="absolute inset-[20%] rounded-full border border-violet/40" />
      <div className="absolute inset-[32%] rounded-full bg-gradient-to-br from-neon/30 to-violet/30 blur-2xl" />
      <div className="absolute inset-0 grid place-items-center animate-float-slow">
        <LogoMark className="size-40 drop-shadow-[0_0_40px_rgba(168,85,247,0.6)]" />
      </div>
      {[
        ["top-[10%] left-[6%]", "Verified payments"],
        ["bottom-[14%] right-[2%]", "NPR pricing"],
        ["top-[46%] right-[-2%]", "Real-time tracking"],
      ].map(([pos, label]) => (
        <div key={label} className={`absolute ${pos} rounded-xl border border-line-strong bg-coal/90 px-3 py-2 text-xs font-semibold shadow-glow-sm backdrop-blur`}>
          {label}
        </div>
      ))}
    </div>
  );
}
