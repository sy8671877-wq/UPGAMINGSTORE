import "dotenv/config";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

// Google sign-in → Buy now → confirm popup (no contact form) → Pay Now → QR in the popup →
// payment confirmed by the gateway → processing → order page.
const MOCK = "http://localhost:3999";
let saved: { active: boolean; nameCheck: string | null } | null = null;

async function sql<T = Record<string, unknown>>(text: string, values: unknown[]) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows as T[];
  } finally {
    await c.end();
  }
}

// Turn on online payment and Free Fire's player-name check for these tests; put both back afterwards.
test.beforeAll(async () => {
  const [m] = await sql<{ isActive: boolean }>('SELECT "isActive" FROM "PaymentMethod" WHERE code = $1', ["apinepal"]);
  const [p] = await sql<{ nameCheck: string | null }>('SELECT "nameCheck" FROM "Product" WHERE slug = $1', ["free-fire-diamonds"]);
  saved = { active: !!m?.isActive, nameCheck: p?.nameCheck ?? null };
  await sql('UPDATE "PaymentMethod" SET "isActive" = true WHERE code = $1', ["apinepal"]);
  await sql('UPDATE "Product" SET "nameCheck" = $1 WHERE slug = $2', ["botuwa:game:free-fire", "free-fire-diamonds"]);
});
test.afterAll(async () => {
  if (!saved) return;
  await sql('UPDATE "PaymentMethod" SET "isActive" = $1 WHERE code = $2', [saved.active, "apinepal"]);
  await sql('UPDATE "Product" SET "nameCheck" = $1 WHERE slug = $2', [saved.nameCheck, "free-fire-diamonds"]);
});

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("signed-out: Sign in from the product page; Google sign-in returns to the product", async ({ page }) => {
  await page.goto("/products/free-fire-diamonds");
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "987654321");
  await expect(page.getByTestId("name-check")).toContainText("Sita Gamer");
  // Guests can buy too (checkout page); signing in gives the popup and the wallet.
  await expect(page.getByTestId("buy-now")).toHaveText(/Buy now/);
  await page.getByTestId("guest-hint").getByRole("link", { name: "Sign in" }).click();
  await page.waitForURL(/\/login\?next=%2Fproducts%2Ffree-fire-diamonds/);
  await page.getByRole("link", { name: /Continue with Google/ }).click();
  await page.waitForURL("**/products/free-fire-diamonds");
  // Signed in: the header no longer offers Sign in, and the order goes through the popup.
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "987654321");
  await expect(page.getByTestId("buy-now")).toHaveText(/Buy now/);
  await page.getByTestId("buy-now").click();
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
  // Only the QR: no list of bank apps.
  await expect(dialog.getByText("Open your bank app")).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: /nBank by Nabil/ })).toHaveCount(0);
  await page.screenshot({ path: "screenshots/mobile-buy-qr.png" });

  // The gateway reports the payment as paid; the popup notices on its own.
  const paid = await (await fetch(`${MOCK}/__test/pay-latest`, { method: "POST" })).json();
  expect(paid.ok).toBe(true);
  await expect(dialog.getByRole("heading", { name: "Payment received!" })).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "screenshots/mobile-buy-processing.png" });
  await page.waitForURL(/\/orders\/UPG-/);
  await expect(page.getByText("Sita Gamer").or(page.getByText(/Paid|Processing|Delivering/)).first()).toBeVisible();
});

test("a wrong player ID cannot be bought", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: /Continue with Google/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/products/free-fire-diamonds");
  await page.screenshot({ path: "screenshots/mobile-product.png" });
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "123123123");
  const check = page.getByTestId("name-check");
  await expect(check).toContainText("Wrong ID");
  const buy = page.getByTestId("buy-now");
  await expect(buy).toHaveText(/Fix Player ID/);
  await page.evaluate(() => document.getElementById("f-player_id")?.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: "screenshots/mobile-wrong-id.png" });
  await buy.click();
  await expect(page.getByText("No player found with this ID. Please check it and try again.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // There is no "Add to cart" button any more; checkout refuses a wrong ID too (next test).
  await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);

  // Fixing the ID unlocks buying.
  await page.fill("#f-player_id", "987654321");
  await expect(check).toContainText("Sita Gamer");
  await expect(buy).toHaveText(/Buy now/);
  await buy.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Confirm your order" })).toBeVisible();
});

test("the server refuses an order for a wrong player ID even without the page", async ({ page }) => {
  // Put a wrong ID straight into the cart (as if the page's own check were skipped) and try to check out.
  await page.goto("/products/free-fire-diamonds");
  const pkg = await sql<{ id: string }>('SELECT pp.id FROM "ProductPackage" pp JOIN "Product" p ON p.id = pp."productId" WHERE p.slug = $1 AND pp.name LIKE $2', ["free-fire-diamonds", "115%"]);
  await page.evaluate((packageId) => {
    localStorage.setItem("upg_cart_v2", JSON.stringify([{ lineId: "x1", packageId, quantity: 1, fields: { player_id: "123123123" }, productName: "Free Fire Diamonds", packageName: "115 Diamonds", productSlug: "free-fire-diamonds" }]));
  }, pkg[0]!.id);
  await page.goto("/checkout");
  await page.fill("#customerName", "Guest Wrong");
  await page.fill("#customerEmail", `wrong.${Date.now()}@example.com`);
  await page.fill("#customerPhone", "9800000009");
  await page.check("input[type=checkbox]");
  await page.getByRole("button", { name: /Place order/ }).click();
  await expect(page.getByText(/No player found with this ID/)).toBeVisible();
  expect(page.url()).toContain("/checkout");
});

test("Google sign-in refuses a cancelled or tampered callback", async ({ page }) => {
  await page.goto("/api/auth/google/callback?error=access_denied");
  await page.waitForURL(/\/login\?error=google_cancelled/);
  await expect(page.getByText(/cancel/i).first()).toBeVisible();
  await page.goto("/api/auth/google/callback?code=x&state=forged");
  await page.waitForURL(/\/login\?error=google_/);
});

test.describe("inside Messenger", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 13; SM-A515F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/441.0.0.25.108;]" });
  test("the login page explains that Google sign-in is blocked there instead of showing the Google button", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByTestId("google-blocked")).toContainText("Google sign-in doesn't work inside Messenger.");
    await expect(page.getByRole("link", { name: /Continue with Google/ })).toHaveCount(0);
    await expect(page.locator("#email")).toBeVisible(); // email + password still works
  });
});
