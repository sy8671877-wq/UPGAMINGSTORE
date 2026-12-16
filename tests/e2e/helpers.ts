import { expect, type Page } from "@playwright/test";
import sharp from "sharp";
import path from "node:path";
import os from "node:os";
import { mkdirSync } from "node:fs";
import "dotenv/config";
import { Client } from "pg";

export const ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? "admin@upgaming.test",
  password: process.env.E2E_ADMIN_PASSWORD ?? "AdminPass12345",
};

const dir = path.join(os.tmpdir(), "upg-e2e");
mkdirSync(dir, { recursive: true });

/** Creates a small, unique PNG so screenshots get distinct hashes per test. */
export async function makePng(name: string, color = { r: 120, g: 60, b: 220 }) {
  const file = path.join(dir, `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  await sharp({ create: { width: 320, height: 480, channels: 3, background: color } })
    .composite([{ input: Buffer.from(`<svg width="320" height="480"><text x="20" y="60" font-size="28" fill="white">${name} ${Date.now()}</text></svg>`), top: 0, left: 0 }])
    .png()
    .toFile(file);
  return file;
}

export function uniqueEmail(prefix: string) {
  return `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.com`;
}

/**
 * The suite signs the same admin in many times; the login limiter (8 per 15 minutes per IP + email) would block
 * later tests. Reset that account's login counter first (test database only, like global-setup).
 */
async function resetLoginLimit(email: string) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`DELETE FROM "RateLimit" WHERE key LIKE $1`, [`login:%:${email.toLowerCase()}:%`]);
  } finally {
    await client.end();
  }
}

export async function login(page: Page, email: string, password: string) {
  await resetLoginLimit(email);
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}

/**
 * Puts one package straight into the checkout cart and opens /checkout. The store has no "Add to cart"
 * button any more; the checkout page is still where orders are finished when the product page has no
 * instant payment method to offer (and for guests in these tests).
 */
export async function putInCart(page: Page, slug: string, packageName: RegExp, fields: Record<string, string>) {
  await page.goto(`/products/${slug}`);
  const radio = page.getByRole("radio", { name: packageName });
  const packageId = await radio.getAttribute("data-package-id");
  const label = (await radio.locator("span").first().innerText()).trim();
  expect(packageId).toBeTruthy();
  await page.evaluate(
    ({ packageId, label, slug, fields }) => {
      localStorage.setItem("upg_cart_v2", JSON.stringify([{ lineId: crypto.randomUUID(), packageId, quantity: 1, fields, productName: slug, packageName: label, productSlug: slug }]));
    },
    { packageId, label, slug, fields },
  );
  await page.goto("/checkout");
}

/** Puts a Free Fire package in the cart and checks out from /checkout; returns the order number.
 * Contact fields are only shown to guests: signed-in customers order with their account details. */
export async function placeFreeFireOrder(page: Page, customer: { name: string; email: string; phone: string }, opts: { coupon?: string; playerId?: string } = {}) {
  await putInCart(page, "free-fire-diamonds", /115 Diamonds/, { player_id: opts.playerId ?? "987654321" });
  await expect(page.getByText("Total payable")).toBeVisible();
  if (await page.locator("#customerName").count()) {
    await page.fill("#customerName", customer.name);
    await page.fill("#customerEmail", customer.email);
    await page.fill("#customerPhone", customer.phone);
  } else {
    await expect(page.getByText(`Ordering as ${customer.name}`)).toBeVisible();
  }
  if (opts.coupon) {
    await page.fill("#coupon", opts.coupon);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`Coupon ${opts.coupon} applied`)).toBeVisible();
  }
  await page.check("input[type=checkbox]");
  const place = page.getByRole("button", { name: /Place order/ });
  await expect(place).toBeEnabled();
  await place.click();
  await page.waitForURL(/\/orders\/UPG-/);
  const orderNumber = page.url().match(/(UPG-\d{6}-[A-Z0-9]{6})/)![1]!;
  return orderNumber;
}

export async function submitPayment(page: Page, orderNumber: string, ref: string) {
  await page.goto(`/orders/${orderNumber}`);
  await page.setInputFiles("#screenshot", await makePng(ref));
  await page.fill("#transactionReference", ref);
  await page.getByRole("button", { name: "Submit payment proof" }).click();
  await expect(page.getByRole("heading", { name: "Checking your payment" })).toBeVisible();
}

export async function openAdminOrder(page: Page, orderNumber: string) {
  await page.goto(`/admin/orders?q=${orderNumber}`);
  await page.getByRole("link", { name: orderNumber }).click();
  await expect(page.getByRole("heading", { name: orderNumber })).toBeVisible();
}
