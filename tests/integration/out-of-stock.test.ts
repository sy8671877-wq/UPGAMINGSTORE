// A product the admin marks "Out of stock" can't be ordered: the server refuses it.
// Runs against DATABASE_URL (development database only).
import "dotenv/config";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { db } = await import("@/server/db");
const { quoteCart } = await import("@/server/orders/quote");
const { getProductBySlug } = await import("@/server/catalog/queries");

const tag = `OOS${Date.now()}`;
let productId = "";

afterAll(async () => {
  if (productId) {
    await db.productPackage.deleteMany({ where: { productId } });
    await db.product.delete({ where: { id: productId } });
  }
});

describe("out of stock switch", () => {
  it("refuses orders while it is on, and allows them again when it is off", async () => {
    const category = await db.category.findFirstOrThrow({ where: { isActive: true } });
    const p = await db.product.create({
      data: { name: `${tag} Game`, slug: tag.toLowerCase(), categoryId: category.id, status: "ACTIVE", isOutOfStock: true, packages: { create: [{ name: "100", pricePaisa: 10000 }] } },
      include: { packages: true },
    });
    productId = p.id;
    const lines = [{ packageId: p.packages[0]!.id, quantity: 1, fields: {} }];

    const off = await quoteCart(lines);
    expect(off.lines[0]!.error).toBe("Out of stock.");
    expect((await getProductBySlug(p.slug))?.isOutOfStock).toBe(true);

    await db.product.update({ where: { id: p.id }, data: { isOutOfStock: false } });
    const on = await quoteCart(lines);
    expect(on.lines[0]!.error).toBeUndefined();
  });
});
