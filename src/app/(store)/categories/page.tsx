import Link from "next/link";
import type { Metadata } from "next";
import { listCategories } from "@/server/catalog/queries";
import { DynamicIcon } from "@/components/store/icon";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Categories", path: "/categories", description: "Shop {store} by category: game top-ups, gift cards and gaming subscriptions for players in Nepal, all priced in NPR." });
}

export default async function CategoriesPage() {
  const categories = await listCategories();
  return (
    <div className="container-x py-5 sm:py-14">
      <p className="eyebrow mb-2 hidden sm:block">Browse</p>
      <h1 className="text-2xl font-bold sm:text-4xl">Game categories</h1>
      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        {categories.map((c) => (
          <Link key={c.id} href={`/categories/${c.slug}`} className="group surface relative overflow-hidden p-6 transition hover:border-neon/50 hover:shadow-glow sm:p-8">
            <div className="absolute -right-10 -top-10 size-40 rounded-full bg-neon/10 blur-3xl transition group-hover:bg-neon/25" />
            <span className="relative grid size-14 place-items-center rounded-2xl border border-neon/30 bg-neon/10 text-neon-soft">
              <DynamicIcon name={c.icon} className="size-7" />
            </span>
            <h2 className="relative mt-5 text-xl font-semibold sm:text-2xl">{c.name}</h2>
            {c.description && <p className="relative mt-2 text-sm text-muted">{c.description}</p>}
            <p className="relative mt-4 text-xs font-semibold uppercase tracking-widest text-neon-soft">
              {c._count.products} {c._count.products === 1 ? "product" : "products"} →
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
