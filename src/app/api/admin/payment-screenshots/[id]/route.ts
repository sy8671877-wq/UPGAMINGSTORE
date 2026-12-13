import { getCurrentUser } from "@/server/auth/session";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { storage } from "@/server/storage";

// Payment screenshots are PRIVATE. Only staff with payment/order permissions may view them.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.permissions, PERMISSIONS.ADMIN_ACCESS) ||
      !(hasPermission(user.permissions, PERMISSIONS.PAYMENTS_VERIFY) || hasPermission(user.permissions, PERMISSIONS.ORDERS_VIEW))) {
    return new Response("Not found", { status: 404 });
  }
  const { id } = await ctx.params;
  const shot = await db.paymentScreenshot.findUnique({ where: { id } });
  if (!shot || !shot.storageKey.startsWith("private/")) return new Response("Not found", { status: 404 });
  const data = await storage.get(shot.storageKey);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": shot.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Content-Disposition": "inline",
    },
  });
}
