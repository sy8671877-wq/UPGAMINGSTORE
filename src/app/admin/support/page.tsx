import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { F, PageHeader, Panel, Sel } from "@/components/admin/ui";
import { updateSupportAction } from "@/app/actions/admin/business";
import { Badge, EmptyState } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

export const metadata = { title: "Support inbox" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdminPage(PERMISSIONS.CUSTOMERS_VIEW);
  const sp = await searchParams;
  const status = sp.status === "RESOLVED" ? "RESOLVED" : "OPEN";
  const messages = await db.supportMessage.findMany({ where: { status }, orderBy: { createdAt: status === "OPEN" ? "asc" : "desc" }, take: 100 });
  const orders = await db.order.findMany({ where: { orderNumber: { in: messages.map((m) => m.orderNumber).filter(Boolean) as string[] } }, select: { id: true, orderNumber: true } });
  return (
    <div>
      <PageHeader title="Support inbox" description="Messages from the Contact page. Reply by email, phone or WhatsApp, then mark resolved." />
      <div className="mb-4 flex gap-2">
        {(["OPEN", "RESOLVED"] as const).map((s) => (
          <Link key={s} href={`/admin/support?status=${s}`} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", status === s ? "border-neon bg-neon/15" : "border-line text-muted")}>{s === "OPEN" ? "Open" : "Resolved"}</Link>
        ))}
      </div>
      {messages.length === 0 ? <EmptyState title="Inbox zero" text="No messages here." /> : (
        <div className="space-y-4">
          {messages.map((m) => {
            const order = orders.find((o) => o.orderNumber === m.orderNumber);
            return (
              <Panel key={m.id} title={<span className="flex flex-wrap items-center gap-2">{m.subject} <Badge tone={m.status === "OPEN" ? "warning" : "success"}>{m.status.toLowerCase()}</Badge></span>}>
                <p className="text-sm text-muted">{m.name} · <a className="text-neon-soft" href={`mailto:${m.email}`}>{m.email}</a>{m.phone && <> · {m.phone}</>} · {formatDateTime(m.createdAt)}</p>
                {m.orderNumber && <p className="mt-1 text-sm">Order: {order ? <Link className="font-mono text-neon-soft" href={`/admin/orders/${order.id}`}>{m.orderNumber}</Link> : <span className="font-mono">{m.orderNumber}</span>}</p>}
                <p className="mt-3 whitespace-pre-line break-words rounded-lg border border-line bg-coal-2 p-3 text-sm">{m.message}</p>
                <div className="mt-4">
                  <ActionForm action={updateSupportAction} inline submitLabel="Save">
                    <input type="hidden" name="id" value={m.id} />
                    <F label="Staff note" name="staffNote" defaultValue={m.staffNote} className="min-w-60 flex-1" />
                    <Sel label="Status" name="status" defaultValue={m.status === "OPEN" ? "RESOLVED" : "OPEN"} options={[["RESOLVED", "Resolved"], ["OPEN", "Open"]]} />
                  </ActionForm>
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
