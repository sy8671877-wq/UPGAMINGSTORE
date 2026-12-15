import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { verifyBotuwaSignature, parseBotuwaOrder, parseNameCheck, getBotuwaConfig } = await import("@/server/fulfillment/botuwa");
const { extractPlayer } = await import("@/server/fulfillment/auto-delivery");

describe("Botuwa webhook signature", () => {
  const body = JSON.stringify({ event: "order.succeeded", data: { id: "cm1" } });
  const now = 1_800_000_000;
  const sign = (t: number, s = "whsec_x") => `t=${t},v1=${createHmac("sha256", s).update(`${t}.${body}`).digest("hex")}`;
  it("accepts a valid signature and rejects wrong secret, old timestamps and tampering", () => {
    expect(verifyBotuwaSignature(body, sign(now), "whsec_x", now)).toBe(true);
    expect(verifyBotuwaSignature(body, sign(now, "whsec_y"), "whsec_x", now)).toBe(false);
    expect(verifyBotuwaSignature(body, sign(now - 301), "whsec_x", now)).toBe(false);
    expect(verifyBotuwaSignature(body + " ", sign(now), "whsec_x", now)).toBe(false);
    expect(verifyBotuwaSignature(body, null, "whsec_x", now)).toBe(false);
  });
});

describe("parseBotuwaOrder", () => {
  it("reads the documented fields", () => {
    const o = parseBotuwaOrder({ id: "cm4x", number: "MK1", status: "success", product: { code: "UPFF115" }, player_id: "984565817", player_name: "EverestKing817", external_ref: "shop-1042", fee: "2.00", cost: "80.00", cost_currency: "UP", transaction_no: "UP176", error: null });
    expect(o).toMatchObject({ id: "cm4x", status: "success", productCode: "UPFF115", playerName: "EverestKing817", externalRef: "shop-1042", transactionNo: "UP176", error: null });
  });
  it("treats unknown statuses as still processing (never as delivered or failed)", () => {
    expect(parseBotuwaOrder({ id: "cm", status: "something_new" }).status).toBe("processing");
  });
  it("refuses a response without an id", () => {
    expect(() => parseBotuwaOrder({ status: "success" })).toThrow();
  });
});

describe("extractPlayer", () => {
  const f = (o: Record<string, string>) => Object.entries(o).map(([key, value]) => ({ key, label: key, value }));
  it("reads player and zone IDs", () => {
    expect(extractPlayer(f({ player_id: " 12345678 " }))).toEqual({ playerId: "12345678", zoneId: null });
    expect(extractPlayer(f({ player_id: "12345678", zone_id: "2001" }))).toEqual({ playerId: "12345678", zoneId: "2001" });
    expect(extractPlayer(f({ player_id: "12345678 (2001)" }))).toEqual({ playerId: "12345678", zoneId: "2001" });
  });
  it("rejects IDs Botuwa would refuse", () => {
    expect(extractPlayer(f({ player_id: "1234" }))).toHaveProperty("error");
    expect(extractPlayer(f({ player_id: "abc12345" }))).toHaveProperty("error");
    expect(extractPlayer(f({ player_id: "12345678", zone_id: "1234567" }))).toHaveProperty("error");
  });
});

describe("config and name check spec", () => {
  it("needs an mk_ secret key", () => {
    process.env.BOTUWA_API_KEY = "sk_live_wrong";
    expect(getBotuwaConfig()).toBeNull();
    process.env.BOTUWA_API_KEY = "mk_live_abc";
    expect(getBotuwaConfig()).toMatchObject({ apiKey: "mk_live_abc", baseUrl: "https://botuwa.com/api/v1" });
    delete process.env.BOTUWA_API_KEY;
  });
  it("parses only known name-check formats", () => {
    expect(parseNameCheck("botuwa:game:free-fire")).toEqual({ kind: "game", key: "free-fire" });
    expect(parseNameCheck("botuwa:product:mlbb")).toEqual({ kind: "product", key: "mlbb" });
    expect(parseNameCheck("evil:game:x")).toBeNull();
    expect(parseNameCheck(null)).toBeNull();
  });
});
