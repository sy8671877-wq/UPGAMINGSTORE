// The "Recently delivered" strip shows only real, completed purchases, with no personal details.
// Runs against DATABASE_URL (development database only).
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { db } = await import("@/server/db");
const { getRecentDeliveries, clearRecentDeliveriesCache, maskName, publicDeliveryId } = await import("@/server/orders/recent-deliveries");

const TAG = `rd-${Date.now()}`;
const ids: string[] = [];

async function order(n: number, data: { status: "COMPLETED" | "PAID"; kind?: "PURCHASE" | "WALLET_TOPUP"; reseller?: boolean; completedAt?: Date; name?: string }) {
  const pkg = await db.productPackage.findFirstOrThrow({ where: { isActive: true, product: { status: "ACTIVE" } }, include: { product: true } });
  const o = await db.order.create({
    data: {
      kind: data.kind ?? "PURCHASE",
      orderNumber: `${TAG}-${n}`,
      idempotencyKey: `${TAG}-${n}`,
      customerName: data.name ?? "Sita Sharma",
      customerEmail: `${TAG}-${n}@example.com`,
      customerPhone: "9800000000",
      status: data.status,
      subtotalPaisa: pkg.pricePaisa,
      totalPaisa: pkg.pricePaisa,
      paymentMethod: "fonepay_qr",
      resellerPricing: data.reseller ?? false,
      completedAt: data.status === "COMPLETED" ? (data.completedAt ?? new Date()) : null,
      items: {
        create: {
          productId: pkg.productId, packageId: pkg.id, productName: pkg.product.name, packageName: pkg.name,
          unitPricePaisa: pkg.pricePaisa, unitCostPaisa: 0, quantity: 1, lineTotalPaisa: pkg.pricePaisa,
          fieldValues: [{ key: "player_id", label: "Player ID", value: "1234567890" }],
        },
      },
    },
  });
  ids.push(o.id);
  return o;
}

let shown: string, hidden: string[];
beforeAll(async () => {
  shown = (await order(1, { status: "COMPLETED", name: "  sita sharma" })).id;
  hidden = [
    (await order(2, { status: "PAID" })).id,
    (await order(3, { status: "COMPLETED", kind: "WALLET_TOPUP" })).id,
    (await order(4, { status: "COMPLETED", reseller: true })).id,
    (await order(5, { status: "COMPLETED", completedAt: new Date(Date.now() - 30 * 86_400_000) })).id,
  ];
  clearRecentDeliveriesCache();
});

afterAll(async () => {
  await db.order.deleteMany({ where: { id: { in: ids } } });
});

describe("recent deliveries", () => {
  it("masks the name to its first letter", () => {
    expect(maskName("sita sharma")).toBe("S***");
    expect(maskName("  Ram")).toBe("R***");
    expect(maskName("")).toBe("A customer");
    expect(maskName("--")).toBe("A customer");
  });

  it("lists only completed purchases from the last two weeks, with no personal details", async () => {
    const list = await getRecentDeliveries();
    const mine = list.find((d) => d.id === publicDeliveryId(shown));
    expect(mine).toBeDefined();
    expect(mine!.who).toBe("S***");
    for (const id of hidden) expect(list.some((d) => d.id === publicDeliveryId(id))).toBe(false);
    expect(JSON.stringify(list)).not.toContain(shown);
    // No order number, contact details, player ID or price ever leaves the server.
    const text = JSON.stringify(list);
    expect(text).not.toContain(TAG);
    expect(text).not.toContain("1234567890");
    expect(text).not.toContain("9800000000");
    expect(Object.keys(mine!).sort()).toEqual(["at", "id", "product", "productSlug", "what", "who"]);
  });
});
