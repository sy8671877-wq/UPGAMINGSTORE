import Link from "next/link";
import { notFound } from "next/navigation";
import { Package } from "lucide-react";
import { db } from "@/server/db";
import { listProducts } from "@/server/catalog/queries";
import { ProductGrid } from "@/components/store/product-card";
import { EmptyState } from "@/components/ui/misc";
import { pageMeta } from "@/server/seo";

type Params = Promise<{ slug: string }>;

async function getCategory(slug: string) {
  return db.category.findFirst({ where: { slug, isActive: true } });
}

export async function generateMetadata({ params }: { params: Params }) {
  const c = await getCategory((await params).slug);
  if (!c) return { title: "Category", robots: { index: false } };
  const names = (await listProducts({ category: c.slug, take: 4 })).map((p) => p.name);
  const lead = c.description?.trim().replace(/[.!]?$/, ".") ?? "";
  const list = names.length ? `Including ${names.join(", ")}.` : "";
  const shortList = names.length > 2 ? `Including ${names.slice(0, 2).join(", ")}.` : "";
  return pageMeta({
    title: `${c.name} in Nepal`,
    path: `/categories/${c.slug}`,
    description: [`Buy ${c.name.toLowerCase()} in Nepal at {store} with prices in NPR.`, lead, list.length + lead.length < 90 ? list : shortList],
  });
}

export default async function CategoryPage({ params }: { params: Params }) {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) notFound();
  const products = await listProducts({ category: slug });
  return (
    <div className="container-x py-5 sm:py-14">
      <nav className="mb-4 text-sm text-faint" aria-label="Breadcrumb">
        <Link href="/categories" className="hover:text-fg">Categories</Link> / <span className="text-muted">{category.name}</span>
      </nav>
      <h1 className="text-2xl font-bold sm:text-4xl">{category.name}</h1>
      {category.description && <p className="mt-2 max-w-2xl text-muted">{category.description}</p>}
      <div className="mt-10">
        {products.length ? <ProductGrid products={products} /> : <EmptyState icon={<Package className="size-6" />} title="Nothing here yet" text="New products are coming soon." />}
      </div>
    </div>
  );
}
