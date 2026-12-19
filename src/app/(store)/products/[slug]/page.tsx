import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgePercent, Clock, ShieldCheck, Wallet } from "lucide-react";
import { getProductBySlug } from "@/server/catalog/queries";
import { getSettings } from "@/server/settings";
import { ProductArt } from "@/components/store/product-art";
import { OutOfStockStamp } from "@/components/store/out-of-stock-stamp";
import { OrderForm } from "@/components/store/order-form";
import { getBotuwaConfig, parseNameCheck } from "@/server/fulfillment/botuwa";
import { RichText } from "@/components/ui/misc";
import { getBuyMethods, getStorePaymentSummary } from "@/server/payments/summary";
import { getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { absoluteUrl, pageMeta } from "@/server/seo";
import { getPaymentWording } from "@/server/payments/wording";
import { formatNpr, paisaToNprString } from "@/lib/money";
import type { BreadcrumbList, Product, WithContext } from "schema-dts";
import { JsonLd } from "@/components/json-ld";
import type { ProductDetail } from "@/server/catalog/queries";
import { formatDate, mediaUrl } from "@/lib/utils";
import { getProductReviews } from "@/server/reviews/service";
import { Stars } from "@/components/store/reviews";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const [p, w] = await Promise.all([getProductBySlug((await params).slug), getPaymentWording()]);
  if (!p) return { title: "Product not found", robots: { index: false } };
  const from = p.packages.length ? Math.min(...p.packages.map((k) => k.pricePaisa)) : null;
  const lead = p.shortDescription?.trim().replace(/[.!]?$/, ".") ?? "";
  const price = from !== null ? ` from ${formatNpr(from)}` : "";
  const delivery = p.deliveryTimeText ? ` Delivery: ${p.deliveryTimeText.replace(/[.]$/, "")}.` : "";
  return pageMeta({
    title:
      p.category.slug === "game-top-ups"
        ? `${p.name} Top Up Nepal${from !== null ? ` – from ${formatNpr(from)}` : ""}`
        : `${p.name}${from !== null ? ` from ${formatNpr(from)}` : ""}`,
    path: `/products/${p.slug}`,
    description: [`Buy ${p.name} in Nepal${price} at {store}.`, lead, w.payWith, delivery.trim()],
    image: mediaUrl(p.imageKey),
  });
}

type Reviews = Awaited<ReturnType<typeof getProductReviews>>;

/** Product + price range from the active packages, and the real customer reviews when there are any. */
function productLd(p: ProductDetail, r: Reviews): WithContext<Product> {
  const url = absoluteUrl(`/products/${p.slug}`);
  const image = mediaUrl(p.imageKey);
  const text = (p.shortDescription ?? p.description ?? "").replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim();
  const prices = p.packages.map((k) => k.pricePaisa);
  // A package with stock 0 shows "Out of stock" on the page; stock null means not tracked (available).
  const available = !p.isOutOfStock && p.packages.some((k) => k.stock !== 0);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    ...(text ? { description: text } : {}),
    ...(image ? { image: absoluteUrl(image) } : {}),
    url,
    category: p.category.name,
    ...(prices.length
      ? {
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: "NPR",
            lowPrice: paisaToNprString(Math.min(...prices)),
            highPrice: paisaToNprString(Math.max(...prices)),
            offerCount: p.packages.length,
            availability: available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            url,
          },
        }
      : {}),
    ...(r.count > 0 && r.average !== null
      ? {
          aggregateRating: { "@type": "AggregateRating", ratingValue: r.average, reviewCount: r.count, bestRating: 5, worstRating: 1 },
          review: r.reviews.slice(0, 5).map((v) => ({
            "@type": "Review" as const,
            reviewRating: { "@type": "Rating" as const, ratingValue: v.rating, bestRating: 5, worstRating: 1 },
            author: { "@type": "Person" as const, name: v.displayName },
            datePublished: v.createdAt.toISOString().slice(0, 10),
            ...(v.comment ? { reviewBody: v.comment } : {}),
          })),
        }
      : {}),
  };
}

