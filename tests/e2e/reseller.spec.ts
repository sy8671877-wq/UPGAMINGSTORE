import { expect, test } from "@playwright/test";
import { ADMIN, login, uniqueEmail } from "./helpers";

test("reseller: staff set a reseller price and approve a reseller → only they see and get that price", async ({ page, browser }) => {
  const email = uniqueEmail("reseller");
  await page.goto("/register");
  await page.fill("#name", "Reseller Shop");
  await page.fill("#email", email);
  await page.fill("#phone", "9807654322");
  await page.fill("#password", "SecurePass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account");
  await expect(page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Reseller", exact: true })).toHaveCount(0);

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  // Reseller price on Free Fire 115 Diamonds (normal NPR 140).
  await admin.goto("/admin/products");
  await admin.getByRole("link", { name: "Free Fire Diamonds" }).first().click();
  const pkg = admin.locator("details").filter({ has: admin.locator("summary", { hasText: "115 Diamonds" }) });
  await pkg.locator("summary").click();
  await pkg.locator('input[name="resellerPrice"]').fill("130");
  await pkg.getByRole("button", { name: "Save package" }).click();
  await expect(pkg.locator("summary")).toContainText("reseller NPR 130");

  // Before approval: normal price.
  await page.goto("/products/free-fire-diamonds");
  await expect(page.getByTestId("reseller-badge")).toHaveCount(0);

  await admin.goto(`/admin/customers?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Reseller Shop" }).click();
  admin.once("dialog", (d) => d.accept());
  await admin.getByRole("button", { name: "Make reseller" }).click();
  await expect(admin.getByRole("button", { name: "Remove reseller" })).toBeVisible();

  await page.goto("/products/free-fire-diamonds");
  await expect(page.getByTestId("reseller-badge")).toBeVisible();
  await expect(page.locator('[data-package-id]').filter({ hasText: "115 Diamonds" })).toContainText("NPR 130");

  await page.goto("/account/reseller");
  const row = page.getByTestId("reseller-prices").getByRole("row").filter({ hasText: "115 Diamonds" });
  await expect(row).toContainText("NPR 140");
  await expect(row).toContainText("NPR 130");
  await expect(page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Reseller", exact: true })).toBeVisible();

  // Removing reseller access puts them back on normal prices.
  admin.once("dialog", (d) => d.accept());
  await admin.getByRole("button", { name: "Remove reseller" }).click();
  await expect(admin.getByRole("button", { name: "Make reseller" })).toBeVisible();
  await page.goto("/account/reseller");
  await page.waitForURL(/\/account$/);
  await adminCtx.close();
});
