import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Sel } from "@/components/admin/ui";
import { deleteCouponAction, saveCouponAction } from "@/app/actions/admin/business";
import { Badge } from "@/components/ui/misc";
import { formatNpr, paisaToNprString } from "@/lib/money";

export const metadata = { title: "Coupons" };

const ymd = (d: Date | null) => (d ? new Date(d.getTime() + 345 * 60_000).toISOString().slice(0, 10) : "");

export default async function CouponsPage() {
  await requireAdminPage(PERMISSIONS.COUPONS_MANAGE);
  const coupons = await db.coupon.findMany({ orderBy: { createdAt: "desc" }, include: { _count: { select: { orders: true } } } });
  return (
    <div>
      <PageHeader title="Coupons" description="Discounts are always recalculated on the server at checkout." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="New coupon" className="border-dashed">
          <ActionForm action={saveCouponAction} submitLabel="Create coupon" resetOnSuccess><CouponFields /></ActionForm>
        </Panel>
        {coupons.map((c) => {
          const expired = c.endsAt && c.endsAt < new Date();
          return (
            <Panel key={c.id} title={<span className="flex flex-wrap items-center gap-2 font-mono">{c.code} <Badge tone={c.isActive && !expired ? "success" : "neutral"}>{expired ? "expired" : c.isActive ? "active" : "inactive"}</Badge><span className="font-sans text-xs font-normal text-faint">used {c.usedCount}{c.usageLimit ? `/${c.usageLimit}` : ""}</span></span>}>
              <p className="mb-3 text-sm text-muted">{c.type === "PERCENT" ? `${c.value}% off` : `${formatNpr(c.value)} off`}{c.maxDiscountPaisa ? ` (max ${formatNpr(c.maxDiscountPaisa)})` : ""}{c.minOrderPaisa ? ` · min order ${formatNpr(c.minOrderPaisa)}` : ""}</p>
              <details>
                <summary className="cursor-pointer text-sm text-neon-soft">Edit</summary>
                <div className="mt-3">
                  <ActionForm action={saveCouponAction}><input type="hidden" name="id" value={c.id} /><CouponFields c={c} /></ActionForm>
                  {c._count.orders === 0 && <div className="mt-3"><ActionForm action={deleteCouponAction} submitLabel="Delete" variant="danger" confirm="Delete coupon?"><input type="hidden" name="id" value={c.id} /></ActionForm></div>}
                </div>
              </details>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

function CouponFields({ c }: { c?: { code: string; description: string | null; type: string; value: number; minOrderPaisa: number; maxDiscountPaisa: number | null; usageLimit: number | null; perCustomerLimit: number | null; startsAt: Date | null; endsAt: Date | null; isActive: boolean } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <F label="Code" name="code" defaultValue={c?.code} required placeholder="DASHAIN10" />
      <Sel label="Type" name="type" defaultValue={c?.type ?? "PERCENT"} options={[["PERCENT", "Percent off"], ["FIXED", "Fixed NPR off"]]} />
      <F label="Value (percent, or NPR for fixed)" name="value" defaultValue={c ? (c.type === "PERCENT" ? c.value : paisaToNprString(c.value)) : ""} required />
      <F label="Max discount (NPR)" name="maxDiscount" defaultValue={c?.maxDiscountPaisa ? paisaToNprString(c.maxDiscountPaisa) : ""} />
      <F label="Minimum order (NPR)" name="minOrder" defaultValue={c?.minOrderPaisa ? paisaToNprString(c.minOrderPaisa) : ""} />
      <F label="Total usage limit" name="usageLimit" type="number" defaultValue={c?.usageLimit} />
      <F label="Uses per customer (email)" name="perCustomerLimit" type="number" defaultValue={c?.perCustomerLimit} />
      <F label="Description" name="description" defaultValue={c?.description} />
      <F label="Starts" name="startsAt" type="date" defaultValue={ymd(c?.startsAt ?? null)} />
      <F label="Ends" name="endsAt" type="date" defaultValue={ymd(c?.endsAt ?? null)} />
      <Check name="isActive" label="Active" defaultChecked={c ? c.isActive : true} />
    </div>
  );
}
