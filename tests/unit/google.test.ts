import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { checkGoogleClaims, decodeState, encodeState, GoogleSignInError, newGoogleState } = await import("@/server/auth/google");

const now = 1_800_000_000_000;
const base = {
  iss: "https://accounts.google.com",
  aud: "client-123",
  exp: now / 1000 + 600,
  nonce: "nonce-abc",
  sub: "1094",
  email: "Sita@Example.com",
  email_verified: true,
  name: "Sita Sharma",
};
const check = (p: Record<string, unknown>) => checkGoogleClaims(p, { clientId: "client-123", nonce: "nonce-abc", now });
const code = (p: Record<string, unknown>) => {
  try {
    check(p);
  } catch (e) {
    return e instanceof GoogleSignInError ? e.code : "other";
  }
  return "ok";
};

describe("Google ID token claims", () => {
  it("accepts a valid token and normalises the email", () => {
    expect(check(base)).toEqual({ sub: "1094", email: "sita@example.com", name: "Sita Sharma" });
  });
  it("rejects another app's token, wrong issuer, wrong nonce or an expired token", () => {
    expect(code({ ...base, aud: "someone-else" })).toBe("failed");
    expect(code({ ...base, iss: "https://evil.example" })).toBe("failed");
    expect(code({ ...base, nonce: "replayed" })).toBe("failed");
    expect(code({ ...base, exp: now / 1000 - 3600 })).toBe("failed");
  });
  it("rejects an email Google has not verified", () => {
    expect(code({ ...base, email_verified: false })).toBe("unverified");
    expect(code({ ...base, email: undefined })).toBe("unverified");
  });
  it("falls back to the email name when Google sends no name, and strips markup", () => {
    expect(check({ ...base, name: undefined, given_name: undefined }).name).toBe("sita");
    expect(check({ ...base, name: "<b>Ram</b>" }).name).toBe("bRam/b");
  });
});

describe("sign-in state cookie", () => {
  it("round-trips and rejects junk", () => {
    const s = newGoogleState("/products/free-fire");
    expect(decodeState(encodeState(s))).toEqual(s);
    expect(decodeState("not-base64-json")).toBeNull();
    expect(decodeState(undefined)).toBeNull();
  });
});
