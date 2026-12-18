import "server-only";
import { db, type Tx } from "../db";
import { validateFieldValues, type FieldValue } from "@/domain/input-fields";
import { computeTotals, evaluateCoupon, unitPriceFor } from "@/domain/pricing";

export type CartLineInput = { packageId: string; quantity: number; fields: Record<string, string> };

export type QuotedLine = {
  packageId: string;
  productId: string;
  productName: string;
  productSlug: string;
  imageKey: string | null;
  accentColor: string | null;
  packageName: string;
  unitPricePaisa: number;
  unitCostPaisa: number;
  quantity: number;
  lineTotalPaisa: number;
  fieldValues: FieldValue[];
  fulfillmentMode: "MANUAL" | "AUTOMATIC";
  stock: number | null;
  /** priced at the reseller price */
  isResellerPrice: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
};

export type Quote = {
  lines: QuotedLine[];
  subtotalPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  coupon: { id: string; code: string } | null;
  couponError?: string;
  valid: boolean;
};

/**
 * Prices a cart from CURRENT database prices. Browser-submitted prices are never read.
 * Used both for the cart preview and inside the checkout transaction. `reseller` must come from the
 * database (the signed-in user's account), never from the request.
 */
export async function quoteCart(
  lines: CartLineInput[],
  opts: { couponCode?: string | null; customerEmail?: string | null; tx?: Tx; reseller?: boolean } = {},
): Promise<Quote> {
  const client = opts.tx ?? db;
  const ids = [...new Set(lines.map((l) => l.packageId))];
  const packages = await client.productPackage.findMany({
    where: { id: { in: ids } },
    include: { product: { include: { inputFields: { orderBy: { sortOrder: "asc" } }, category: true } } },
  });
  const byId = new Map(packages.map((p) => [p.id, p]));

  const quoted: QuotedLine[] = [];
  for (const line of lines) {
    const pkg = byId.get(line.packageId);
    if (!pkg) {
      quoted.push(emptyLine(line, "This package is no longer available."));
      continue;
    }
    const product = pkg.product;
    const price = unitPriceFor(pkg, !!opts.reseller);
    const base: QuotedLine = {
      packageId: pkg.id,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      imageKey: product.imageKey,
      accentColor: product.accentColor,
      packageName: pkg.name,
      unitPricePaisa: price.pricePaisa,
      unitCostPaisa: pkg.costPaisa,
      quantity: line.quantity,
      lineTotalPaisa: price.pricePaisa * line.quantity,
      fieldValues: [],
      fulfillmentMode: product.fulfillmentMode,
      stock: pkg.stock,
      isResellerPrice: price.isResellerPrice,
    };
    if (product.status !== "ACTIVE" || !pkg.isActive || !product.category.isActive) {
      base.error = "This item is currently unavailable.";
    } else if (product.isOutOfStock) {
      base.error = "Out of stock.";
    } else if (line.quantity > pkg.maxPerOrder) {
      base.error = `You can order at most ${pkg.maxPerOrder} of this package at once.`;
    } else if (pkg.stock !== null && pkg.stock < line.quantity) {
      base.error = pkg.stock === 0 ? "Out of stock." : `Only ${pkg.stock} left in stock.`;
    }
    const fields = validateFieldValues(product.inputFields, line.fields ?? {});
    if (fields.ok) base.fieldValues = fields.values;
    else {
      base.fieldErrors = fields.errors;
      base.error ??= "Please complete the required game details.";
    }
    quoted.push(base);
  }

  const totals = computeTotals(quoted);
  let coupon: Quote["coupon"] = null;
  let couponError: string | undefined;
  let discount = 0;
  const code = opts.couponCode?.trim().toUpperCase();
  if (code && opts.reseller) {
    couponError = "Coupons can't be used with reseller prices.";
  } else if (code) {
    const c = await client.coupon.findUnique({ where: { code } });
    if (!c) couponError = "Coupon code not found.";
    else {
      const uses = opts.customerEmail
        ? await client.order.count({
            where: { couponId: c.id, customerEmail: opts.customerEmail, status: { notIn: ["CANCELLED", "REJECTED"] } },
          })
        : 0;
      const res = evaluateCoupon(c, totals.subtotalPaisa, uses);
      if (res.ok) {
        coupon = { id: c.id, code: c.code };
        discount = res.discountPaisa;
      } else couponError = res.reason;
    }
  }
  const final = computeTotals(quoted, discount);
  return {
    lines: quoted,
    ...final,
    coupon,
    couponError,
    valid: quoted.length > 0 && quoted.every((l) => !l.error),
  };
}

function emptyLine(line: CartLineInput, error: string): QuotedLine {
  return {
    packageId: line.packageId,
    productId: "",
    productName: "Unavailable item",
    productSlug: "",
    imageKey: null,
    accentColor: null,
    packageName: "",
    unitPricePaisa: 0,
    unitCostPaisa: 0,
    quantity: line.quantity,
    lineTotalPaisa: 0,
    fieldValues: [],
    fulfillmentMode: "MANUAL",
    stock: null,
    isResellerPrice: false,
    error,
  };
}

/** Strip admin-only data before sending a quote to the browser. */
export function publicQuote(q: Quote) {
  return {
    ...q,
    coupon: q.coupon ? { code: q.coupon.code } : null,
    lines: q.lines.map(({ unitCostPaisa: _c, fulfillmentMode: _f, productId: _p, ...rest }) => rest),
  };
}
export type PublicQuote = ReturnType<typeof publicQuote>;
