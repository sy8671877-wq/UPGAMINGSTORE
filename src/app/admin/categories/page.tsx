import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Sel } from "@/components/admin/ui";
import { deleteCategoryAction, saveCategoryAction } from "@/app/actions/admin/catalog";
import { ICON_NAMES } from "@/components/store/icon";
import { Badge } from "@/components/ui/misc";

export const metadata = { title: "Categories" };

export default async function CategoriesAdmin() {
  await requireAdminPage(PERMISSIONS.PRODUCTS_MANAGE);
  const categories = await db.category.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { products: true } } } });
  const icons = ICON_NAMES.map((i) => [i, i] as [string, string]);
  return (
    <div>
      <PageHeader title="Categories" description="Group products for browsing." />
      <div className="grid gap-4 lg:grid-cols-2">
        {categories.map((c) => (
          <Panel key={c.id} title={<span className="flex items-center gap-2">{c.name} <Badge>{c._count.products} products</Badge>{!c.isActive && <Badge tone="warning">hidden</Badge>}</span>}>
            <ActionForm action={saveCategoryAction}>
              <input type="hidden" name="id" value={c.id} />
              <CatFields c={c} icons={icons} />
            </ActionForm>
            {c._count.products === 0 && (
              <div className="mt-3"><ActionForm action={deleteCategoryAction} submitLabel="Delete" variant="danger" confirm="Delete this category?"><input type="hidden" name="id" value={c.id} /></ActionForm></div>
            )}
          </Panel>
        ))}
        <Panel title="New category" className="border-dashed">
          <ActionForm action={saveCategoryAction} submitLabel="Create category" resetOnSuccess><CatFields icons={icons} /></ActionForm>
        </Panel>
      </div>
    </div>
  );
}

function CatFields({ c, icons }: { c?: { name: string; slug: string; description: string | null; icon: string | null; sortOrder: number; isActive: boolean }; icons: [string, string][] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <F label="Name" name="name" defaultValue={c?.name} required />
      <F label="Slug" name="slug" defaultValue={c?.slug} placeholder="auto" />
      <F label="Description" name="description" defaultValue={c?.description} className="sm:col-span-2" />
      <Sel label="Icon" name="icon" defaultValue={c?.icon ?? "sparkles"} options={icons} />
      <F label="Sort order" name="sortOrder" type="number" defaultValue={c?.sortOrder ?? 0} />
      <Check name="isActive" label="Visible in store" defaultChecked={c ? c.isActive : true} />
    </div>
  );
}
