import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PageHeader, Panel } from "@/components/admin/ui";
import { ProductForm } from "@/components/admin/product-form";

export const metadata = { title: "New product" };

export default async function NewProduct() {
  await requireAdminPage(PERMISSIONS.PRODUCTS_MANAGE);
  const categories = await db.category.findMany({ orderBy: { sortOrder: "asc" } });
  if (categories.length === 0) return <p className="text-muted">Create a <Link href="/admin/categories" className="text-neon-soft">category</Link> first.</p>;
  return (
    <div>
      <PageHeader title="New product" description="Create the product, then add packages and customer input fields." />
      <Panel><ProductForm categories={categories} /></Panel>
    </div>
  );
}
