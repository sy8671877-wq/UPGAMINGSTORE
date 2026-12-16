import { expect, test } from "@playwright/test";
import { ADMIN, login, makePng, openAdminOrder, uniqueEmail } from "./helpers";

test("wallet: add money (staff verify) → pay an order from the wallet → refund back to the wallet", async ({ page, browser }) => {
  const email = uniqueEmail("wallet");
  await page.goto("/register");
  await page.fill("#name", "Wallet Player");
  await page.fill("#email", email);
  await page.fill("#phone", "9807654321");
  await page.fill("#password", "SecurePass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account");

  // Add NPR 500
  await page.goto("/account/wallet");
  await expect(page.getByTestId("wallet-balance")).toHaveText("NPR 0");
  await page.getByRole("button", { name: "NPR 500", exact: true }).click();
  await page.getByRole("button", { name: /Add NPR 500/ }).click();
  await page.waitForURL(/\/orders\/UPG-/);
  const topup = page.url().match(/(UPG-\d{6}-[A-Z0-9]{6})/)![1]!;
  await expect(page.getByText("Almost done: pay to add the money")).toBeVisible();
  // Pay by QR + screenshot (needs staff approval — nothing is credited before that).
  await page.setInputFiles("#screenshot", await makePng("wallet-topup"));
  await page.fill("#transactionReference", `WAL-${Date.now()}`);
  await page.getByRole("button", { name: "Submit payment proof" }).click();
  await expect(page.getByRole("heading", { name: "Checking your payment" })).toBeVisible();
  await page.goto("/account/wallet");
  await expect(page.getByTestId("wallet-balance")).toHaveText("NPR 0");

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await openAdminOrder(admin, topup);
  await expect(admin.getByText("Wallet top-up").first()).toBeVisible();
  await admin.getByLabel(/I checked our account/).check();
  await admin.getByRole("button", { name: "Approve payment" }).click();
  await expect(admin.getByText("Pending Verification → Paid")).toBeVisible();

  await page.goto(`/orders/${topup}`);
  await expect(page.getByRole("heading", { name: "Money added!" })).toBeVisible();
  await page.goto("/account/wallet");
  await expect(page.getByTestId("wallet-balance")).toHaveText("NPR 500");
  // The header shows the balance next to the profile, and there is no cart any more.
  await expect(page.getByRole("banner").getByRole("link", { name: "My wallet: NPR 500" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: /^Cart/ })).toHaveCount(0);

  // Buy 115 Diamonds (NPR 140) with the wallet: paid instantly, no screenshot.
  await page.goto("/products/free-fire-diamonds");
  await page.getByRole("radio", { name: /115 Diamonds/ }).click();
  await page.fill("#f-player_id", "555666777");
  // Buy now opens the confirm popup: account details, no contact form.
  await page.getByTestId("buy-now").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Confirm your order" })).toBeVisible();
  await expect(dialog.getByText("555666777")).toBeVisible();
  await dialog.getByRole("radio", { name: /Wallet/ }).click();
  await dialog.getByRole("button", { name: "Pay NPR 140" }).click();
  await expect(dialog.getByRole("heading", { name: "Payment received!" })).toBeVisible();
  await page.waitForURL(/\/orders\/UPG-/);
  const order = page.url().match(/(UPG-\d{6}-[A-Z0-9]{6})/)![1]!;
  await expect(page.getByRole("heading", { name: "Delivering your order" })).toBeVisible();
  await page.goto("/account/wallet");
  await expect(page.getByTestId("wallet-balance")).toHaveText("NPR 360");

  // Staff refund it to the wallet.
  await openAdminOrder(admin, order);
  await expect(admin.getByText("Paid from wallet").first()).toBeVisible();
  const refund = admin.locator("section", { hasText: "Record refund" }).last();
  await refund.locator('select[name="refundTo"]').selectOption("wallet");
  await refund.locator('input[name="reason"]').fill("Out of stock");
  admin.once("dialog", (d) => d.accept());
  await refund.getByRole("button", { name: "Record refund" }).click();
  await expect(admin.getByText("Paid → Refunded")).toBeVisible();
  await page.goto("/account/wallet");
  await expect(page.getByTestId("wallet-balance")).toHaveText("NPR 500");
  await expect(page.getByText("Refund", { exact: true })).toBeVisible();
  await adminCtx.close();
});
