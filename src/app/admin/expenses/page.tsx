import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { getExpenseRecords, parseRange } from "@/server/reports/service";
import { ActionForm } from "@/components/admin/action-form";
import { F, PageHeader, Panel, Table } from "@/components/admin/ui";
import { deleteExpenseAction, saveExpenseAction } from "@/app/actions/admin/business";
import { formatNpr } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireAdminPage(PERMISSIONS.EXPENSES_MANAGE);
  const sp = await searchParams;
  const range = parseRange(sp.from, sp.to, 90);
  const expenses = await getExpenseRecords(range);
  const total = expenses.reduce((s, e) => s + e.amountPaisa, 0);
  return (
    <div className="space-y-6">
      <PageHeader title="Expenses" description="Business costs that aren't product purchase costs (ads, hosting, salaries, bank fees…). Used in profit reports." />
      <Panel title="Record an expense">
        <ActionForm action={saveExpenseAction} submitLabel="Add expense" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <F label="Date" name="date" type="date" required defaultValue={range.toStr} />
            <F label="Category" name="category" required placeholder="Advertising" />
            <F label="Description" name="description" required className="lg:col-span-2" />
            <F label="Amount (NPR)" name="amount" required />
            <F label="Reference / bill no." name="reference" />
          </div>
        </ActionForm>
      </Panel>
      <form className="flex flex-wrap items-end gap-2">
        <F label="From" name="from" type="date" defaultValue={range.fromStr} />
        <F label="To" name="to" type="date" defaultValue={range.toStr} />
        <button className="h-11 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold">Show</button>
        <span className="ml-auto text-sm">Total: <strong>{formatNpr(total)}</strong></span>
      </form>
      <Table>
        <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>By</th><th></th></tr></thead>
        <tbody>
          {expenses.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap text-xs">{formatDate(e.date)}</td><td>{e.category}</td><td className="text-muted">{e.description}{e.reference && <span className="text-xs text-faint"> · {e.reference}</span>}</td>
              <td className="font-semibold">{formatNpr(e.amountPaisa)}</td><td className="text-xs">{e.recordedBy.name}</td>
              <td><ActionForm action={deleteExpenseAction} inline submitLabel="Delete" variant="ghost" confirm="Delete this expense?" hideMessageOnSuccess><input type="hidden" name="id" value={e.id} /></ActionForm></td>
            </tr>
          ))}
          {expenses.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-muted">No expenses in this period.</td></tr>}
        </tbody>
      </Table>
    </div>
  );
}
