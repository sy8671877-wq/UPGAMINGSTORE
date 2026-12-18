import "server-only";
import { syncActiveSupplierOrders } from "./fulfillment/auto-delivery";
import { syncRecentGatewayPayments } from "./payments/gateway";
import { creditPaidTopups } from "./wallet/service";
import { autoCancelStaleOrders } from "./orders/auto-cancel";

/**
 * A small in-process loop (started from src/instrumentation.ts) that follows work happening at other
 * services: online payments waiting at APINepal and top-ups being delivered by Botuwa or Karauti. Webhooks make
 * this faster on a public server; this loop makes it work without them (e.g. on a laptop) and catches
 * any webhook that was missed. Run ONE app instance, or set BACKGROUND_SYNC=false on the others.
 */
const INTERVAL_MS = 15_000;
const g = globalThis as typeof globalThis & { __upgBackgroundSync?: ReturnType<typeof setInterval> };

export function startBackgroundSync() {
  if (g.__upgBackgroundSync) return;
  console.log("[background-sync] started (payments + automatic deliveries are checked every 15 s)");
  let running = false;
  g.__upgBackgroundSync = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await syncRecentGatewayPayments();
      await syncActiveSupplierOrders();
      await creditPaidTopups();
      await autoCancelStaleOrders(); // every 10 min: unpaid orders older than 48 h
    } catch (err) {
      console.error("[background-sync] failed", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  g.__upgBackgroundSync.unref?.();
}
