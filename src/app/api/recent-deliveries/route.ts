import { NextResponse } from "next/server";
import { getRecentDeliveries } from "@/server/orders/recent-deliveries";
import { getSettings } from "@/server/settings";

export const dynamic = "force-dynamic";

/** Public list for the "Recently delivered" strip; refreshed by the page every minute. */
export async function GET() {
  const { homepage } = await getSettings();
  const items = homepage.recentDeliveries ? await getRecentDeliveries() : [];
  return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=30" } });
}
