import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { PageHeader, Panel, Table } from "@/components/admin/ui";
import { Badge } from "@/components/ui/misc";
import { SupplierOrderCard, SupplierOrderStatus } from "@/components/admin/supplier-orders";
import {
  BOTUWA_PROVIDER_ID,
  BotuwaError,
  describeBotuwaSetup,
  getBotuwaBalance,
  getBotuwaConfig,
  getBotuwaSuppliers,
  listBotuwaProducts,
  type BotuwaProduct,
} from "@/server/fulfillment/botuwa";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Auto delivery" };

async function safe<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    return { ok: false, error: err instanceof BotuwaError ? err.message : "Could not reach Botuwa." };
  }
}

export default async function DeliveryPage() {
  const user = await requireAdminPage(PERMISSIONS.ORDERS_VIEW);
  const canAct = hasPermission(user.permissions, PERMISSIONS.ORDERS_MANAGE);
  const setup = describeBotuwaSetup();
  const config = getBotuwaConfig();
  const webhookUrl = `${env.appUrl}/api/webhooks/botuwa`;
  const publicHttps = /^https:\/\//.test(env.appUrl) && !/localhost|127\.0\.0\.1/.test(env.appUrl);

  const [attention, recent, autoProducts, balance, suppliers, catalog] = await Promise.all([
    db.supplierOrder.findMany({
      where: {
        superseded: false,
        order: { status: "PROCESSING" },
        OR: [{ status: { in: ["FAILED", "ON_HOLD"] } }, { status: "SUBMITTING", createdAt: { lt: new Date(Date.now() - 5 * 60_000) } }],
      },
      orderBy: { createdAt: "asc" },
      include: { order: { select: { id: true, orderNumber: true, status: true } } },
    }),
    db.supplierOrder.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { order: { select: { id: true, orderNumber: true } } } }),
    db.product.findMany({
      where: { fulfillmentMode: "AUTOMATIC", fulfillmentProvider: BOTUWA_PROVIDER_ID },
      include: { packages: { orderBy: { sortOrder: "asc" } } },
      orderBy: { name: "asc" },
    }),
    config ? safe(() => getBotuwaBalance(config)) : null,
    config ? safe(() => getBotuwaSuppliers(config)) : null,
    config ? safe(() => listBotuwaProducts(config)) : null,
  ]);
  const byCode = new Map<string, BotuwaProduct>(catalog?.ok ? catalog.value.map((p) => [p.code.toUpperCase(), p]) : []);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Auto delivery (Botuwa)"
        description="Paid orders for products set to “Automatic via Botuwa” are topped up on your own UniPin / Smile One account and completed automatically. Anything that fails comes back here."
      />

      {attention.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold text-warning">Needs attention ({attention.length})</h2>
          <div className="space-y-3">
            {attention.map((s) => (
              <div key={s.id}>
                <Link href={`/admin/orders/${s.order.id}`} className="mb-1 inline-block text-sm font-semibold text-neon-soft">{s.order.orderNumber} →</Link>
                <SupplierOrderCard s={s} canAct={canAct} orderProcessing={s.order.status === "PROCESSING"} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Setup">
          <ul className="space-y-2 text-sm">
            <li>{setup.configured ? "✅ Botuwa secret key configured" : "❌ Botuwa secret key missing"}</li>
            {setup.problems.map((p) => <li key={p} className="text-warning">{p}</li>)}
            <li>{setup.webhookSecretSet ? "✅ Webhook secret configured" : "➖ Webhook secret not set (optional — status is also checked every 15 seconds)"}</li>
          </ul>
          <div className="mt-4 rounded-xl border border-line bg-coal-2 p-3 text-xs">
            <p className="text-muted">Webhook URL to add in Botuwa → API → Webhooks:</p>
            <code className="mt-1 block break-all text-fg">{webhookUrl}</code>
            {!publicHttps && <p className="mt-2 text-warning">Webhooks need your live https:// domain. On this computer, deliveries are followed by the automatic status check instead.</p>}
          </div>
          <p className="mt-4 text-xs text-faint">
            Keys are read from the server&apos;s .env file (BOTUWA_API_KEY, BOTUWA_WEBHOOK_SECRET) and are never stored in the database or shown here.
            Botuwa logs in to your supplier account: use a separate UniPin / Smile One account for the shop and keep only a few days of balance in it.
          </p>
        </Panel>

        <Panel title="Balances">
          {!config ? (
            <p className="text-sm text-muted">Add your Botuwa key to see balances.</p>
          ) : (
            <div className="space-y-3 text-sm">
              {balance?.ok ? (
                <p>
                  Botuwa balance (fees): <strong>{balance.value.currency} {balance.value.balance}</strong>{" "}
                  {balance.value.isLow && <Badge tone="warning">low</Badge>} {balance.value.spendingPaused && <Badge tone="danger">spending paused</Badge>}
                </p>
              ) : (
                <p className="text-danger">Botuwa: {balance?.error}</p>
              )}
              {suppliers?.ok ? (
                suppliers.value.length ? (
                  suppliers.value.map((s) => (
                    <p key={s.provider + s.account}>
                      {s.provider} <span className="text-faint">{s.account}</span>:{" "}
                      <Badge tone={s.status === "connected" ? "success" : "warning"}>{s.status}</Badge>{" "}
                      {s.balance && <strong>{s.balance} {s.currency}</strong>}
                    </p>
                  ))
                ) : (
                  <p className="text-warning">No supplier account connected in Botuwa yet.</p>
                )
              ) : (
                suppliers && <p className="text-danger">Suppliers: {suppliers.error}</p>
              )}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Products delivered automatically">
        {autoProducts.length === 0 ? (
          <p className="text-sm text-muted">
            None yet. Open a product in <Link href="/admin/products" className="text-neon-soft">Products</Link>, add the Botuwa product code to each package, then set Delivery to “Automatic via Botuwa”.
          </p>
        ) : (
          <Table className="border-0 bg-transparent">
            <thead><tr><th>Product / package</th><th>Botuwa code</th><th>Botuwa item</th><th>Supplier cost</th><th>Fee</th></tr></thead>
            <tbody>
              {autoProducts.flatMap((p) =>
                p.packages.map((pk) => {
                  const code = pk.supplierProductCode?.toUpperCase() ?? "";
                  const match = byCode.get(code);
                  return (
                    <tr key={pk.id}>
                      <td><Link href={`/admin/products/${p.id}`} className="text-neon-soft">{p.name}</Link> · {pk.name}{!pk.isActive && <span className="text-faint"> (hidden)</span>}</td>
                      <td><code>{code || "—"}</code></td>
                      <td>
                        {!code ? <span className="text-danger">❌ no code — will not be sent</span>
                          : !catalog?.ok ? <span className="text-faint">?</span>
                          : match ? <>✅ {match.game} · {match.name}{match.region && <span className="text-faint"> ({match.region})</span>}{!match.enabled && <Badge tone="warning">off in Botuwa</Badge>}</>
                          : <span className="text-danger">❌ unknown code</span>}
                      </td>
                      <td>{match ? `${match.cost} ${match.costCurrency}` : "—"}</td>
                      <td>{match ? `Rs ${match.feeNow}` : "—"}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </Table>
        )}
        <p className="mt-3 text-xs text-faint">Check that each package&apos;s Botuwa item is exactly what the customer buys (same game, same amount). A wrong code delivers the wrong item.</p>
      </Panel>

      {catalog?.ok && (
        <details className="surface p-5">
          <summary className="cursor-pointer font-semibold">Botuwa product codes ({catalog.value.length})</summary>
          <Table className="mt-4 border-0 bg-transparent">
            <thead><tr><th>Code</th><th>Game</th><th>Item</th><th>Supplier</th><th>Cost</th><th>Fee</th></tr></thead>
            <tbody>
              {catalog.value.map((p) => (
                <tr key={p.code}>
                  <td><code>{p.code}</code></td>
                  <td>{p.game}</td>
                  <td>{p.name}{p.region && <span className="text-faint"> ({p.region})</span>}</td>
                  <td>{p.supplier}{!p.supplierAvailable && <span className="text-warning"> (not connected)</span>}</td>
                  <td>{p.cost} {p.costCurrency}</td>
                  <td>Rs {p.feeNow}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </details>
      )}
      {catalog && !catalog.ok && <p className="text-sm text-danger">Could not load Botuwa products: {catalog.error}</p>}

      <Panel title="Recent automatic deliveries">
        {recent.length === 0 ? (
          <p className="text-sm text-muted">No automatic deliveries yet.</p>
        ) : (
          <Table className="border-0 bg-transparent">
            <thead><tr><th>Order</th><th>Item</th><th>Player</th><th>Status</th><th>Transaction</th><th>Created</th></tr></thead>
            <tbody>
              {recent.map((s) => (
                <tr key={s.id} className={s.superseded ? "opacity-60" : ""}>
                  <td><Link href={`/admin/orders/${s.order.id}`} className="text-neon-soft">{s.order.orderNumber}</Link></td>
                  <td><code>{s.productCode}</code></td>
                  <td>{s.playerId}{s.zoneId ? ` (${s.zoneId})` : ""}{s.playerName && <span className="text-faint"> · {s.playerName}</span>}</td>
                  <td><SupplierOrderStatus status={s.status} /></td>
                  <td className="text-xs">{s.transactionNo ?? "—"}</td>
                  <td className="text-xs text-faint">{formatDateTime(s.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
