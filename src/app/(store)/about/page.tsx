import Link from "next/link";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { pageMeta } from "@/server/seo";
import { getPaymentWording } from "@/server/payments/wording";
import { getSettings } from "@/server/settings";
import { getSiteInfo } from "@/server/site-info";
import { listCategories, listProducts } from "@/server/catalog/queries";
import { SocialIcon } from "@/components/store/social-icon";

export async function generateMetadata() {
  const [info, w] = await Promise.all([getSiteInfo(), getPaymentWording()]);
  return pageMeta({
    title: "About Us – Game Top-ups & Gift Cards in Kathmandu, Nepal",
    path: "/about",
    description: [`Who runs {store} (${siteHost(info.url)}): ${info.legalName}, a game top-up and gift card store in Kathmandu, Nepal.`, w.payWith, "Company details, contact and social links."],
  });
}

/** "uptopups.com" from "https://uptopups.com" */
function siteHost(url: string) {
  return new URL(url).host.replace(/^www\./, "");
}

/** "A, B and C" */
function listText(items: string[]) {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export default async function AboutPage() {
  const [info, w, s, categories, products] = await Promise.all([getSiteInfo(), getPaymentWording(), getSettings(), listCategories(), listProducts({ sort: "popular", take: 200 })]);
  // Only names of products that are on sale right now.
  const topups = products.filter((p) => p.category.slug === "game-top-ups").map((p) => p.name);
  const examples = listText((topups.length ? topups : products.map((p) => p.name)).slice(0, 5));
  const byCategory = categories
    .map((c) => ({ ...c, items: products.filter((p) => p.category.slug === c.slug) }))
    .filter((c) => c.items.length > 0);
  const host = siteHost(info.url);
  const hasDirect = !!(info.phone || info.whatsapp || info.email);

  return (
    <ContentPage eyebrow="About us" title={`About ${info.name}`} intro={info.tagline}>
      <div className="prose-store">
        <h2>Who we are</h2>
        <p>
          {info.name} ({host}) is the online store of {info.legalName}, a game top-up and gift card store based in {info.address.locality},{" "}
          {info.address.countryName}. We sell game
          top-ups, gift cards and gaming subscriptions to players all over Nepal, and every price on this website is shown in Nepali rupees (NPR). There is
          no foreign card to arrange and no currency conversion: the price you see on a package is the price you pay.
        </p>
        {s.store.aboutText.trim() && <RichText text={s.store.aboutText} />}

        <h2>What we sell</h2>
        <p>
          We stock top-ups for the games players in Nepal play most{examples && <>, including {examples}</>}. In-game currency such as diamonds and UC is
          sent straight to your own game account using your Player ID, plus a Zone ID or server where the game needs one, so you never share your password
          with us. Alongside top-ups we sell gift cards and gaming subscriptions. The full, current list is always on the <Link href="/games">Games page</Link>,
          and every product page lists each package with its NPR price.
        </p>
        {byCategory.length > 0 && (
          <ul>
            {byCategory.map((c) => (
              <li key={c.slug}>
                <Link href={`/categories/${c.slug}`}>{c.name}</Link>:{" "}
                {c.items.slice(0, 8).map((p, i) => (
                  <span key={p.slug}>
                    {i > 0 && ", "}
                    <Link href={`/products/${p.slug}`}>{p.name}</Link>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}

        <h2>How payment works</h2>
        <p>
          {w.payWith} {w.confirmation} You can also add money to your UP Wallet and pay for later orders from your balance in one step. We never ask for your
          bank PIN, wallet password or OTP, and nothing is delivered before a payment is confirmed.
        </p>

        <h2>How delivery works</h2>
        <p>
          {w.delivery} Every order gets its own order number and a tracking page, so you can follow it from payment to delivery without having to ask. Please
          check your Player ID carefully before you pay: a top-up sent to a wrong ID cannot be taken back. If we cannot deliver an order, our{" "}
          <Link href="/refund-policy">refund policy</Link> explains what happens next.
        </p>

        <h2>Support</h2>
        <p>
          Our support team works from {info.address.locality} and answers in English and Nepali. Support hours: {info.hours.text}.{" "}
          {hasDirect ? "Our contact details are listed below, or you can write to us" : "You can write to us"} through the{" "}
          <Link href="/contact">contact form</Link>. Questions that come up often are answered in our{" "}
          <Link href="/faq">FAQ</Link>.
        </p>
      </div>

      <section className="surface mt-10 p-6 text-sm text-muted" aria-labelledby="company">
        <h2 id="company" className="text-base font-semibold text-fg">Company registration</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-[auto_1fr]">
          <dt className="text-faint">Company</dt>
          <dd className="text-fg">{info.legalName}</dd>
          {info.panNumber && (
            <>
              <dt className="text-faint">PAN</dt>
              <dd className="text-fg">{info.panNumber}</dd>
            </>
          )}
          {info.registrationNumber && (
            <>
              <dt className="text-faint">Registration no.</dt>
              <dd className="text-fg">{info.registrationNumber}</dd>
            </>
          )}
          {info.registeredYear && (
            <>
              <dt className="text-faint">Registered</dt>
              <dd className="text-fg">{info.registeredYear}</dd>
            </>
          )}
          <dt className="text-faint">Address</dt>
          <dd className="text-fg">{info.address.text}</dd>
        </dl>
      </section>

      {(hasDirect || info.socials.length > 0) && (
        <section className="surface mt-4 p-6 text-sm text-muted" aria-labelledby="contact">
          <h2 id="contact" className="text-base font-semibold text-fg">Contact</h2>
          {hasDirect && (
            <ul className="mt-3 space-y-1.5">
              {info.phone && <li>Phone: <a href={`tel:${info.phone.tel}`} className="text-fg hover:underline">{info.phone.display}</a></li>}
              {info.whatsapp && info.whatsappUrl && <li>WhatsApp: <a href={info.whatsappUrl} target="_blank" rel="noopener noreferrer" className="text-fg hover:underline">{info.whatsapp.display}</a></li>}
              {info.email && <li>Email: <a href={`mailto:${info.email}`} className="text-fg hover:underline">{info.email}</a></li>}
            </ul>
          )}
          {info.socials.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label={`${info.name} on social media`}>
              {info.socials.map((x) => (
                <li key={x.icon}>
                  <a href={x.url} target="_blank" rel="noopener noreferrer me" className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-fg transition hover:border-neon/60">
                    <SocialIcon name={x.icon} className="size-4" /> {x.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ButtonLink href="/games" className="mt-8">Start shopping</ButtonLink>
    </ContentPage>
  );
}
