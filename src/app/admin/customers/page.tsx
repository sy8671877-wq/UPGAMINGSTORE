import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PageHeader, Pagination, Table } from "@/components/admin/ui";
import { Badge } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdminPage(PERMISSIONS.CUSTOMERS_VIEW);
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.UserWhereInput = {
    role: { name: "customer" },
    ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {}),
  };
  const [users, total] = await Promise.all([
    db.user.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 30, take: 30, include: { _count: { select: { orders: true } } } }),
    db.user.count({ where }),
  ]);
  return (
    <div>
      <PageHeader title="Customers" description="Registered customer accounts. Guest orders are searchable in Orders." />
      <form className="mb-4 flex gap-2"><input name="q" defaultValue={q} placeholder="Name, email or phone" className="h-10 flex-1 rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none" /><button className="h-10 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold">Search</button></form>
      <Table>
        <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Orders</th><th>Joined</th><th>Status</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td><Link href={`/admin/customers/${u.id}`} className="font-semibold text-neon-soft hover:underline">{u.name}</Link></td>
              <td className="text-muted">{u.email}</td>
              <td className="text-muted">{u.phone}</td>
              <td>{u._count.orders}</td>
              <td className="text-xs text-faint">{formatDate(u.createdAt)}</td>
              <td>{u.isActive ? <Badge tone="success">active</Badge> : <Badge tone="danger">disabled</Badge>}{u.isReseller && <Badge tone="info" className="ml-1">reseller</Badge>}</td>
            </tr>
          ))}
          {users.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-muted">No customers found.</td></tr>}
        </tbody>
      </Table>
      <Pagination page={page} total={total} perPage={30} href={(p) => `/admin/customers?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`} />
    </div>
  );
}
