import { describe, expect, it } from "vitest";
import { computeTotals, evaluateCoupon, type CouponRule } from "@/domain/pricing";

const base: CouponRule = {
  code: "X", type: "PERCENT", value: 10, minOrderPaisa: 0, maxDiscountPaisa: null, usageLimit: null,
  perCustomerLimit: null, usedCount: 0, startsAt: null, endsAt: null, isActive: true,
};

describe("coupons", () => {
  it("applies percent discounts with caps", () => {
    expect(evaluateCoupon(base, 100000)).toEqual({ ok: true, discountPaisa: 10000 });
    expect(evaluateCoupon({ ...base, maxDiscountPaisa: 5000 }, 100000)).toEqual({ ok: true, discountPaisa: 5000 });
  });
  it("never discounts more than the subtotal", () => {
    expect(evaluateCoupon({ ...base, type: "FIXED", value: 999999 }, 5000)).toEqual({ ok: true, discountPaisa: 5000 });
  });
  it("enforces limits, dates and minimums", () => {
    expect(evaluateCoupon({ ...base, isActive: false }, 1000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, usageLimit: 5, usedCount: 5 }, 1000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, perCustomerLimit: 1 }, 1000, 1).ok).toBe(false);
    expect(evaluateCoupon({ ...base, minOrderPaisa: 50000 }, 1000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, endsAt: new Date("2020-01-01") }, 1000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, startsAt: new Date("2999-01-01") }, 1000).ok).toBe(false);
  });
  it("computes totals", () => {
    expect(computeTotals([{ unitPricePaisa: 27900, quantity: 2 }, { unitPricePaisa: 100, quantity: 1 }], 1000)).toEqual({
      subtotalPaisa: 55900, discountPaisa: 1000, totalPaisa: 54900,
    });
  });
});
