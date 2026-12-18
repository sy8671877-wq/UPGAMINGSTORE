import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PageHeader, StatCard, Table } from "@/components/admin/ui";
import { formatNpr } from "@/lib/money";

export const metadata = { title: "Wallet balances" };

/** Every customer who still has money in their wallet, biggest first, and the total the store owes. */
export default async function WalletBalancesPage() {
  await requireAdminPage(PERMISSIONS.CUSTOMERS_VIEW);
  const where = { walletBalancePaisa: { gt: 0 } };
  const [holders, sum] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: [{ walletBalancePaisa: "desc" }, { name: "asc" }],
      take: 500,
      select: { id: true, name: true, email: true, phone: true, walletBalancePaisa: true, isReseller: true },
    }),
    db.user.aggregate({ where, _sum: { walletBalancePaisa: true }, _count: true }),
  ]);
  const total = sum._sum.walletBalancePaisa ?? 0;
  return (
    <div>
      <PageHeader title="Wallet balances" description="Money customers have added and not spent yet. This is what the store still owes them." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard label="Total in all wallets" value={formatNpr(total)} hint="Keep at least this much available" tone="warning" />
        <StatCard label="Customers with a balance" value={String(sum._count)} />
      </div>
      <Table>
        <thead><tr><th>Customer</th><th>Email</th><th>Phone</th><th className="text-right">Balance</th></tr></thead>
        <tbody>
          {holders.map((u) => (
            <tr key={u.id}>
              <td>
                <Link href={`/admin/customers/${u.id}`} className="font-semibold text-neon-soft hover:underline">{u.name}</Link>
                {u.isReseller && <span className="ml-2 text-xs text-faint">reseller</span>}
              </td>
              <td className="text-muted">{u.email}</td>
              <td className="text-muted">{u.phone}</td>
              <td className="text-right font-semibold tabular-nums">{formatNpr(u.walletBalancePaisa)}</td>
            </tr>
          ))}
          {holders.length === 0 && <tr><td colSpan={4} className="py-10 text-center text-muted">No customer has money in their wallet.</td></tr>}
        </tbody>
        {holders.length > 0 && (
          <tfoot>
            <tr className="border-t-2 border-line">
              <td colSpan={3} className="font-semibold">Total ({sum._count} customer{sum._count === 1 ? "" : "s"})</td>
              <td className="text-right font-bold tabular-nums" data-testid="wallet-total">{formatNpr(total)}</td>
            </tr>
          </tfoot>
        )}
      </Table>
      {sum._count > holders.length && <p className="mt-3 text-xs text-faint">Showing the {holders.length} largest balances; the total above counts everyone.</p>}
    </div>
  );
}
