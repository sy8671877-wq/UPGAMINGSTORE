// Automatic delivery uses the API chosen on each package (Botuwa or Karauti), not one per product.
// Runs against DATABASE_URL (development database only).
import "dotenv/config";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/guards", async (orig) => ({
  ...(await orig<typeof import("@/server/auth/guards")>()),
  assertPermission: async () => ({ id: (await db.user.findFirstOrThrow({ orderBy: { createdAt: "asc" } })).id }),
}));

const { db } = await import("@/server/db");
const { saveProductDeliveryAction } = await import("@/app/actions/admin/delivery");
const { itemProvider, isAutoDeliveryItem } = await import("@/server/fulfillment/auto-delivery");

const TAG = `PKAPI${Date.now()}`;
const productIds: string[] = [];

afterAll(async () => {
  await db.adminActivityLog.deleteMany({ where: { entityId: { in: productIds } } });
  await db.productPackage.deleteMany({ where: { productId: { in: productIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
});

async function product(packages: { name: string; supplierProvider: string | null; supplierProductCode: string | null; isActive?: boolean }[]) {
  const category = await db.category.findFirstOrThrow();
  const p = await db.product.create({
    data: {
      name: `${TAG} ${productIds.length}`, slug: `${TAG.toLowerCase()}-${productIds.length}`, categoryId: category.id, status: "ACTIVE",
      packages: { create: packages.map((pk, i) => ({ pricePaisa: 10000 + i, sortOrder: i, ...pk })) },
    },
    include: { packages: true },
  });
  productIds.push(p.id);
  return p;
}
const save = (productId: string, mode: string) => {
  const fd = new FormData();
  fd.set("productId", productId);
  fd.set("mode", mode);
  fd.set("nameCheck", "");
  return saveProductDeliveryAction({ ok: false, message: "" }, fd);
};

describe("API chosen per package", () => {
  it("turns automatic on only when every active package has an API and a valid code for it", async () => {
    const p = await product([
      { name: "25 Diamonds", supplierProvider: "botuwa", supplierProductCode: "UPFF25" },
      { name: "Weekly", supplierProvider: null, supplierProductCode: "UNIFFW" },
      { name: "Old", supplierProvider: null, supplierProductCode: null, isActive: false },
    ]);
    const noApi = await save(p.id, "automatic");
    expect(noApi).toMatchObject({ ok: false, message: expect.stringContaining("missing: Weekly") });

    await db.productPackage.updateMany({ where: { productId: p.id, name: "Weekly" }, data: { supplierProvider: "karauti", supplierProductCode: null } });
    expect(await save(p.id, "automatic")).toMatchObject({ ok: false, message: expect.stringContaining("Weekly → Karauti") });

    await db.productPackage.updateMany({ where: { productId: p.id, name: "Weekly" }, data: { supplierProductCode: "UNIFFW" } });
    expect(await save(p.id, "automatic")).toMatchObject({ ok: true });
    const saved = await db.product.findUniqueOrThrow({ where: { id: p.id }, include: { packages: true } });
    expect(saved.fulfillmentMode).toBe("AUTOMATIC");

    // Each order line is routed to its own package's API.
    const route = (name: string) => {
      const pk = saved.packages.find((x) => x.name === name)!;
      return itemProvider({ product: saved, package: pk });
    };
    expect(route("25 Diamonds")).toBe("botuwa");
    expect(route("Weekly")).toBe("karauti");
    expect(isAutoDeliveryItem({ fulfillmentMode: "AUTOMATIC", product: saved, package: saved.packages.find((x) => x.name === "Weekly")! })).toBe(true);

    expect(await save(p.id, "manual")).toMatchObject({ ok: true });
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).fulfillmentProvider).toBe("manual");
  });

  it("rejects the old product-level service values", async () => {
    const p = await product([{ name: "A", supplierProvider: "botuwa", supplierProductCode: "UPFF25" }]);
    expect(await save(p.id, "botuwa")).toMatchObject({ ok: false, message: "Choose a delivery mode." });
  });
});
