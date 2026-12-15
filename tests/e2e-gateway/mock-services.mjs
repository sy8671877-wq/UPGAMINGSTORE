// Local stand-ins for Google sign-in and APINepal, used only by the gateway end-to-end tests
// (playwright.gateway.config.ts). Never used by the app outside tests.
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 3999);
const KEY = "sk_test_e2e_gateway";
// A 1x1 PNG stands in for the Fonepay QR.
const QR_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const codes = new Map(); // code -> { nonce, clientId }
const payments = new Map(); // id -> payment
const idem = new Map();
let seq = 0;
const GOOGLE_EMAIL = `sita.${Date.now().toString(36)}@example.com`;

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const view = (p) => ({
  ...p, amount: p.amount_paisa / 100, checkout_url: `https://apinepal.com/checkout/cs_${p.id}`,
  paid_at: p.status === "succeeded" ? new Date().toISOString() : null,
  ...(p.qr ? { qr_string: "", qr_png_base64: QR_PNG, bank_apps: { apps: [
    { id: "nabil", app_name: "nBank by Nabil", open_url: "https://apinepal.com/api/pay/open/nabil" },
    { id: "nic", app_name: "NIC Asia Mobank", open_url: "https://apinepal.com/api/pay/open/nic" },
  ] } } : {}),
});
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const json = (res, status, data) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  // ── Google ──
  if (url.pathname === "/google/authorize") {
    const code = `code_${++seq}`;
    codes.set(code, { nonce: url.searchParams.get("nonce"), clientId: url.searchParams.get("client_id") });
    const back = new URL(url.searchParams.get("redirect_uri"));
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state"));
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (url.pathname === "/google/token" && req.method === "POST") {
    const form = new URLSearchParams(await body(req));
    const c = codes.get(form.get("code"));
    if (!c || !form.get("code_verifier")) return json(res, 400, { error: "invalid_grant" });
    codes.delete(form.get("code"));
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: "https://accounts.google.com", aud: c.clientId, sub: "g-e2e-1", email: GOOGLE_EMAIL, email_verified: true, name: "Sita Gamer", nonce: c.nonce, iat: now, exp: now + 600 };
    return json(res, 200, { id_token: `${b64url({ alg: "none" })}.${b64url(claims)}.sig`, access_token: "x" });
  }
  // ── Botuwa player-name lookup: only 987654321 and 555666777 are real players ──
  if (url.pathname === "/botuwa/api/v1/nickname" && req.method === "POST") {
    if (req.headers.authorization !== "Bearer mk_test_e2e_gateway") return json(res, 401, { error: { code: "INVALID_API_KEY", message: "bad key" } });
    const b = JSON.parse(await body(req));
    const names = { "987654321": "Sita Gamer", "555666777": "Wallet Hero" };
    const id = b.player_id ?? b.user_id;
    return json(res, 200, names[id] ? { ok: true, player_name: names[id] } : { ok: false, player_name: null, error: "Invalid player ID.", code: "INVALID_PLAYER_ID" });
  }
  // ── APINepal ──
  if (url.pathname === "/__test/pay-latest" && req.method === "POST") {
    const last = [...payments.values()].reverse().find((p) => p.status === "pending");
    if (!last) return json(res, 404, { ok: false });
    last.status = "succeeded";
    return json(res, 200, { ok: true, id: last.id });
  }
  if (req.headers.authorization !== `Bearer ${KEY}`) return json(res, 401, { success: false, code: "invalid_key", message: "bad key" });
  if (req.method === "POST" && (url.pathname === "/v2/payments" || url.pathname === "/v2/qr/fonepay")) {
    const b = JSON.parse(await body(req));
    const key = req.headers["idempotency-key"] ?? "";
    let id = idem.get(key);
    if (!id) {
      id = `PAYE2E${Date.now().toString(36).toUpperCase()}${++seq}`;
      idem.set(key, id);
      payments.set(id, { id, status: "pending", identifier: b.identifier, amount_paisa: Math.round(b.amount * 100), currency: "NPR", qr: url.pathname === "/v2/qr/fonepay" });
    }
    return json(res, 200, { success: true, data: view(payments.get(id)) });
  }
  const m = url.pathname.match(/^\/v2\/payments\/([A-Za-z0-9]+)$/);
  if (m && req.method === "GET") {
    const p = payments.get(m[1]);
    return p ? json(res, 200, { success: true, data: view(p) }) : json(res, 404, { success: false, code: "not_found", message: "nope" });
  }
  if (url.pathname === "/health") return json(res, 200, { ok: true });
  json(res, 404, { success: false, code: "unexpected" });
}).listen(PORT, () => console.log(`mock services on ${PORT}`));
