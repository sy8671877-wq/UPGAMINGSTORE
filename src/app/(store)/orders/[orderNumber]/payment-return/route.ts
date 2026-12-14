import { db } from "@/server/db";
import { env } from "@/server/env";
import { syncOrderGatewayPayments } from "@/server/payments/gateway";
import { consumeRateLimit, RATE_LIMITS } from "@/server/security/rate-limit";
import { getRequestMeta } from "@/server/security/request";

/**
 * APINepal sends the customer here after checkout. The redirect itself proves nothing: we ask
 * APINepal's API for the real status, then show the order page (which keeps checking if needed).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ orderNumber: string }> }) {
  const orderNumber = (await ctx.params).orderNumber.toUpperCase();
  const target = `${env.appUrl}/orders/${encodeURIComponent(orderNumber)}`;
  const order = await db.order.findUnique({ where: { orderNumber }, select: { id: true, status: true } });
  if (!order) return Response.redirect(target, 303);
  if (order.status === "PENDING_PAYMENT" || order.status === "PENDING_VERIFICATION") {
    const { ip } = await getRequestMeta();
    if (await consumeRateLimit(RATE_LIMITS.onlinePaymentCheck, `${ip}:${order.id}`)) {
      await syncOrderGatewayPayments(order.id).catch(() => null);
    }
  }
  return Response.redirect(`${target}?online=1`, 303);
}
