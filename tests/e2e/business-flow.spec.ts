import { expect, test } from "@playwright/test";
import { ADMIN, login, logout, makePng, openAdminOrder, placeFreeFireOrder, putInCart, submitPayment, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

test("admin configures the Fonepay QR", async ({ page }) => {
  await login(page, ADMIN.email, ADMIN.password);
  await page.goto("/admin/payments");
  // The manual QR method's form (the online-payment panel has no QR upload).
  const form = page.locator("#methods form").filter({ has: page.locator('input[name="qr"]') }).first();
  await form.locator('input[name="accountName"]').fill("U.P. Gaming Store Pvt. Ltd.");
  await form.locator('input[name="qr"]').setInputFiles(await makePng("qr", { r: 255, g: 255, b: 255 }));
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Payment method saved.")).toBeVisible();
  await expect(page.locator('#methods img[alt="Fonepay QR QR"]')).toBeVisible();
});

test("registered customer: order → pay → admin verifies → delivered", async ({ page, browser }) => {
  const email = uniqueEmail("buyer");
  // Register
  await page.goto("/register");
  await page.fill("#name", "Aarav Shrestha");
  await page.fill("#email", email);
  await page.fill("#phone", "9801234567");
  await page.fill("#password", "SecurePass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account");

  // Order + QR visible + payment proof
  const orderNumber = await placeFreeFireOrder(page, { name: "Aarav Shrestha", email, phone: "9801234567" });
  await expect(page.getByText("Order placed successfully!")).toBeVisible();
  await expect(page.getByAltText("Fonepay QR QR code")).toBeVisible();
  await expect(page.getByText("NPR 140").first()).toBeVisible();
  await submitPayment(page, orderNumber, "FP-TXN-" + Date.now());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Checking your payment" })).toBeVisible();
  // A screenshot upload must NOT mark the order paid.
  await expect(page.getByText("Pending Verification").first()).toBeVisible();

  // Admin verifies in a separate browser context
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto("/admin/payments");
  const panel = admin.locator("section", { has: admin.getByRole("link", { name: orderNumber }) });
  await expect(panel.getByAltText("Payment screenshot")).toBeVisible();
  // Approval requires the explicit confirmation tick
  await panel.getByRole("button", { name: "Approve payment" }).click();
  await expect(panel.getByText("Tick the box to confirm")).toBeVisible();
  await panel.getByLabel(/I checked our account/).check();
  await panel.getByRole("button", { name: "Approve payment" }).click();
  await expect(admin.getByText(orderNumber)).toHaveCount(0, { timeout: 15_000 }).catch(() => {});

  await openAdminOrder(admin, orderNumber);
  await expect(admin.getByText("Paid").first()).toBeVisible();
  await expect(admin.getByText("987654321")).toBeVisible();
  const statusForm = admin.locator("section", { hasText: "Update delivery status" });
  await statusForm.locator('select[name="status"]').selectOption("PROCESSING");
  await statusForm.getByRole("button", { name: "Update status" }).click();
  await expect(statusForm.getByText("Order status updated.")).toBeVisible();
  await admin.reload();
  await statusForm.locator('select[name="status"]').selectOption("COMPLETED");
  await statusForm.locator('textarea[name="customerNote"]').fill("115 diamonds delivered to 987654321. Enjoy!");
  await statusForm.locator('textarea[name="internalNote"]').fill("Sent via supplier app, batch 42");
  await statusForm.getByRole("button", { name: "Update status" }).click();
  await expect(admin.getByText("Processing → Completed")).toBeVisible();
  await expect(admin.getByText("Sent via supplier app, batch 42")).toBeVisible();

  // Customer sees completion + delivery note, but never the internal note
  await page.goto(`/orders/${orderNumber}`);
  await expect(page.getByRole("heading", { name: "Delivered!" })).toBeVisible();
  await expect(page.getByText("115 diamonds delivered to 987654321. Enjoy!").first()).toBeVisible();
  await expect(page.getByText("batch 42")).toHaveCount(0);

  // Delivered: the customer rates it, and the review shows on the product page with a short name.
  const reviewText = `Super fast delivery ${Date.now()}`;
  const review = page.getByTestId("review-card");
  await expect(review.getByRole("heading", { name: "How was your order?" })).toBeVisible();
  await expect(review.getByText("Shown on the product page as “Aarav S.”")).toBeVisible();
  await review.getByRole("radio", { name: "5 stars" }).click();
  await review.locator("#review-comment").fill(reviewText);
  await review.getByRole("button", { name: "Submit review" }).click();
  await expect(review.getByText("Thank you for your review!")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("review-card").getByRole("heading", { name: "Your review" })).toBeVisible();
  await expect(page.getByTestId("review-card").getByRole("button", { name: "Submit review" })).toHaveCount(0);
  await page.goto("/products/free-fire-diamonds");
  await expect(page.getByTestId("rating-summary")).toBeVisible();
  const card = page.getByTestId("reviews").locator("li", { hasText: reviewText });
  await expect(card).toContainText("Aarav S.");
  await expect(card).not.toContainText("Shrestha");
  // Staff hide it: gone from the store.
  await admin.goto("/admin/reviews");
  const row = admin.locator("tr", { hasText: reviewText });
  admin.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Hide" }).click();
  await expect(admin.getByText("Review hidden from the store.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(reviewText)).toHaveCount(0);

  await page.goto("/account/orders");
  await expect(page.getByText(orderNumber)).toBeVisible();

  // Audit log recorded the approval
  await admin.goto(`/admin/audit?q=${orderNumber}`);
  await expect(admin.getByText(`Approved payment for ${orderNumber}`)).toBeVisible();
  await adminCtx.close();
});

test("guest order: rejected payment can be resubmitted, then refunded; reports reflect it", async ({ page, browser }) => {
  const email = uniqueEmail("guest");
  const orderNumber = await placeFreeFireOrder(page, { name: "Guest Player", email, phone: "9812300000" }, { playerId: "111222333" });
  await submitPayment(page, orderNumber, "BAD-REF-" + Date.now());

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await openAdminOrder(admin, orderNumber);
  const reject = admin.locator("div", { has: admin.getByRole("heading", { name: "Reject payment" }) }).last();
  await reject.locator('input[name="reason"]').fill("Screenshot is unclear");
  admin.once("dialog", (d) => d.accept());
  await reject.getByRole("button", { name: "Reject payment" }).click();
  await expect(admin.getByText("Screenshot is unclear").first()).toBeVisible();
  await expect(admin.getByText("Pending Verification → Pending Payment")).toBeVisible();

  // Customer sees the reason and can upload again
  await page.goto(`/orders/${orderNumber}`);
  await expect(page.getByText("Screenshot is unclear").first()).toBeVisible();
  await submitPayment(page, orderNumber, "GOOD-REF-" + Date.now());

  // Admin approves the second proof, then records a full refund
  await openAdminOrder(admin, orderNumber);
  await admin.getByLabel(/I checked our account/).check();
  await admin.getByRole("button", { name: "Approve payment" }).click();
  await expect(admin.getByText("Pending Verification → Paid")).toBeVisible();
  const refund = admin.locator("section", { hasText: "Refunds" });
  await refund.locator('input[name="method"]').fill("Fonepay");
  await refund.locator('input[name="reason"]').fill("Customer requested cancellation before delivery");
  admin.once("dialog", (d) => d.accept());
  await refund.getByRole("button", { name: "Record refund" }).click();
  await expect(admin.getByText("Paid → Refunded")).toBeVisible();

  await page.goto(`/orders/${orderNumber}`);
  await expect(page.getByText("This order has been refunded.")).toBeVisible();

  // Reports + CSV
  await admin.goto("/admin/reports");
  await expect(admin.getByText("Gross revenue (verified)")).toBeVisible();
  await expect(admin.getByText(orderNumber).first()).toBeVisible();
  const csv = await admin.request.get("/api/admin/reports/export?type=refunds");
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain(orderNumber);
  await adminCtx.close();
});

test("duplicate clicks on Place order create exactly one order", async ({ page, browser }) => {
  const email = uniqueEmail("dup");
  await putInCart(page, "pubg-mobile-uc", /^60 UC/, { player_id: "5123456789" });
  await expect(page.getByText("Total payable")).toBeVisible();
  await page.fill("#customerName", "Double Clicker");
  await page.fill("#customerEmail", email);
  await page.fill("#customerPhone", "9811111111");
  await page.check("input[type=checkbox]");
  const btn = page.getByRole("button", { name: /Place order/ });
  await expect(btn).toBeEnabled();
  await btn.dblclick();
  await page.waitForURL(/\/orders\/UPG-/);

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto(`/admin/orders?q=${encodeURIComponent(email)}`);
  await expect(admin.locator("tbody tr")).toHaveCount(1);
  await adminCtx.close();
});

test("security: access control on admin, orders and payment screenshots", async ({ page, browser }) => {
  // Guest places an order; a different visitor cannot open it
  const orderNumber = await placeFreeFireOrder(page, { name: "Private Person", email: uniqueEmail("priv"), phone: "9800000001" });
  await submitPayment(page, orderNumber, "SEC-" + Date.now());

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(`/orders/${orderNumber}`);
  await expect(stranger.getByText("Verify it's you")).toBeVisible();
  await expect(stranger.getByText("987654321")).toHaveCount(0);
  // Wrong contact details are refused
  await stranger.goto(`/track?order=${orderNumber}`);
  await stranger.fill("#contact", "wrong@example.com");
  await stranger.getByRole("button", { name: "Track order" }).click();
  await expect(stranger.getByText("We couldn't find an order")).toBeVisible();

  // Non-staff cannot reach admin pages, admin APIs or private screenshots
  await stranger.goto("/admin");
  await expect(stranger).toHaveURL(/\/login/);
  const csv = await stranger.request.get("/api/admin/reports/export?type=orders");
  expect(csv.status()).toBe(403);

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await openAdminOrder(admin, orderNumber);
  const src = await admin.getByAltText("Payment screenshot").first().getAttribute("src");
  expect(src).toMatch(/^\/api\/admin\/payment-screenshots\//);
  expect((await admin.request.get(src!)).status()).toBe(200);
  expect((await stranger.request.get(src!)).status()).toBe(404);
  expect((await page.request.get(src!)).status()).toBe(404); // even the customer who uploaded it

  // Private files are never served from the public media route
  const res = await stranger.request.get("/media/private/payments/whatever.jpg");
  expect(res.status()).toBe(404);

  // Logged-in customers can't open the admin either
  const custEmail = uniqueEmail("cust");
  const cust = await (await browser.newContext()).newPage();
  await cust.goto("/register");
  await cust.fill("#name", "Normal Customer");
  await cust.fill("#email", custEmail);
  await cust.fill("#phone", "9800000002");
  await cust.fill("#password", "SecurePass123");
  await cust.getByRole("button", { name: "Create account" }).click();
  await cust.waitForURL("**/account");
  await cust.goto("/admin/orders");
  await expect(cust).toHaveURL("http://localhost:3000/");
  await cust.goto(`/orders/${orderNumber}`);
  await expect(cust.getByText("Verify it's you")).toBeVisible();
  await adminCtx.close();
  await logout(page);
});

test("admin creates a product with packages and custom fields; customer validation applies", async ({ page }) => {
  await login(page, ADMIN.email, ADMIN.password);
  const name = `Valorant Points ${Date.now()}`;
  await page.goto("/admin/products/new");
  await page.fill('input[name="name"]', name);
  await page.locator('select[name="status"]').selectOption("ACTIVE");
  await page.fill('input[name="shortDescription"]', "Riot ID based top-up");
  await page.getByRole("button", { name: "Create product" }).click();
  await page.waitForURL(/\/admin\/products\/.+\?created=1/);

  const addPkg = page.locator("div", { has: page.getByRole("heading", { name: "Add a package" }) }).last();
  await addPkg.locator('input[name="name"]').fill("475 VP");
  await addPkg.locator('input[name="price"]').fill("999");
  await addPkg.locator('input[name="cost"]').fill("850");
  await addPkg.getByLabel("Track stock").check();
  await addPkg.locator('input[name="initialStock"]').fill("2");
  await addPkg.getByRole("button", { name: "Add package" }).click();
  await expect(addPkg.getByText("Package added.")).toBeVisible();

  const addField = page.locator("div", { has: page.getByRole("heading", { name: "Add a field" }) }).last();
  await addField.locator('input[name="label"]').fill("Riot ID");
  await addField.locator('input[name="pattern"]').fill("^.+#[A-Za-z0-9]{3,5}$");
  await addField.locator('input[name="patternError"]').fill("Use the format Name#TAG");
  await addField.getByRole("button", { name: "Add field" }).click();
  await expect(addField.getByText("Field saved.")).toBeVisible();

  // Storefront
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await page.goto(`/products/${slug}`);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("NPR 999").first()).toBeVisible();
  await expect(page.getByText("850")).toHaveCount(0); // purchase cost never shown to customers
  await page.fill("#f-riot_id", "NoTagHere");
  await page.getByTestId("buy-now").click();
  await expect(page.getByText("Use the format Name#TAG")).toBeVisible();
});
