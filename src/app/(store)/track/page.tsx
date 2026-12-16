import type { Metadata } from "next";
import { PackageSearch } from "lucide-react";
import { TrackForm } from "./track-form";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Track Order", path: "/track", description: "Track a {store} order with your order number and the email or phone you used at checkout. See payment and delivery status in one place." });
}

export default async function TrackPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <div className="container-x max-w-xl py-12 sm:py-16">
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-neon/30 bg-neon/10 text-neon-soft"><PackageSearch className="size-7" /></span>
        <h1 className="mt-5 text-3xl font-bold">Track your order</h1>
        <p className="mt-2 text-muted">Enter your order number and the email or phone number you used at checkout.</p>
      </div>
      <div className="surface mt-8 p-6">
        <TrackForm defaultOrder={order?.slice(0, 40) ?? ""} />
      </div>
    </div>
  );
}
