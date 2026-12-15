import "dotenv/config";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

// Google sign-in → Buy now → confirm popup (no contact form) → Pay Now → QR in the popup →
// payment confirmed by the gateway → processing → order page.
const MOCK = "http://localhost:3999";
let wasActive = false;

async function setOnlineMethod(active: boolean) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const r = await c.query('SELECT "isActive" FROM "PaymentMethod" WHERE code = $1', ["apinepal"]);
  await c.query('UPDATE "PaymentMethod" SET "isActive" = $1 WHERE code = $2', [active, "apinepal"]);
  await c.end();
  return r.rows[0]?.isActive as boolean;
}

test.beforeAll(async () => { wasActive = await setOnlineMethod(true); });
test.afterAll(async () => { await setOnlineMethod(wasActive); });

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("signed-out Buy now asks to sign in; Google sign-in returns to the product", async ({ page }) => {
  await page.goto("/products/free-fire-diamonds");
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "987654321");
  await page.getByRole("button", { name: "Buy now" }).click();
  await page.waitForURL(/\/login\?next=%2Fproducts%2Ffree-fire-diamonds/);
  await page.getByRole("link", { name: /Continue with Google/ }).click();
  await page.waitForURL("**/products/free-fire-diamonds");
  // Signed in: the header no longer offers Sign in, and the order goes through the popup.
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "987654321");
  await page.getByRole("button", { name: "Buy now" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Confirm your order" })).toBeVisible();
  await expect(dialog.getByText("987654321")).toBeVisible();
  await expect(dialog.getByText("NPR 140").first()).toBeVisible();
  await expect(page.locator("#customerEmail")).toHaveCount(0);
  await page.screenshot({ path: "screenshots/mobile-buy-confirm.png" });

  await dialog.getByRole("radio", { name: /Pay online/ }).click();
  await dialog.getByRole("button", { name: "Pay Now →" }).click();
  await expect(dialog.getByRole("heading", { name: "Scan to pay NPR 140" })).toBeVisible();
  await expect(dialog.getByAltText(/QR/)).toBeVisible();
  await expect(dialog.getByText("Waiting for your payment…")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /nBank by Nabil/ })).toHaveAttribute("href", "https://apinepal.com/api/pay/open/nabil");
  await page.screenshot({ path: "screenshots/mobile-buy-qr.png" });

  // The gateway reports the payment as paid; the popup notices on its own.
  const paid = await (await fetch(`${MOCK}/__test/pay-latest`, { method: "POST" })).json();
  expect(paid.ok).toBe(true);
  await expect(dialog.getByRole("heading", { name: "Payment received!" })).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "screenshots/mobile-buy-processing.png" });
  await page.waitForURL(/\/orders\/UPG-/);
  await expect(page.getByText("Sita Gamer").or(page.getByText(/Paid|Processing|Delivering/)).first()).toBeVisible();
});

test("Google sign-in refuses a cancelled or tampered callback", async ({ page }) => {
  await page.goto("/api/auth/google/callback?error=access_denied");
  await page.waitForURL(/\/login\?error=google_cancelled/);
  await expect(page.getByText(/cancel/i).first()).toBeVisible();
  await page.goto("/api/auth/google/callback?code=x&state=forged");
  await page.waitForURL(/\/login\?error=google_/);
});
