"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminAction, AdminError, bool, file, optInt, optStr, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { storeUploadedImage } from "@/server/storage/images";
import { storage } from "@/server/storage";
import { nprToPaisa } from "@/lib/money";
import { slugify } from "@/lib/utils";
import { getSupplier, SUPPLIERS } from "@/server/fulfillment/suppliers";
import type { FormState } from "@/lib/validation";

const P = PERMISSIONS.PRODUCTS_MANAGE;

function money(fd: FormData, key: string, label: string, required = true): number | null {
  const v = str(fd, key);
  if (!v) {
    if (required) throw new AdminError(`${label} is required.`);
    return null;
  }
  try {
    return nprToPaisa(v);
  } catch {
    throw new AdminError(`${label} must be a valid NPR amount (e.g. 699 or 699.50).`);
  }
}

// ── Categories ──────────────────────────────────────────────

export async function saveCategoryAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "id");
    const name = str(fd, "name");
    if (name.length < 2) throw new AdminError("Category name is required.");
    const data = {
      name: name.slice(0, 60),
      slug: slugify(str(fd, "slug") || name),
      description: optStr(fd, "description")?.slice(0, 300) ?? null,
      icon: optStr(fd, "icon"),
      sortOrder: optInt(fd, "sortOrder") ?? 0,
      isActive: bool(fd, "isActive"),
    };
    if (!data.slug) throw new AdminError("Slug is invalid.");
    const c = id ? await db.category.update({ where: { id }, data }) : await db.category.create({ data });
    await audit({ actorId: user.id, action: id ? "category.update" : "category.create", entityType: "Category", entityId: c.id, summary: `${id ? "Updated" : "Created"} category ${c.name}` });
    return "Category saved.";
  });
}

export async function deleteCategoryAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "id");
    const count = await db.product.count({ where: { categoryId: id } });
    if (count > 0) throw new AdminError(`Move or delete the ${count} product(s) in this category first, or disable the category.`);
    const c = await db.category.delete({ where: { id } });
    await audit({ actorId: user.id, action: "category.delete", entityType: "Category", entityId: id, summary: `Deleted category ${c.name}` });
    return "Category deleted.";
  });
}

// ── Products ──────────────────────────────────────────────

const productSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z.string().min(2).max(80),
  categoryId: z.string().min(1, "Choose a category"),
  status: z.enum(["DRAFT", "ACTIVE", "DISABLED"]),
  shortDescription: z.string().max(200).nullable(),
  description: z.string().max(5000).nullable(),
  instructions: z.string().max(1000).nullable(),
  deliveryTimeText: z.string().max(100).nullable(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Accent colour must look like #ffffff").nullable(),
  sortOrder: z.number().int(),
  cardLabel: z.string().max(24, "Card label: at most 24 characters").nullable(),
});

const BADGE_CHOICES = ["auto", "show", "hide"];

