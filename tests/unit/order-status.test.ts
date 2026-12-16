import { describe, expect, it } from "vitest";
import { canTransition } from "@/domain/order-status";
import { generateOrderNumber, ORDER_NUMBER_PATTERN } from "@/domain/order-number";

describe("order status machine", () => {
  it("allows the happy path", () => {
    expect(canTransition("PENDING_PAYMENT", "PENDING_VERIFICATION")).toBe(true);
    expect(canTransition("PENDING_VERIFICATION", "PAID")).toBe(true);
    expect(canTransition("PAID", "PROCESSING")).toBe(true);
    expect(canTransition("PROCESSING", "COMPLETED")).toBe(true);
  });
  it("blocks skipping payment verification", () => {
    expect(canTransition("PENDING_PAYMENT", "PAID")).toBe(false);
    expect(canTransition("PENDING_PAYMENT", "COMPLETED")).toBe(false);
    expect(canTransition("PENDING_VERIFICATION", "COMPLETED")).toBe(false);
  });
  it("treats cancelled/refunded as terminal", () => {
    expect(canTransition("CANCELLED", "PAID")).toBe(false);
    expect(canTransition("REFUNDED", "COMPLETED")).toBe(false);
    expect(canTransition("COMPLETED", "REFUNDED")).toBe(false); // delivered orders are final
  });
  it("generates well-formed order numbers", () => {
    const n = generateOrderNumber(new Date("2026-12-13T20:00:00Z"));
    expect(n).toMatch(ORDER_NUMBER_PATTERN);
    expect(n.startsWith("UPG-261214-")).toBe(true); // 20:00 UTC is next day in Nepal
  });
});
