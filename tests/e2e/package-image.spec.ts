import { expect, test } from "@playwright/test";
import { ADMIN, login, makePng } from "./helpers";

test("package picture: staff upload a small picture → it shows on the package tile; removing it hides it", async ({ page, browser }) => {
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto("/admin/products");
  await admin.getByRole("link", { name: "Free Fire Diamonds" }).first().click();
  const pkg = admin.locator("details").filter({ has: admin.locator("summary", { hasText: "50 Diamonds" }) });
  await pkg.locator("summary").click();
  await pkg.locator('input[name="image"]').setInputFiles(await makePng("pkg-50"));
  await pkg.getByRole("button", { name: "Save package" }).click();
  await expect(pkg.getByText("Package saved.")).toBeVisible();
  await expect(pkg.locator("summary img")).toHaveCount(1);

  await page.goto("/products/free-fire-diamonds");
  const tile = page.locator("[data-package-id]").filter({ hasText: "50 Diamonds" });
  const img = tile.locator("img");
  await expect(img).toHaveCount(1);
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  // Other packages without a picture look as before.
  await expect(page.locator("[data-package-id]").filter({ hasText: "25 Diamonds" }).locator("img")).toHaveCount(0);

  await admin.reload();
  const again = admin.locator("details").filter({ has: admin.locator("summary", { hasText: "50 Diamonds" }) });
  await again.locator("summary").click();
  await again.getByLabel("Remove picture").check();
  await again.getByRole("button", { name: "Save package" }).click();
  await expect(again.getByText("Package saved.")).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-package-id]").filter({ hasText: "50 Diamonds" }).locator("img")).toHaveCount(0);
  await adminCtx.close();
});
