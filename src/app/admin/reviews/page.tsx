import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Pagination, StatCard, Table } from "@/components/admin/ui";
import { Stars } from "@/components/store/reviews";
import { setReviewHiddenAction } from "@/app/actions/admin/content";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Reviews" };
const PER = 50;

/** Every customer review, newest first. Staff can hide one from the store (recorded in the audit log). */
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ page?: string; show?: string }> }) {
  await requireAdminPage(PERMISSIONS.CONTENT_MANAGE);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = sp.show === "hidden" ? { isHidden: true } : sp.show === "low" ? { rating: { lte: 2 } } : {};
  const [rows, total, visible, hiddenCount] = await Promise.all([
    db.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PER,
      take: PER,
      include: { product: { select: { name: true, slug: true } }, order: { select: { id: true, orderNumber: true, customerName: true, customerEmail: true } } },
    }),
    db.review.count({ where }),
    db.review.aggregate({ where: { isHidden: false }, _avg: { rating: true }, _count: true }),
    db.review.count({ where: { isHidden: true } }),
  ]);
  const tab = (key: string | undefined, label: string) => (
    <Link href={key ? `/admin/reviews?show=${key}` : "/admin/reviews"} className={`rounded-full border px-3 py-1 text-sm ${sp.show === key ? "border-neon bg-neon/10 text-fg" : "border-line text-muted hover:text-fg"}`}>{label}</Link>
  );
  return (
    <div>
      <PageHeader title="Reviews" description="Ratings customers left after their order was delivered. Hidden reviews stay here but are not shown on the store." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Average rating (shown)" value={visible._avg.rating ? `${visible._avg.rating.toFixed(1)} ★` : "—"} />
        <StatCard label="Reviews on the store" value={String(visible._count)} />
        <StatCard label="Hidden" value={String(hiddenCount)} />
      </div>
      <div className="mb-4 flex flex-wrap gap-2">{tab(undefined, "All")}{tab("low", "1–2 stars")}{tab("hidden", "Hidden")}</div>
      <Table>
        <thead>
          <tr><th>Rating</th><th>Review</th><th>Product</th><th>Customer</th><th>Date</th><th></th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={6} className="py-10 text-center text-muted">No reviews yet.</td></tr>
          )}
          {rows.map((r) => (
            <tr key={r.id} className={r.isHidden ? "opacity-60" : undefined}>
              <td><Stars value={r.rating} /></td>
              <td className="max-w-sm">
                {r.comment ? <p className="whitespace-pre-line break-words">{r.comment}</p> : <span className="text-faint">No comment</span>}
                {r.isHidden && <span className="mt-1 inline-block rounded bg-danger/15 px-2 py-0.5 text-xs font-semibold text-danger">Hidden</span>}
              </td>
              <td><Link href={`/products/${r.product.slug}`} className="hover:text-neon-soft">{r.product.name}</Link></td>
              <td>
                <Link href={`/admin/orders/${r.order.id}`} className="font-mono text-xs hover:text-neon-soft">{r.order.orderNumber}</Link>
                <div className="text-xs text-muted">{r.order.customerName} · shown as “{r.displayName}”</div>
                <div className="text-xs text-faint">{r.order.customerEmail}</div>
              </td>
              <td className="whitespace-nowrap text-xs text-muted">{formatDateTime(r.createdAt)}</td>
              <td>
                <ActionForm action={setReviewHiddenAction} inline submitLabel={r.isHidden ? "Show" : "Hide"} variant={r.isHidden ? "secondary" : "danger"} confirm={r.isHidden ? undefined : "Hide this review from the store?"}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="hidden" value={r.isHidden ? "false" : "true"} />
                </ActionForm>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={page} total={total} perPage={PER} href={(p) => `/admin/reviews?page=${p}${sp.show ? `&show=${sp.show}` : ""}`} />
    </div>
  );
}
