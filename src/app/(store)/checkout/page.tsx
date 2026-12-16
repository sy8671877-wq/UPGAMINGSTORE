import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/settings";
import { db } from "@/server/db";
import { getApiNepalConfig } from "@/server/payments/apinepal";
import { CheckoutForm } from "./checkout-form";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Checkout", path: "/checkout", description: "Confirm your details and pay for your {store} order.", noindex: true });
}

export default async function CheckoutPage() {
  const [user, settings, methods] = await Promise.all([
    getCurrentUser(),
    getSettings(),
    db.paymentMethod.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { code: true, name: true, instructions: true, isManual: true, provider: true } }),
  ]);
  const walletBalancePaisa = user ? (await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { walletBalancePaisa: true } })).walletBalancePaisa : 0;
  // Online payment is offered only when the server has working gateway keys.
  const gatewayReady = getApiNepalConfig() !== null;
  // The wallet is offered to signed-in customers only.
  const usable = methods
    .filter((m) => (m.provider === "wallet" ? !!user : m.isManual || gatewayReady))
    .map(({ code, name, instructions, provider }) => ({ code, name, instructions, isWallet: provider === "wallet" }));
  return (
    <div className="container-x py-10 sm:py-14">
      <p className="eyebrow mb-2">Almost there</p>
      <h1 className="text-3xl font-bold sm:text-4xl">Checkout</h1>
      {!user && settings.checkout.guestCheckout && (
        <p className="mt-3 text-sm text-muted">
          Checking out as a guest. <Link href="/login?next=/checkout" className="font-semibold text-neon-soft hover:text-fg">Sign in</Link> to keep all your orders in one place.
        </p>
      )}
      {!user && !settings.checkout.guestCheckout ? (
        <div className="surface mt-8 p-6">
          <p>Please <Link href="/login?next=/checkout" className="font-semibold text-neon-soft">sign in</Link> or <Link href="/register?next=/checkout" className="font-semibold text-neon-soft">create an account</Link> to place your order.</p>
        </div>
      ) : (
        <CheckoutForm
          user={user ? { name: user.name, email: user.email, phone: user.phone ?? "" } : null}
          methods={usable}
          walletBalancePaisa={walletBalancePaisa}
          orderInstructions={settings.checkout.orderInstructions}
        />
      )}
    </div>
  );
}
