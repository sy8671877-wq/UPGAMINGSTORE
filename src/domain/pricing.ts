import { percentOf } from "@/lib/money";

export type CouponRule = {
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  minOrderPaisa: number;
  maxDiscountPaisa: number | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
};

export type CouponCheck = { ok: true; discountPaisa: number } | { ok: false; reason: string };

/** Pure coupon evaluation. `customerUses` = how many orders this email already placed with the coupon. */
export function evaluateCoupon(coupon: CouponRule, subtotalPaisa: number, customerUses = 0, now = new Date()): CouponCheck {
  if (!coupon.isActive) return { ok: false, reason: "This coupon is not active." };
  if (coupon.startsAt && now < coupon.startsAt) return { ok: false, reason: "This coupon is not valid yet." };
  if (coupon.endsAt && now > coupon.endsAt) return { ok: false, reason: "This coupon has expired." };
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)
    return { ok: false, reason: "This coupon has reached its usage limit." };
  if (coupon.perCustomerLimit !== null && customerUses >= coupon.perCustomerLimit)
    return { ok: false, reason: "You have already used this coupon." };
  if (subtotalPaisa < coupon.minOrderPaisa)
    return { ok: false, reason: `This coupon needs a minimum order of NPR ${(coupon.minOrderPaisa / 100).toLocaleString("en-IN")}.` };

  let discount = coupon.type === "PERCENT" ? percentOf(subtotalPaisa, Math.min(100, Math.max(0, coupon.value))) : coupon.value;
  if (coupon.maxDiscountPaisa !== null) discount = Math.min(discount, coupon.maxDiscountPaisa);
  discount = Math.max(0, Math.min(discount, subtotalPaisa));
  return { ok: true, discountPaisa: discount };
}

export type PricedLine = { unitPricePaisa: number; quantity: number };

export function computeTotals(lines: PricedLine[], discountPaisa = 0) {
  const subtotalPaisa = lines.reduce((sum, l) => sum + l.unitPricePaisa * l.quantity, 0);
  const discount = Math.max(0, Math.min(discountPaisa, subtotalPaisa));
  return { subtotalPaisa, discountPaisa: discount, totalPaisa: subtotalPaisa - discount };
}

/** Price one unit for this buyer: approved resellers pay the package's reseller price where one is set. */
export function unitPriceFor(pkg: { pricePaisa: number; resellerPricePaisa: number | null }, reseller: boolean): { pricePaisa: number; isResellerPrice: boolean } {
  if (reseller && pkg.resellerPricePaisa !== null && pkg.resellerPricePaisa > 0) return { pricePaisa: pkg.resellerPricePaisa, isResellerPrice: true };
  return { pricePaisa: pkg.pricePaisa, isResellerPrice: false };
}
