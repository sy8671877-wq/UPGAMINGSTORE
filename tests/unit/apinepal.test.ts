import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { verifyApiNepalSignature, parsePayment, getApiNepalConfig } = await import("@/server/payments/apinepal");

const secret = "whsec_test_secret";
const body = JSON.stringify({ event: "payment.succeeded", data: { id: "GPY7KQ2M4X8N", amount_paisa: 48450 } });
const now = 1_800_000_000;
const sign = (t: number, b = body, s = secret) => createHmac("sha256", s).update(`${t}.${b}`).digest("hex");

describe("APINepal webhook signature", () => {
  it("accepts a valid signature", () => {
    expect(verifyApiNepalSignature(body, `t=${now},v1=${sign(now)}`, secret, now)).toBe(true);
  });
  it("accepts one valid signature among several (secret rotation)", () => {
    expect(verifyApiNepalSignature(body, `t=${now},v1=${"0".repeat(64)},v1=${sign(now)}`, secret, now)).toBe(true);
  });
  it("rejects a tampered body", () => {
    expect(verifyApiNepalSignature(body.replace("48450", "100"), `t=${now},v1=${sign(now)}`, secret, now)).toBe(false);
  });
  it("rejects the wrong secret", () => {
    expect(verifyApiNepalSignature(body, `t=${now},v1=${sign(now, body, "whsec_other")}`, secret, now)).toBe(false);
  });
  it("rejects old or future timestamps (replay protection)", () => {
    expect(verifyApiNepalSignature(body, `t=${now - 301},v1=${sign(now - 301)}`, secret, now)).toBe(false);
    expect(verifyApiNepalSignature(body, `t=${now + 301},v1=${sign(now + 301)}`, secret, now)).toBe(false);
  });
  it("rejects missing or malformed headers", () => {
    for (const h of [null, "", "v1=abc", `t=${now}`, `t=abc,v1=${sign(now)}`, "garbage"]) {
      expect(verifyApiNepalSignature(body, h, secret, now)).toBe(false);
    }
  });
});

describe("APINepal payment parsing", () => {
  it("prefers integer amount_paisa", () => {
    expect(parsePayment({ id: "A1B2C3", status: "succeeded", amount: 484.5, amount_paisa: 48450 }).amountPaisa).toBe(48450);
  });
  it("converts decimal NPR without float drift", () => {
    expect(parsePayment({ id: "A1B2C3", status: "pending", amount: 1499.5 }).amountPaisa).toBe(149950);
    expect(parsePayment({ id: "A1B2C3", status: "pending", amount: 0.1 + 0.2 }).amountPaisa).toBe(30);
  });
  it("treats unknown statuses as pending (never as paid)", () => {
    expect(parsePayment({ id: "A1B2C3", status: "completed", amount: 10 }).status).toBe("pending");
  });
  it("rejects responses without id or amount", () => {
    expect(() => parsePayment({ status: "succeeded", amount: 10 })).toThrow();
    expect(() => parsePayment({ id: "A1B2C3", status: "succeeded" })).toThrow();
  });
});

describe("APINepal configuration safety", () => {
  function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    Object.assign(process.env, vars);
    for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
    try { fn(); } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  }
  it("is disabled without a secret key, or with a public pk_ key", () => {
    withEnv({ APINEPAL_SECRET_KEY: undefined }, () => expect(getApiNepalConfig()).toBeNull());
    withEnv({ APINEPAL_SECRET_KEY: "pk_live_abc" }, () => expect(getApiNepalConfig()).toBeNull());
  });
  it("refuses TEST keys on a production server unless explicitly allowed", () => {
    withEnv({ APINEPAL_SECRET_KEY: "sk_test_abc", NODE_ENV: "production", APINEPAL_ALLOW_TEST_MODE: undefined }, () => expect(getApiNepalConfig()).toBeNull());
    withEnv({ APINEPAL_SECRET_KEY: "sk_test_abc", NODE_ENV: "production", APINEPAL_ALLOW_TEST_MODE: "true" }, () => expect(getApiNepalConfig()?.mode).toBe("test"));
    withEnv({ APINEPAL_SECRET_KEY: "sk_live_abc", NODE_ENV: "production" }, () => expect(getApiNepalConfig()?.mode).toBe("live"));
  });
});
