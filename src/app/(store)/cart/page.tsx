import type { Metadata } from "next";
import { CartView } from "./cart-view";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Shopping Cart", path: "/cart", description: "Review the top-ups in your {store} cart before checkout.", noindex: true });
}

export default function CartPage() {
  return (
    <div className="container-x py-10 sm:py-14">
      <p className="eyebrow mb-2">Your loadout</p>
      <h1 className="text-3xl font-bold sm:text-4xl">Shopping cart</h1>
      <CartView />
    </div>
  );
}