export async function saveProductAction(_: FormState, fd: FormData) {
  let createdId: string | null = null;
  const res = await adminAction(P, async (user) => {
    const id = str(fd, "id");
    const name = str(fd, "name");
    const data = productSchema.parse({
      name,
      slug: slugify(str(fd, "slug") || name),
      categoryId: str(fd, "categoryId"),
      status: str(fd, "status") || "DRAFT",
      shortDescription: optStr(fd, "shortDescription"),
      description: optStr(fd, "description"),
      instructions: optStr(fd, "instructions"),
      deliveryTimeText: optStr(fd, "deliveryTimeText"),
      accentColor: optStr(fd, "accentColor"),
      sortOrder: optInt(fd, "sortOrder") ?? 0,
      cardLabel: optStr(fd, "cardLabel")?.replace(/\s+/g, " ") ?? null,
    });
    const badge = (key: string) => {
      const v = str(fd, key) || "auto";
      if (!BADGE_CHOICES.includes(v)) throw new AdminError("Choose Automatic, Always show or Never show for the badges.");
      return v;
    };
    const flags = { isFeatured: bool(fd, "isFeatured"), isPopular: bool(fd, "isPopular"), instantBadge: badge("instantBadge"), dealBadge: badge("dealBadge") };
    const image = file(fd, "image");
    const imageKey = image ? (await storeUploadedImage(image, { visibility: "public", folder: "products", maxWidth: 1200 })).key : undefined;

    if (id) {
      const before = await db.product.findUniqueOrThrow({ where: { id } });
      const removeImage = bool(fd, "removeImage");
      await db.product.update({ where: { id }, data: { ...data, ...flags, ...(imageKey ? { imageKey } : removeImage ? { imageKey: null } : {}) } });
      if ((imageKey || removeImage) && before.imageKey) await storage.delete(before.imageKey);
      const changes = Object.entries({ ...data, ...flags }).filter(([k, v]) => (before as Record<string, unknown>)[k] !== v).map(([k]) => k);
      await audit({ actorId: user.id, action: "product.update", entityType: "Product", entityId: id, summary: `Updated ${data.name}${changes.length ? `: ${changes.join(", ")}` : ""}${imageKey ? " (new image)" : ""}` });
      return "Product saved.";
    }
    const p = await db.product.create({ data: { ...data, ...flags, imageKey: imageKey ?? null } });
    createdId = p.id;
    await audit({ actorId: user.id, action: "product.create", entityType: "Product", entityId: p.id, summary: `Created product ${p.name}` });
  });
  if (createdId) redirect(`/admin/products/${createdId}?created=1`);
  return res;
}

export async function deleteProductAction(_: FormState, fd: FormData) {
  const res = await adminAction(P, async (user) => {
    const id = str(fd, "id");
    const product = await db.product.findUniqueOrThrow({ where: { id }, include: { _count: { select: { orderItems: true } } } });
    if (product._count.orderItems > 0) {
      throw new AdminError("This product has orders, so it can't be deleted (order history must be kept). Set its status to Disabled instead.");
    }
    await db.product.delete({ where: { id } });
    if (product.imageKey) await storage.delete(product.imageKey);
    await audit({ actorId: user.id, action: "product.delete", entityType: "Product", entityId: id, summary: `Deleted product ${product.name}` });
  });
  if (res.ok) redirect("/admin/products?deleted=1");
  return res;
}

// ── Packages ──────────────────────────────────────────────

