import type { Prisma } from "@/generated/prisma/client";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PageHeader, Pagination, Table } from "@/components/admin/ui";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdminPage(PERMISSIONS.AUDIT_VIEW);
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.AdminActivityLogWhereInput = q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { summary: { contains: q, mode: "insensitive" } }, { actor: { name: { contains: q, mode: "insensitive" } } }] } : {};
  const [logs, total] = await Promise.all([
    db.adminActivityLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50, include: { actor: { select: { name: true } } } }),
    db.adminActivityLog.count({ where }),
  ]);
  return (
    <div>
      <PageHeader title="Audit log" description="Every sensitive staff action: payments, prices, stock, refunds, settings, accounts. Records can't be edited." />
      <form className="mb-4 flex gap-2"><input name="q" defaultValue={q} placeholder="Search action, text or staff name" className="h-10 flex-1 rounded-xl border border-line bg-coal-2 px-3 text-sm" /><button className="h-10 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold">Search</button></form>
      <Table>
        <thead><tr><th>When</th><th>Staff</th><th>Action</th><th>Details</th><th>IP</th></tr></thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="whitespace-nowrap text-xs text-faint">{formatDateTime(l.createdAt)}</td>
              <td>{l.actor?.name ?? "System"}</td>
              <td><code className="text-xs text-neon-soft">{l.action}</code></td>
              <td className="text-sm">{l.summary}</td>
              <td className="text-xs text-faint">{l.ipAddress}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={page} total={total} perPage={50} href={(p) => `/admin/audit?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`} />
    </div>
  );
}
