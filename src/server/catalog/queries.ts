import "server-only";
import { cache } from "react";
import { db } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { getSupplier } from "../fulfillment/suppliers";

// Customer-facing selects NEVER include costPaisa or supplier codes.
export const publicPackageSelect = {
  id: true,
  name: true,
  description: true,
  pricePaisa: true,
  compareAtPaisa: true,
  stock: true,
  maxPerOrder: true,
  sortOrder: true,
  imageKey: true,
} satisfies Prisma.ProductPackageSelect;

export const publicProductCardSelect = {
  id: true,
  name: true,
  slug: true,
  shortDescription: true,
  imageKey: true,
  accentColor: true,
  isFeatured: true,
  isPopular: true,
  deliveryTimeText: true,
  createdAt: true,
  fulfillmentMode: true,
  fulfillmentProvider: true,
  instantBadge: true,
  dealBadge: true,
  cardLabel: true,
  category: { select: { name: true, slug: true } },
  packages: {
    where: { isActive: true },
    select: { pricePaisa: true, compareAtPaisa: true, stock: true },
    orderBy: { pricePaisa: "asc" },
  },
} satisfies Prisma.ProductSelect;

type ProductCardRow = Prisma.ProductGetPayload<{ select: typeof publicProductCardSelect }>;
/** `instant`: delivered automatically through a service that is set up on this server (shown as an INSTANT badge). */
export type ProductCardData = Omit<ProductCardRow, "fulfillmentMode" | "fulfillmentProvider" | "instantBadge" | "dealBadge"> & { instant: boolean; deal: boolean };

/** Badges: staff can force each one on or off per product; "auto" lets the store decide. */
function toCard({ fulfillmentMode, fulfillmentProvider, instantBadge, dealBadge, ...p }: ProductCardRow): ProductCardData {
  const autoInstant = fulfillmentMode === "AUTOMATIC" && !!getSupplier(fulfillmentProvider)?.configured();
  const autoDeal = p.packages.some((k) => k.compareAtPaisa !== null && k.compareAtPaisa > k.pricePaisa);
  return {
    ...p,
    instant: instantBadge === "show" ? true : instantBadge === "hide" ? false : autoInstant,
    deal: dealBadge === "show" ? true : dealBadge === "hide" ? false : autoDeal,
  };
}

const visibleProduct = { status: "ACTIVE", category: { isActive: true } } satisfies Prisma.ProductWhereInput;

export async function listProducts(opts: {
  q?: string;
  category?: string;
  sort?: "popular" | "newest" | "price_asc" | "price_desc" | "name";
  featured?: boolean;
  popular?: boolean;
  take?: number;
} = {}) {
  const where: Prisma.ProductWhereInput = { ...visibleProduct };
  if (opts.category) where.category = { slug: opts.category, isActive: true };
  if (opts.featured) where.isFeatured = true;
  if (opts.popular) where.isPopular = true;
  if (opts.q) {
    const q = opts.q.slice(0, 80);
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { shortDescription: { contains: q, mode: "insensitive" } },
      { category: { name: { contains: q, mode: "insensitive" } } },
      { packages: { some: { name: { contains: q, mode: "insensitive" }, isActive: true } } },
    ];
  }
  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    opts.sort === "newest"
      ? [{ createdAt: "desc" }]
      : opts.sort === "name"
        ? [{ name: "asc" }]
        : [{ isPopular: "desc" }, { sortOrder: "asc" }, { name: "asc" }];
  const products = (await db.product.findMany({ where, orderBy, take: opts.take, select: publicProductCardSelect })).map(toCard);
  if (opts.sort === "price_asc" || opts.sort === "price_desc") {
    const min = (p: ProductCardData) => p.packages[0]?.pricePaisa ?? Number.MAX_SAFE_INTEGER;
    products.sort((a, b) => (opts.sort === "price_asc" ? min(a) - min(b) : min(b) - min(a)));
  }
  return products;
}

export async function listCategories() {
  return db.category.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: { where: { status: "ACTIVE" } } } } },
  });
}

// cache(): the page and its generateMetadata share one query per request.
export const getProductBySlug = cache(async (slug: string) => {
  return db.product.findFirst({
    where: { slug, ...visibleProduct },
    select: {
      id: true,
      name: true,
      slug: true,
      shortDescription: true,
      description: true,
      imageKey: true,
      accentColor: true,
      instructions: true,
      deliveryTimeText: true,
      nameCheck: true,
      fulfillmentMode: true,
      category: { select: { name: true, slug: true } },
      packages: { where: { isActive: true }, select: publicPackageSelect, orderBy: [{ sortOrder: "asc" }, { pricePaisa: "asc" }] },
      inputFields: { orderBy: { sortOrder: "asc" } },
    },
  });
});
export type ProductDetail = NonNullable<Awaited<ReturnType<typeof getProductBySlug>>>;
