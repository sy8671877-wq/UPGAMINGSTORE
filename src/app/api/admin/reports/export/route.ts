import { getCurrentUser } from "@/server/auth/session";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { audit } from "@/server/audit";
import {
  getExpenseRecords, getFinancialSummary, getOrderSales, getPaymentRecords, getProductSales, getRefundRecords, getSalesSeries, parseRange, toCsv,
} from "@/server/reports/service";
import { paisaToNprString as n } from "@/lib/money";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.permissions, PERMISSIONS.ADMIN_ACCESS) || !hasPermission(user.permissions, PERMISSIONS.REPORTS_VIEW)) {
    return new Response("Forbidden", { status: 403 });
  }
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "summary";
  const range = parseRange(url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined, 30);
  const g = url.searchParams.get("g");
  let csv: string;
  switch (type) {
    case "series": {
      const rows = await getSalesSeries(range, g === "week" || g === "month" ? g : "day");
      csv = toCsv(["period_start", "verified_orders", "revenue_npr", "product_cost_npr"], rows.map((r) => [r.bucket, r.orders, n(r.revenue), n(r.cost)]));
      break;
    }
    case "products": {
      const rows = await getProductSales(range);
      csv = toCsv(["product", "package", "quantity", "line_revenue_npr", "cost_npr", "gross_profit_npr"], rows.map((r) => [r.productName, r.packageName, r.quantity, n(r.revenue), n(r.cost), n(r.profit)]));
      break;
    }
    case "orders": {
      const rows = await getOrderSales(range);
      csv = toCsv(
        ["order_number", "verified_at", "customer", "email", "status", "subtotal_npr", "discount_npr", "total_npr", "cost_npr", "refunded_npr", "profit_npr"],
        rows.map((r) => [r.orderNumber, r.verifiedAt.toISOString(), r.customer, r.email, r.status, n(r.subtotal), n(r.discount), n(r.total), n(r.cost), n(r.refunded), n(r.profit)]),
      );
      break;
    }
    case "payments": {
      const rows = await getPaymentRecords(range);
      csv = toCsv(
        ["submitted_at", "order_number", "customer", "method", "amount_npr", "transaction_reference", "payer_name", "payer_phone", "status", "rejection_reason", "verified_by", "verified_at"],
        rows.map((r) => [r.createdAt.toISOString(), r.order.orderNumber, r.order.customerName, r.methodCode, n(r.amountPaisa), r.transactionReference, r.payerName, r.payerPhone, r.status, r.rejectionReason, r.verifiedBy?.name, r.verifiedAt?.toISOString()]),
      );
      break;
    }
    case "refunds": {
      const rows = await getRefundRecords(range);
      csv = toCsv(["refunded_at", "order_number", "customer", "amount_npr", "method", "reference", "reason", "processed_by"], rows.map((r) => [r.createdAt.toISOString(), r.order.orderNumber, r.order.customerName, n(r.amountPaisa), r.method, r.reference, r.reason, r.processedBy.name]));
      break;
    }
    case "expenses": {
      const rows = await getExpenseRecords(range);
      csv = toCsv(["date", "category", "description", "amount_npr", "reference", "recorded_by"], rows.map((r) => [r.date.toISOString().slice(0, 10), r.category, r.description, n(r.amountPaisa), r.reference, r.recordedBy.name]));
      break;
    }
    default: {
      const s = await getFinancialSummary(range);
      csv = toCsv(["metric", "value_npr"], [
        ["gross_revenue_verified", n(s.grossRevenue)], ["discounts_given", n(s.discounts)], ["refunds", n(s.refunds)], ["net_revenue", n(s.netRevenue)],
        ["product_cost", n(s.productCost)], ["gross_profit_estimate", n(s.grossProfit)], ["recorded_expenses", n(s.expenses)], ["net_profit_estimate", n(s.netProfit)],
        ["pending_unverified_not_revenue", n(s.pendingAmount)],
      ]);
    }
  }
  await audit({ actorId: user.id, action: "report.export", entityType: "Report", summary: `Exported ${type} CSV ${range.fromStr}..${range.toStr}` });
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="upgaming-${type}-${range.fromStr}-to-${range.toStr}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