export async function savePackageAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "id");
    const productId = str(fd, "productId");
    const name = str(fd, "name");
    if (!name) throw new AdminError("Package name is required.");
    const pricePaisa = money(fd, "price", "Selling price")!;
    if (pricePaisa <= 0) throw new AdminError("Selling price must be more than zero.");
    const compareAtPaisa = money(fd, "compareAt", "Compare-at price", false);
    const costPaisa = money(fd, "cost", "Purchase cost", false) ?? 0;
    const resellerPricePaisa = money(fd, "resellerPrice", "Reseller price", false) ?? null;
    if (resellerPricePaisa !== null && resellerPricePaisa <= 0) throw new AdminError("Reseller price must be more than zero (leave it empty for none).");
    if (resellerPricePaisa !== null && resellerPricePaisa > pricePaisa) throw new AdminError("Reseller price can't be higher than the selling price.");
    const maxPerOrder = optInt(fd, "maxPerOrder") ?? 10;
    if (maxPerOrder < 1 || maxPerOrder > 100) throw new AdminError("Max per order must be 1–100.");
    const trackStock = bool(fd, "trackStock");
    const supplierProvider = optStr(fd, "supplierProvider") || null;
    if (supplierProvider && !(supplierProvider in SUPPLIERS)) throw new AdminError("Unknown delivery service.");
    const supplierProductCode = optStr(fd, "supplierProductCode")?.replace(/\s+/g, "").slice(0, 80) ?? null;
    const product = await db.product.findUniqueOrThrow({ where: { id: productId } });
    // A product already on automatic delivery: this package must carry a valid code for the service it goes to.
    const isActive = bool(fd, "isActive");
    if (product.fulfillmentMode === "AUTOMATIC" && isActive) {
      const service = getSupplier(supplierProvider || product.fulfillmentProvider);
      if (service && !service.normalizeCode(supplierProductCode)) throw new AdminError(`This product is delivered automatically: add a valid ${service.label} product code for this package.`);
    }
    const data = {
      name: name.slice(0, 80),
      description: optStr(fd, "description")?.slice(0, 200) ?? null,
      pricePaisa,
      compareAtPaisa: compareAtPaisa && compareAtPaisa > pricePaisa ? compareAtPaisa : null,
      costPaisa,
      resellerPricePaisa,
      isActive,
      sortOrder: optInt(fd, "sortOrder") ?? 0,
      maxPerOrder,
      // kept as typed: Karauti codes are matched exactly (Botuwa codes are upper-cased when sent)
      supplierProductCode,
      supplierProvider,
    };
    // Small tile picture (optional). Stored before the database write; an old one is removed after.
    const image = file(fd, "image");
    const imageKey = image ? (await storeUploadedImage(image, { visibility: "public", folder: "packages", maxWidth: 256 })).key : undefined;
    const removeImage = bool(fd, "removeImage");
    const imageData = imageKey ? { imageKey } : removeImage ? { imageKey: null } : {};
    if (id) {
      const before = await db.productPackage.findUniqueOrThrow({ where: { id } });
      await db.$transaction(async (tx) => {
        let stockUpdate = {};
        if (!trackStock && before.stock !== null) stockUpdate = { stock: null };
        if (trackStock && before.stock === null) {
          const initial = optInt(fd, "initialStock") ?? 0;
          stockUpdate = { stock: initial };
          await tx.inventoryMovement.create({ data: { packageId: id, change: initial, stockAfter: initial, reason: "MANUAL_ADJUSTMENT", note: "Stock tracking enabled", actorId: user.id } });
        }
        await tx.productPackage.update({ where: { id }, data: { ...data, ...stockUpdate, ...imageData } });
        const serviceChanged = before.supplierProvider !== supplierProvider;
        const priceChanged = before.pricePaisa !== pricePaisa || before.costPaisa !== costPaisa || before.resellerPricePaisa !== resellerPricePaisa;
        const np = (v: number | null) => (v === null ? "none" : String(v / 100));
        await audit({
          actorId: user.id,
          action: priceChanged ? "package.price" : "package.update",
          entityType: "ProductPackage",
          entityId: id,
          summary: `Updated package ${data.name}${priceChanged ? ` — price ${before.pricePaisa / 100}→${pricePaisa / 100}, cost ${before.costPaisa / 100}→${costPaisa / 100}, reseller ${np(before.resellerPricePaisa)}→${np(resellerPricePaisa)}` : ""}${serviceChanged ? ` — service ${before.supplierProvider ?? "product's"}→${supplierProvider ?? "product's"}` : ""}`,
        }, tx);
      });
      if ((imageKey || removeImage) && before.imageKey) await storage.delete(before.imageKey);
      return "Package saved.";
    }
    const stock = trackStock ? optInt(fd, "initialStock") ?? 0 : null;
    const pkg = await db.productPackage.create({ data: { ...data, productId, stock, imageKey: imageKey ?? null } });
    if (stock !== null) await db.inventoryMovement.create({ data: { packageId: pkg.id, change: stock, stockAfter: stock, reason: "RESTOCK", note: "Initial stock", actorId: user.id } });
    await audit({ actorId: user.id, action: "package.create", entityType: "ProductPackage", entityId: pkg.id, summary: `Added package ${pkg.name} at NPR ${pricePaisa / 100}${resellerPricePaisa !== null ? ` (reseller NPR ${resellerPricePaisa / 100})` : ""}` });
    return "Package added.";
  });
}

