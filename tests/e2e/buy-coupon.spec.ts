import { expect, test } from "@playwright/test";
import { uniqueEmail } from "./helpers";

test("buy now popup: a coupon code can be applied on any game, priced by the server", async ({ page }) => {
  await page.goto("/register");
  await page.fill("#name", "Coupon Player");
  await page.fill("#email", uniqueEmail("coupon"));
  await page.fill("#phone", "9807654322");
  await page.fill("#password", "SecurePass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account");

  // 115 Diamonds = NPR 140
  await page.goto("/products/free-fire-diamonds");
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "555666778");
  await page.getByTestId("buy-now").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Coupon code")).toBeVisible();

  // A code that does not exist is refused and the price stays.
  await dialog.getByLabel("Coupon code").fill("nosuchcode");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByText("Coupon code not found.")).toBeVisible();
  await expect(dialog.getByText("NPR 140").first()).toBeVisible();

  // WELCOME5: 5% off → NPR 7 off → NPR 133
  await dialog.getByLabel("Coupon code").fill("welcome5");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByText("Coupon WELCOME5 applied. You save NPR 7.")).toBeVisible();
  await expect(dialog.getByTestId("coupon-discount")).toHaveText("− NPR 7");
  await expect(dialog.getByText("NPR 133")).toBeVisible();

  await dialog.getByRole("radio", { name: /Fonepay QR/ }).click();
  await dialog.getByRole("button", { name: /Pay Now/ }).click();
  await page.waitForURL(/\/orders\/UPG-/);
  await expect(page.getByText("NPR 133").first()).toBeVisible();
  await expect(page.getByText(/WELCOME5/).first()).toBeVisible();
});
