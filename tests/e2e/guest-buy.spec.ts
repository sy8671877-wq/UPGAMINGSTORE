import "dotenv/config";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { uniqueEmail } from "./helpers";

async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows as T[];
  } finally {
    await c.end();
  }
}

test("guest: Buy now without an account → checkout with contact details → order page", async ({ page }) => {
  // Something already in the cart is not bought along with it.
  await page.goto("/products/free-fire-diamonds");
  await page.getByRole("radio", { name: /25 Diamonds/ }).click();
  await page.fill("#f-player_id", "123123123");
  await expect(page.getByTestId("buy-now")).toHaveText(/Buy now/);
  await expect(page.getByTestId("guest-hint")).toContainText("No account needed");
  await page.getByTestId("buy-now").click();
  await page.waitForURL("**/checkout");
  await page.goto("/products/free-fire-diamonds");

  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "555666780");
  await page.getByTestId("buy-now").click();
  await page.waitForURL("**/checkout");
  await expect(page.getByText("Checking out as a guest.")).toBeVisible();
  await expect(page.getByText("555666780")).toBeVisible();
  await expect(page.getByText("123123123")).toHaveCount(0);
  await page.fill("#customerName", "Guest Buyer");
  await page.fill("#customerEmail", uniqueEmail("guestbuy"));
  await page.fill("#customerPhone", "9811122233");
  await page.check("input[type=checkbox]");
  await page.getByRole("button", { name: /Place order/ }).click();
  await page.waitForURL(/\/orders\/UPG-/);
  await expect(page.getByRole("heading", { name: "Complete your payment" })).toBeVisible();
  await expect(page.getByText("NPR 140").first()).toBeVisible();
});

test("with guest checkout turned off in Settings, Buy now asks to sign in", async ({ page }) => {
  const [before] = await sql<{ value: object }>(`SELECT value FROM "WebsiteSetting" WHERE key = 'checkout'`);
  await sql(
    `INSERT INTO "WebsiteSetting"(key, value, "updatedAt") VALUES ('checkout', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1`,
    [{ ...(before?.value ?? {}), guestCheckout: false }],
  );
  try {
    await page.goto("/products/free-fire-diamonds");
    await page.getByRole("radio", { name: /115 Diamonds/ }).click();
    await page.fill("#f-player_id", "555666780");
    await expect(page.getByTestId("buy-now")).toHaveText(/Sign in to buy/);
    await page.getByTestId("buy-now").click();
    await page.waitForURL(/\/login\?next=%2Fproducts%2Ffree-fire-diamonds/);
  } finally {
    if (before) await sql(`UPDATE "WebsiteSetting" SET value = $1 WHERE key = 'checkout'`, [before.value]);
    else await sql(`DELETE FROM "WebsiteSetting" WHERE key = 'checkout'`);
  }
});
