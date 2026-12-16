import { ActionForm } from "./action-form";
import { Check, F, Sel } from "./ui";
import { saveProductAction } from "@/app/actions/admin/catalog";
import { ProductArt } from "@/components/store/product-art";

type Product = {
  id: string; name: string; slug: string; categoryId: string; status: string; shortDescription: string | null; description: string | null;
  instructions: string | null; deliveryTimeText: string | null; accentColor: string | null; sortOrder: number; isFeatured: boolean; isPopular: boolean; imageKey: string | null;
  instantBadge: string; dealBadge: string; cardLabel: string | null;
};

export function ProductForm({ product, categories }: { product?: Product; categories: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveProductAction} submitLabel={product ? "Save product" : "Create product"}>
      {product && <input type="hidden" name="id" value={product.id} />}
      <div className="grid gap-4 md:grid-cols-2">
        <F label="Product name" name="name" defaultValue={product?.name} required placeholder="e.g. Free Fire Diamonds" />
        <F label="URL slug" name="slug" defaultValue={product?.slug} placeholder="auto from name" hint="Used in the link: /products/slug" />
        <Sel label="Category" name="categoryId" defaultValue={product?.categoryId} options={categories.map((c) => [c.id, c.name])} />
        <Sel label="Status" name="status" defaultValue={product?.status ?? "DRAFT"} options={[["DRAFT", "Draft (hidden)"], ["ACTIVE", "Active (visible)"], ["DISABLED", "Disabled (hidden)"]]} />
        <F label="Short description" name="shortDescription" defaultValue={product?.shortDescription} className="md:col-span-2" maxLength={200} />
        <F label="Full description" name="description" type="textarea" rows={4} defaultValue={product?.description} className="md:col-span-2" hint="Plain text. Blank line = new paragraph, lines starting with '- ' = list." />
        <F label="Ordering instructions for customers" name="instructions" type="textarea" rows={2} defaultValue={product?.instructions} className="md:col-span-2" hint="e.g. where to find the Player ID" />
        <F label="Delivery time text" name="deliveryTimeText" defaultValue={product?.deliveryTimeText} placeholder="Usually 10–30 minutes after payment verification" />
        <F
          label="Card label (top-left corner)"
          name="cardLabel"
          defaultValue={product?.cardLabel}
          maxLength={24}
          placeholder="e.g. Auto Delivery, Hot, New"
          hint="Your own short text on the store card (about 15 letters fit on phones). Empty = shows “Instant” when the INSTANT badge is on."
          className="md:col-span-2"
        />
        <div className="grid grid-cols-2 gap-3 md:col-span-2">
          <Sel
            label="⚡ INSTANT badge on the card"
            name="instantBadge"
            defaultValue={product?.instantBadge ?? "auto"}
            options={[["auto", "Automatic (when Delivery is automatic)"], ["show", "Always show"], ["hide", "Never show"]]}
          />
          <Sel
            label="DEAL badge on the card"
            name="dealBadge"
            defaultValue={product?.dealBadge ?? "auto"}
            options={[["auto", "Automatic (when a package has a compare-at price)"], ["show", "Always show"], ["hide", "Never show"]]}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="Accent colour" name="accentColor" defaultValue={product?.accentColor ?? "#ffffff"} placeholder="#ffffff" hint="Card art colour when no image" />
          <F label="Sort order" name="sortOrder" type="number" defaultValue={product?.sortOrder ?? 0} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[120px_1fr]">
        <div className="aspect-square overflow-hidden rounded-xl border border-line">
          <ProductArt name={product?.name ?? "New"} imageKey={product?.imageKey} accent={product?.accentColor} size="sm" />
        </div>
        <div className="space-y-3">
          <label className="block space-y-1.5"><span className="text-xs font-medium text-muted">Product image (JPG/PNG/WEBP, max 5 MB, square works best)</span>
            <input type="file" name="image" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-coal-3 file:px-3 file:py-2 file:text-fg" /></label>
          {product?.imageKey && <Check name="removeImage" label="Remove current image" />}
          <div className="flex flex-wrap gap-6">
            <Check name="isFeatured" label="Featured on homepage" defaultChecked={product?.isFeatured} />
            <Check name="isPopular" label="Show in Popular" defaultChecked={product?.isPopular} />
          </div>
        </div>
      </div>
    </ActionForm>
  );
}
