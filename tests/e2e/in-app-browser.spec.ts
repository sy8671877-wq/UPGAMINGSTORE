import { expect, test } from "@playwright/test";
import { uniqueEmail } from "./helpers";

const MESSENGER_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; SM-A515F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/441.0.0.25.108;]";
const MESSENGER_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/440.0.0.37.106;FBSN/iOS;FBSV/17.2]";

test.describe("opened from Messenger (Android)", () => {
  test.use({ userAgent: MESSENGER_ANDROID, viewport: { width: 390, height: 844 } });

  test("explains, offers Open in Chrome, and a guest can still buy inside Messenger", async ({ page }) => {
    await page.goto("/products/free-fire-diamonds");
    const banner = page.getByTestId("in-app-banner");
    await expect(banner).toContainText("You opened this inside Messenger.");
    await expect(banner.getByTestId("open-in-chrome")).toHaveAttribute("href", /^intent:\/\/localhost:\d+\/products\/free-fire-diamonds#Intent;scheme=http;package=com\.android\.chrome;/);
    await expect(banner.getByRole("button", { name: "Copy link" })).toBeVisible();

    // Buying needs no account, so Messenger is no obstacle.
    await page.getByRole("radio", { name: /115 Diamonds/ }).click();
    await page.fill("#f-player_id", "555666783");
    await page.getByTestId("buy-now").click();
    await page.waitForURL("**/checkout");
    await page.fill("#customerName", "Messenger Buyer");
    await page.fill("#customerEmail", uniqueEmail("iab"));
    await page.fill("#customerPhone", "9811122244");
    await page.check("input[type=checkbox]");
    await page.getByRole("button", { name: /Place order/ }).click();
    await page.waitForURL(/\/orders\/UPG-/);

    // Closing the banner keeps it closed while browsing.
    await page.getByTestId("in-app-banner").getByRole("button", { name: "Close" }).click();
    await page.goto("/");
    await expect(page.getByTestId("in-app-banner")).toHaveCount(0);
  });
});

test.describe("opened from Messenger (iPhone)", () => {
  test.use({ userAgent: MESSENGER_IOS, viewport: { width: 390, height: 844 } });
  test("tells iPhone users how to open Safari (no Android link)", async ({ page }) => {
    await page.goto("/");
    const banner = page.getByTestId("in-app-banner");
    await expect(banner).toContainText("Open in browser");
    await expect(banner.getByTestId("open-in-chrome")).toHaveCount(0);
  });
});

test("a normal browser sees no banner", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Free Fire").first()).toBeVisible();
  await expect(page.getByTestId("in-app-banner")).toHaveCount(0);
});
