import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, Info, ShieldCheck, Wallet } from "lucide-react";
import { getProductBySlug } from "@/server/catalog/queries";
import { getSettings } from "@/server/settings";
import { ProductArt } from "@/components/store/product-art";
import { OrderForm } from "@/components/store/order-form";
import { getBotuwaConfig, parseNameCheck } from "@/server/fulfillment/botuwa";
import { RichText } from "@/components/ui/misc";
import { getBuyMethods, getStorePaymentSummary } from "@/server/payments/summary";
import { getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const p = await getProductBySlug((await params).slug);
  return p ? { title: p.name, description: p.shortDescription ?? undefined } : { title: "Product not found" };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const [product, settings, pay, user] = await Promise.all([getProductBySlug(slug), getSettings(), getStorePaymentSummary(), getCurrentUser()]);
  if (!product) notFound();
  const [buyMethods, wallet] = await Promise.all([
    getBuyMethods(!!user),
    user ? db.user.findUnique({ where: { id: user.id }, select: { walletBalancePaisa: true } }) : null,
  ]);
  const buy = {
    signedIn: !!user,
    methods: buyMethods,
    walletPaisa: wallet?.walletBalancePaisa ?? 0,
    delivery: product.fulfillmentMode === "AUTOMATIC" ? "Instant (automatic)" : (product.deliveryTimeText ?? "Delivered by our team"),
  };

  return (
    <div className="container-x py-8 sm:py-12">
      <nav className="mb-6 text-sm text-faint" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg">Games</Link> /{" "}
        <Link href={`/categories/${product.category.slug}`} className="hover:text-fg">{product.category.name}</Link> /{" "}
        <span className="text-muted">{product.name}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[380px_1fr] lg:gap-12">
        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-[var(--radius-card)] border border-line shadow-glow">
            <div className="aspect-square">
              <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} size="lg" />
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
          <p className="eyebrow">{product.category.name}</p>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{product.name}</h1>
          {product.shortDescription && <p className="mt-3 text-muted">{product.shortDescription}</p>}

          {(product.instructions || settings.checkout.orderInstructions) && (
            <div className="mt-6 flex gap-3 rounded-xl border border-info/25 bg-info/5 p-4 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-info" />
              <div className="space-y-1 text-muted">
                {product.instructions && <p className="text-fg/90">{product.instructions}</p>}
                {settings.checkout.orderInstructions && <p>{settings.checkout.orderInstructions}</p>}
              </div>
            </div>
          )}

          <div className="mt-8">
            <OrderForm product={{ name: product.name, slug: product.slug }} packages={product.packages} fields={product.inputFields} nameCheck={!!parseNameCheck(product.nameCheck) && !!getBotuwaConfig()} nameCheckNeedsZone={parseNameCheck(product.nameCheck)?.key === "mlbb"} buy={buy} />
          </div>

          {product.description && (
            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-xl font-semibold">About this product</h2>
              <RichText text={product.description} className="mt-2" />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
