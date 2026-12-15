import "server-only";
import { db } from "../db";

// Revenue recognition rule: an order counts as revenue ONLY once staff verified its payment
// (Order.paymentVerifiedAt is set). Pending / unverified payments are never revenue.
// Refunds are tracked separately (by refund date) and expenses separately (by expense date).
// Wallet top-ups (Order.kind = WALLET_TOPUP) are NOT revenue: the money is owed to the customer until
// they spend it. An order paid from the wallet is revenue like any other order.

export const NPT = "Asia/Kathmandu";

export type ReportRange = { from: Date; to: Date }; // [from, to)

/** Parse yyyy-mm-dd strings as Nepal-time day boundaries. */
export function parseRange(fromStr?: string, toStr?: string, defaultDays = 30): ReportRange & { fromStr: string; toStr: string } {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const todayNpt = new Date(Date.now() + 345 * 60_000).toISOString().slice(0, 10);
  const toS = toStr && re.test(toStr) ? toStr : todayNpt;
  const fromDefault = new Date(new Date(`${toS}T00:00:00Z`).getTime() - (defaultDays - 1) * 86400_000).toISOString().slice(0, 10);
  const fromS = fromStr && re.test(fromStr) ? fromStr : fromDefault;
  const toNptMidnight = (s: string) => new Date(new Date(`${s}T00:00:00Z`).getTime() - 345 * 60_000);
  let from = toNptMidnight(fromS);
  let to = new Date(toNptMidnight(toS).getTime() + 86400_000);
  if (from > to) [from, to] = [to, from];
  return { from, to, fromStr: fromS, toStr: toS };
}

export async function getFinancialSummary(range: ReportRange) {
  const verified = { kind: "PURCHASE" as const, paymentVerifiedAt: { gte: range.from, lt: range.to } };
  const [revenueAgg, cogsRows, refundAgg, expenseAgg, pendingAgg, wallet] = await Promise.all([
    db.order.aggregate({ where: verified, _sum: { totalPaisa: true, discountPaisa: true }, _count: true }),
    db.$queryRaw<{ cogs: bigint | null }[]>`
      SELECT SUM(oi."unitCostPaisa"::bigint * oi."quantity") AS cogs
      FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
      WHERE o."paymentVerifiedAt" >= ${range.from} AND o."paymentVerifiedAt" < ${range.to} AND o.kind = 'PURCHASE'`,
    db.refund.aggregate({ where: { createdAt: { gte: range.from, lt: range.to }, order: { kind: "PURCHASE" } }, _sum: { amountPaisa: true }, _count: true }),
    db.expense.aggregate({ where: { date: { gte: range.from, lt: range.to } }, _sum: { amountPaisa: true }, _count: true }),
    db.order.aggregate({
      where: { kind: "PURCHASE", status: { in: ["PENDING_PAYMENT", "PENDING_VERIFICATION"] }, createdAt: { gte: range.from, lt: range.to } },
      _sum: { totalPaisa: true },
      _count: true,
    }),
    getWalletSummary(range),
  ]);
  const grossRevenue = revenueAgg._sum.totalPaisa ?? 0;
  const refunds = refundAgg._sum.amountPaisa ?? 0;
  const productCost = Number(cogsRows[0]?.cogs ?? 0);
  const expenses = expenseAgg._sum.amountPaisa ?? 0;
  const netRevenue = grossRevenue - refunds;
  const grossProfit = netRevenue - productCost;
  return {
    verifiedOrders: revenueAgg._count,
    grossRevenue,
    discounts: revenueAgg._sum.discountPaisa ?? 0,
    refunds,
    refundCount: refundAgg._count,
    netRevenue,
    productCost,
    grossProfit,
    expenses,
    expenseCount: expenseAgg._count,
    netProfit: grossProfit - expenses,
    pendingAmount: pendingAgg._sum.totalPaisa ?? 0,
    pendingCount: pendingAgg._count,
    wallet,
  };
}

/** Wallet money: what customers added and spent in the period, and what the store owes them now. */
export async function getWalletSummary(range: ReportRange) {
  const inRange = { createdAt: { gte: range.from, lt: range.to } };
  const [byType, owed, holders] = await Promise.all([
    db.walletTransaction.groupBy({ by: ["type"], where: inRange, _sum: { amountPaisa: true } }),
    db.user.aggregate({ _sum: { walletBalancePaisa: true } }),
    db.user.count({ where: { walletBalancePaisa: { gt: 0 } } }),
  ]);
  const sum = (t: string) => byType.find((r) => r.type === t)?._sum.amountPaisa ?? 0;
  return {
    added: sum("TOPUP"),
    spent: -sum("PURCHASE"),
    refundedToWallet: sum("REFUND"),
    topupRefunds: -sum("TOPUP_REFUND"),
    adjustments: sum("ADJUSTMENT"),
    owedNow: owed._sum.walletBalancePaisa ?? 0,
    holders,
  };
}

