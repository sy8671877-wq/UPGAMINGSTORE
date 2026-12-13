import Link from "next/link";
import { Plus } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PageHeader, Table } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { ProductArt } from "@/components/store/product-art";
import { formatNpr } from "@/lib/money";

export const metadata = { title: "Products" };

export default async function AdminProducts({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; deleted?: string }> }) {
  await requireAdminPage(PERMISSIONS.PRODUCTS_MANAGE);
  const sp = await searchParams;
  const where: Prisma.ProductWhereInput = {
    ...(sp.q ? { name: { contains: sp.q.slice(0, 80), mode: "insensitive" } } : {}),
    ...(sp.category ? { categoryId: sp.category } : {}),
  };
  const [products, categories] = await Promise.all([
    db.product.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { category: true, packages: { select: { pricePaisa: true, costPaisa: true, stock: true, isActive: true } } } }),
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  return (
    <div>
      <PageHeader title="Products" description="Every product, package, price and stock level comes from here." actions={<ButtonLink href="/admin/products/new"><Plus className="size-4" /> New product</ButtonLink>} />
      {sp.deleted && <p className="mb-4 rounded-xl border border-success/30 bg-success/10 p-3 text-sm text-success">Product deleted.</p>}
      <form className="mb-4 flex flex-wrap gap-2" action="/admin/products">
        <input name="q" defaultValue={sp.q} placeholder="Search products" className="h-10 flex-1 rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none" />
        <select name="category" defaultValue={sp.category ?? ""} className="h-10 rounded-xl border border-line bg-coal-2 px-3 text-sm">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="h-10 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold">Filter</button>
      </form>
      <Table>
        <thead><tr><th>Product</th><th>Category</th><th>Packages</th><th>Price range</th><th>Stock</th><th>Status</th></tr></thead>
        <tbody>
          {products.map((p) => {
            const active = p.packages.filter((k) => k.isActive);
            const prices = active.map((k) => k.pricePaisa);
            const tracked = active.filter((k) => k.stock !== null);
            const low = tracked.filter((k) => (k.stock ?? 0) <= 3).length;
            return (
              <tr key={p.id}>
                <td>
                  <Link href={`/admin/products/${p.id}`} className="flex items-center gap-3 hover:text-neon-soft">
                    <span className="size-10 shrink-0 overflow-hidden rounded-lg border border-line"><ProductArt name={p.name} imageKey={p.imageKey} accent={p.accentColor} size="sm" /></span>
                    <span className="font-semibold">{p.name}{p.isFeatured && <span className="ml-2 text-[10px] text-neon-soft">★ FEATURED</span>}</span>
                  </Link>
                </td>
                <td className="text-muted">{p.category.name}</td>
                <td>{active.length}<span className="text-faint">/{p.packages.length}</span></td>
                <td className="whitespace-nowrap">{prices.length ? `${formatNpr(Math.min(...prices))} – ${formatNpr(Math.max(...prices))}` : "—"}</td>
                <td>{tracked.length === 0 ? <span className="text-faint">Unlimited</span> : low > 0 ? <Badge tone="warning">{low} low</Badge> : <Badge tone="success">OK</Badge>}</td>
                <td><Badge tone={p.status === "ACTIVE" ? "success" : p.status === "DRAFT" ? "warning" : "neutral"}>{p.status}</Badge></td>
              </tr>
            );
          })}
          {products.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-muted">No products yet.</td></tr>}
        </tbody>
      </Table>
    </div>
  );
}