/** Home > Games > category > product (the page's breadcrumb, plus Home). */
function breadcrumbLd(p: ProductDetail): WithContext<BreadcrumbList> {
  const crumbs: [string, string][] = [
    ["Home", "/"],
    ["Games", "/games"],
    [p.category.name, `/categories/${p.category.slug}`],
    [p.name, `/products/${p.slug}`],
  ];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: absoluteUrl(path) })),
  };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const [product, settings, pay, user] = await Promise.all([getProductBySlug(slug), getSettings(), getStorePaymentSummary(), getCurrentUser()]);
  if (!product) notFound();
  const [buyMethods, wallet, resellerPrices, reviews] = await Promise.all([
    getBuyMethods(!!user),
    user ? db.user.findUnique({ where: { id: user.id }, select: { walletBalancePaisa: true } }) : null,
    // Reseller prices are only ever loaded for an approved reseller's own page view.
    user?.isReseller
      ? db.productPackage.findMany({ where: { productId: product.id, resellerPricePaisa: { not: null } }, select: { id: true, resellerPricePaisa: true } })
      : [],
    getProductReviews(product.id),
  ]);
  // Resellers see their price, with the normal price shown as the "was" price. The server prices the
  // order the same way (orders/quote.ts), so this is display only.
  const rp = new Map(resellerPrices.map((r) => [r.id, r.resellerPricePaisa!]));
  const packages = product.packages.map((p) => {
    const r = rp.get(p.id);
    const priced = r !== undefined && r < p.pricePaisa ? { ...p, pricePaisa: r, compareAtPaisa: p.pricePaisa } : r !== undefined ? { ...p, pricePaisa: r } : p;
    // Out of stock: every package shows "Out of stock" and can't be picked (the server refuses it too).
    return product.isOutOfStock ? { ...priced, stock: 0 } : priced;
  });
  const buy = {
    signedIn: !!user,
    guestCheckout: settings.checkout.guestCheckout,
    methods: buyMethods,
    walletPaisa: wallet?.walletBalancePaisa ?? 0,
    delivery: product.fulfillmentMode === "AUTOMATIC" ? "Instant (automatic)" : (product.deliveryTimeText ?? "Delivered by our team"),
  };

  return (
    <div className="container-x py-8 sm:py-12">
      <JsonLd<Product> data={productLd(product, reviews)} />
      <JsonLd<BreadcrumbList> data={breadcrumbLd(product)} />
      <nav className="mb-6 text-sm text-faint" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg">Games</Link> /{" "}
        <Link href={`/categories/${product.category.slug}`} className="hover:text-fg">{product.category.name}</Link> /{" "}
        <span className="text-muted">{product.name}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[380px_1fr] lg:gap-12">
        {/* Phones get a compact header below; the big art and details sit beside the form on wide screens. */}
        <aside className="hidden space-y-5 lg:sticky lg:top-28 lg:block lg:self-start">
          <div className="overflow-hidden rounded-[var(--radius-card)] border border-line shadow-glow">
            <div className="relative aspect-square">
              <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} size="lg" priority className={product.isOutOfStock ? "opacity-60 grayscale" : undefined} />
              {product.isOutOfStock && <OutOfStockStamp size="lg" />}
            </div>
          </div>
          <div className="surface space-y-3 p-5 text-sm">
            {product.deliveryTimeText && (
              <p className="flex gap-3"><Clock className="size-4 shrink-0 text-neon-soft" /><span className="text-muted">{product.deliveryTimeText}</span></p>
            )}
            {pay.names.length > 0 && (
              <p className="flex gap-3"><Wallet className="size-4 shrink-0 text-neon-soft" /><span className="text-muted">Pay with {pay.names.join(" or ")}</span></p>
            )}
            <p className="flex gap-3"><ShieldCheck className="size-4 shrink-0 text-neon-soft" /><span className="text-muted">{pay.hasManual ? "QR payments are checked by our team." : "Payments are confirmed automatically."} We never ask for your password.</span></p>
          </div>
        </aside>

        <div>
          <div className="flex items-center gap-4">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl border border-line lg:hidden">
              <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} size="sm" priority className={product.isOutOfStock ? "opacity-60 grayscale" : undefined} />
            </div>
            <div className="min-w-0">
              <p className="eyebrow">{product.category.name}</p>
              <h1 className="mt-1 text-2xl font-bold sm:text-4xl">{product.name}</h1>
              {reviews.count > 0 && reviews.average !== null && (
                <a href="#reviews" className="mt-1.5 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg" data-testid="rating-summary">
                  <Stars value={reviews.average} /> <span className="font-semibold text-fg">{reviews.average.toFixed(1)}</span> ({reviews.count} review{reviews.count === 1 ? "" : "s"})
                </a>
              )}
              {product.isOutOfStock && (
                <p className="mt-2 inline-block -rotate-2 rounded border-2 border-danger px-2 py-0.5 font-display text-sm font-black uppercase tracking-wider text-danger" data-testid="out-of-stock">Out of stock</p>
              )}
            </div>
          </div>
          {product.shortDescription && <p className="mt-3 hidden text-muted sm:block">{product.shortDescription}</p>}
          {user?.isReseller && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-neon/40 bg-neon/10 px-3 py-1 text-xs font-semibold text-fg" data-testid="reseller-badge">
              <BadgePercent className="size-3.5 text-neon-soft" /> {rp.size > 0 ? "Reseller prices shown" : "Reseller account — normal prices on this product"}
            </p>
          )}
          <ul className="mt-4 flex flex-wrap gap-2 text-xs text-muted lg:hidden">
            <li className="flex items-center gap-1.5 rounded-full border border-line bg-coal-2 px-3 py-1.5">
              <Clock className="size-3.5 text-neon-soft" />{buy.delivery}
            </li>
            <li className="flex items-center gap-1.5 rounded-full border border-line bg-coal-2 px-3 py-1.5">
              <ShieldCheck className="size-3.5 text-neon-soft" />No password needed
            </li>
          </ul>

          <div className="mt-6 sm:mt-8">
            <OrderForm
              instructions={[product.instructions, settings.checkout.orderInstructions].filter((t): t is string => !!t)} product={{ name: product.name, slug: product.slug }} packages={packages} fields={product.inputFields} nameCheck={!!parseNameCheck(product.nameCheck) && !!getBotuwaConfig()} nameCheckNeedsZone={parseNameCheck(product.nameCheck)?.key === "mlbb"} buy={buy}
            />
          </div>

          {product.description && (
            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-xl font-semibold">About this product</h2>
              <RichText text={product.description} className="mt-2" />
            </section>
          )}

          {reviews.count > 0 && reviews.average !== null && (
            <section id="reviews" className="mt-12 scroll-mt-28 border-t border-line pt-8" data-testid="reviews">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="text-xl font-semibold">Customer reviews</h2>
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Stars value={reviews.average} className="text-lg" /> <span className="text-lg font-bold text-fg">{reviews.average.toFixed(1)}</span> out of 5 · {reviews.count} review{reviews.count === 1 ? "" : "s"}
                </p>
              </div>
              <p className="mt-1 text-xs text-faint">Only customers whose order was delivered can leave a review.</p>
              <ul className="mt-5 space-y-3">
                {reviews.reviews.map((r) => (
                  <li key={r.id} className="rounded-xl border border-line bg-coal-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Stars value={r.rating} />
                      <span className="text-xs text-faint">{formatDate(r.createdAt)}</span>
                    </div>
                    {r.comment && <p className="mt-2 whitespace-pre-line break-words text-sm">{r.comment}</p>}
                    <p className="mt-2 text-xs text-muted"><span className="font-semibold text-fg">{r.displayName}</span>{r.packageName ? ` · bought ${r.packageName}` : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