export type Granularity = "day" | "week" | "month";

export async function getSalesSeries(range: ReportRange, granularity: Granularity) {
  const unit = granularity === "month" ? "month" : granularity === "week" ? "week" : "day";
  // `unit` is whitelisted above; all user values are bound parameters.
  const rows = await db.$queryRawUnsafe<{ bucket: Date; orders: bigint; revenue: bigint | null; cost: bigint | null }[]>(
    `SELECT date_trunc('${unit}', o."paymentVerifiedAt" AT TIME ZONE '${NPT}') AS bucket,
            COUNT(DISTINCT o.id) AS orders,
            SUM(o."totalPaisa") FILTER (WHERE oi.rn = 1) AS revenue,
            SUM(oi."unitCostPaisa"::bigint * oi."quantity") AS cost
       FROM "Order" o
       JOIN (SELECT *, ROW_NUMBER() OVER (PARTITION BY "orderId" ORDER BY id) AS rn FROM "OrderItem") oi ON oi."orderId" = o.id
      WHERE o."paymentVerifiedAt" >= $1 AND o."paymentVerifiedAt" < $2
      GROUP BY 1 ORDER BY 1`,
    range.from,
    range.to,
  );
  return rows.map((r) => ({
    bucket: r.bucket.toISOString().slice(0, 10),
    orders: Number(r.orders),
    revenue: Number(r.revenue ?? 0),
    cost: Number(r.cost ?? 0),
  }));
}

export async function getProductSales(range: ReportRange) {
  const rows = await db.$queryRaw<{ productName: string; packageName: string; qty: bigint; revenue: bigint; cost: bigint }[]>`
    SELECT oi."productName", oi."packageName",
           SUM(oi."quantity") AS qty,
           SUM(oi."lineTotalPaisa"::bigint) AS revenue,
           SUM(oi."unitCostPaisa"::bigint * oi."quantity") AS cost
      FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
     WHERE o."paymentVerifiedAt" >= ${range.from} AND o."paymentVerifiedAt" < ${range.to}
     GROUP BY oi."productName", oi."packageName"
     ORDER BY revenue DESC`;
  // Note: line revenue is before order-level coupon discounts.
  return rows.map((r) => ({
    productName: r.productName,
    packageName: r.packageName,
    quantity: Number(r.qty),
    revenue: Number(r.revenue),
    cost: Number(r.cost),
    profit: Number(r.revenue) - Number(r.cost),
  }));
}

export async function getOrderSales(range: ReportRange) {
  const orders = await db.order.findMany({
    where: { kind: "PURCHASE", paymentVerifiedAt: { gte: range.from, lt: range.to } },
    orderBy: { paymentVerifiedAt: "desc" },
    include: { items: { select: { unitCostPaisa: true, quantity: true } }, refunds: { select: { amountPaisa: true } } },
  });
  return orders.map((o) => {
    const cost = o.items.reduce((s, i) => s + i.unitCostPaisa * i.quantity, 0);
    const refunded = o.refunds.reduce((s, r) => s + r.amountPaisa, 0);
    return {
      orderNumber: o.orderNumber,
      verifiedAt: o.paymentVerifiedAt!,
      customer: o.customerName,
      email: o.customerEmail,
      status: o.status,
      subtotal: o.subtotalPaisa,
      discount: o.discountPaisa,
      total: o.totalPaisa,
      cost,
      refunded,
      profit: o.totalPaisa - refunded - cost,
    };
  });
}

export async function getPaymentRecords(range: ReportRange) {
  return db.paymentRecord.findMany({
    where: { createdAt: { gte: range.from, lt: range.to } },
    orderBy: { createdAt: "desc" },
    include: { order: { select: { orderNumber: true, customerName: true } }, verifiedBy: { select: { name: true } } },
  });
}

export async function getRefundRecords(range: ReportRange) {
  return db.refund.findMany({
    where: { createdAt: { gte: range.from, lt: range.to } },
    orderBy: { createdAt: "desc" },
    include: { order: { select: { orderNumber: true, customerName: true } }, processedBy: { select: { name: true } } },
  });
}

export async function getExpenseRecords(range: ReportRange) {
  return db.expense.findMany({
    where: { date: { gte: range.from, lt: range.to } },
    orderBy: { date: "desc" },
    include: { recordedBy: { select: { name: true } } },
  });
}

/** RFC 4180 CSV with formula-injection protection (cells starting with = + - @ are prefixed). */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
