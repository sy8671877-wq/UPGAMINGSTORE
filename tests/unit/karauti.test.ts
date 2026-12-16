import { createHash, createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { signKarautiRequest, parseKarautiOrder, verifyKarautiSignature, KarautiError } = await import("@/server/fulfillment/karauti");

describe("Karauti request signing", () => {
  it("matches the worked example on Karauti's Authentication page", () => {
    const body = '{"merchant_id":"M2608SAMPL","order_id":"ORD-1001","sku":"UNIFF25","user_id":"1234567890"}';
    expect(createHash("sha256").update(body).digest("hex")).toBe("fd748ad1a78766bbc9fbd36b46868c0bf92d5332d109e003a2ed9ea6fd6c0fcc");
    expect(
      signKarautiRequest({ secretKey: "sk_test_example", merchantId: "M2608SAMPL", timestamp: "1786686400", nonce: "9f2b41c7d0e8a35b", method: "POST", path: "/api/v1/transaction", body }),
    ).toBe("5e791e95925993f0480c30956aa77a5cf1462cd822901ec6880b0d8d93dcb473");
  });
});

describe("parseKarautiOrder", () => {
  const base = { order_id: "UPG-1-1-1", trx_id: "K1", failure_code: null, message: "ok", sku: "UNIFF25", target: "123456789", nickname: "Rafi", sn: "SN1", fee: 2, balance: 4976 };
  it("reads a delivered order", () => {
    const o = parseKarautiOrder({ ...base, status: 1 });
    expect(o).toMatchObject({ orderId: "UPG-1-1-1", trxId: "K1", status: 1, nickname: "Rafi", sn: "SN1", fee: "2" });
  });
  it("treats an unknown status as still processing, never as delivered or failed", () => {
    expect(parseKarautiOrder({ ...base, status: 99 }).status).toBe(0);
    expect(parseKarautiOrder({ ...base, status: "1" }).status).toBe(1);
  });
  it("rejects a response without order_id as an unknown outcome", () => {
    try {
      parseKarautiOrder({ status: 1 });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(KarautiError);
      expect((err as InstanceType<typeof KarautiError>).retryable).toBe(true);
    }
  });
});

describe("Karauti webhook signature", () => {
  const secret = "whsec_test";
  const raw = '{"event":"order.updated","data":{"order_id":"UPG-1-1-1","status":1}}';
  const sign = (t: number, body = raw) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
  it("accepts a fresh, correct signature", () => {
    expect(verifyKarautiSignature(raw, sign(1000), secret, 1000)).toBe(true);
  });
  it("rejects a changed body, a wrong secret and an old timestamp", () => {
    expect(verifyKarautiSignature(raw.replace("1}", "2}"), sign(1000), secret, 1000)).toBe(false);
    expect(verifyKarautiSignature(raw, sign(1000), "whsec_other", 1000)).toBe(false);
    expect(verifyKarautiSignature(raw, sign(1000), secret, 1000 + 301)).toBe(false);
  });
});
