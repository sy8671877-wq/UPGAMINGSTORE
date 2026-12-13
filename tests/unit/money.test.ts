import { describe, expect, it } from "vitest";
import { formatNpr, nprToPaisa, paisaToNprString, percentOf } from "@/lib/money";

describe("money", () => {
  it("converts NPR strings to integer paisa without float errors", () => {
    expect(nprToPaisa("0.1")).toBe(10);
    expect(nprToPaisa("19.99")).toBe(1999);
    expect(nprToPaisa("1,299")).toBe(129900);
    expect(nprToPaisa(279)).toBe(27900);
    expect(() => nprToPaisa("1.999")).toThrow();
    expect(() => nprToPaisa("-5")).toThrow();
    expect(() => nprToPaisa("abc")).toThrow();
  });
  it("formats paisa as NPR with Indian grouping", () => {
    expect(formatNpr(129900)).toBe("NPR 1,299");
    expect(formatNpr(12345678)).toBe("NPR 1,23,456.78");
    expect(formatNpr(-500)).toBe("-NPR 5");
    expect(paisaToNprString(1999)).toBe("19.99");
  });
  it("rounds percentages down", () => {
    expect(percentOf(999, 10)).toBe(99);
  });
});
