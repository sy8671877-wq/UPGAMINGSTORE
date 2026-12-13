import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));
import { toCsv, parseRange } from "@/server/reports/service";

describe("reports helpers", () => {
  it("escapes CSV and neutralises formula injection", () => {
    expect(toCsv(["a", "b"], [["=HYPERLINK(1)", 'x,"y"']])).toBe(`a,b\r\n'=HYPERLINK(1),"x,""y"""\r\n`);
    expect(toCsv(["n"], [[-500]])).toBe("n\r\n-500\r\n");
  });
  it("parses Nepal-time date ranges", () => {
    const r = parseRange("2026-12-01", "2026-12-01");
    expect(r.from.toISOString()).toBe("2026-11-30T18:15:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-01T18:15:00.000Z");
  });
});