export async function deletePackageAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "id");
    const pkg = await db.productPackage.findUniqueOrThrow({ where: { id }, include: { _count: { select: { orderItems: true } } } });
    if (pkg._count.orderItems > 0) throw new AdminError("This package has orders. Untick “Active” to hide it instead.");
    await db.productPackage.delete({ where: { id } });
    if (pkg.imageKey) await storage.delete(pkg.imageKey);
    await audit({ actorId: user.id, action: "package.delete", entityType: "ProductPackage", entityId: id, summary: `Deleted package ${pkg.name}` });
    return "Package deleted.";
  });
}

export async function adjustStockAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "packageId");
    const change = optInt(fd, "change");
    if (!change) throw new AdminError("Enter a stock change like 10 or -3.");
    const note = optStr(fd, "note")?.slice(0, 200) ?? null;
    await db.$transaction(async (tx) => {
      const pkg = await tx.productPackage.findUniqueOrThrow({ where: { id } });
      if (pkg.stock === null) throw new AdminError("Stock is not tracked for this package.");
      const res = await tx.productPackage.updateMany({ where: { id, stock: { gte: change < 0 ? -change : 0 } }, data: { stock: { increment: change } } });
      if (res.count === 0) throw new AdminError("Stock can't go below zero.");
      const after = pkg.stock + change;
      await tx.inventoryMovement.create({ data: { packageId: id, change, stockAfter: after, reason: change > 0 ? "RESTOCK" : "MANUAL_ADJUSTMENT", note, actorId: user.id } });
      await audit({ actorId: user.id, action: "inventory.adjust", entityType: "ProductPackage", entityId: id, summary: `Stock ${pkg.name}: ${pkg.stock} → ${after}${note ? ` (${note})` : ""}` }, tx);
    });
    return "Stock updated.";
  });
}

// ── Input fields ──────────────────────────────────────────────

export async function saveFieldAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const id = str(fd, "id");
    const productId = str(fd, "productId");
    const label = str(fd, "label");
    if (!label) throw new AdminError("Field label is required.");
    const type = str(fd, "type");
    if (!["TEXT", "NUMBER", "EMAIL", "PHONE", "SELECT"].includes(type)) throw new AdminError("Choose a field type.");
    const pattern = optStr(fd, "pattern");
    if (pattern) {
      try {
        new RegExp(pattern);
      } catch {
        throw new AdminError("The validation pattern is not a valid regular expression.");
      }
    }
    const options = str(fd, "options").split(/\n|,/).map((o) => o.trim()).filter(Boolean).slice(0, 50);
    if (type === "SELECT" && options.length === 0) throw new AdminError("Add at least one option for a dropdown field.");
    const data = {
      label: label.slice(0, 60),
      key: (slugify(str(fd, "key") || label).replace(/-/g, "_") || "field").slice(0, 40),
      type: type as "TEXT",
      placeholder: optStr(fd, "placeholder")?.slice(0, 80) ?? null,
      helpText: optStr(fd, "helpText")?.slice(0, 300) ?? null,
      isRequired: bool(fd, "isRequired"),
      minLength: optInt(fd, "minLength"),
      maxLength: optInt(fd, "maxLength"),
      pattern: pattern?.slice(0, 200) ?? null,
      patternError: optStr(fd, "patternError")?.slice(0, 120) ?? null,
      options,
      sortOrder: optInt(fd, "sortOrder") ?? 0,
    };
    if (id) await db.productInputField.update({ where: { id }, data });
    else await db.productInputField.create({ data: { ...data, productId } });
    await audit({ actorId: user.id, action: "product.field", entityType: "Product", entityId: productId, summary: `${id ? "Updated" : "Added"} input field ${data.label}` });
    return "Field saved.";
  });
}

export async function deleteFieldAction(_: FormState, fd: FormData) {
  return adminAction(P, async (user) => {
    const f = await db.productInputField.delete({ where: { id: str(fd, "id") } });
    await audit({ actorId: user.id, action: "product.field", entityType: "Product", entityId: f.productId, summary: `Removed input field ${f.label}` });
    return "Field removed.";
  });
}
