import { describe, expect, it } from "vitest";
import { androidBrowserIntent, detectInAppBrowser } from "@/lib/in-app-browser";

const UA = {
  messengerAndroid: "Mozilla/5.0 (Linux; Android 13; SM-A515F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/441.0.0.25.108;]",
  messengerIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/440.0.0.37.106;FBBV/556998577;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.2]",
  facebookAndroid: "Mozilla/5.0 (Linux; Android 12; RMX3085; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.6045.163 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/443.0.0.23.229;]",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.32.112 (iPhone13,2; iOS 16_6; en_US)",
  tiktok: "Mozilla/5.0 (Linux; Android 11; M2010J19CG; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 trill_310205 BytedanceWebview/d8a21c6",
  otherWebview: "Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  safariIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
  chromeDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};

describe("detectInAppBrowser", () => {
  it("spots Messenger, Facebook, Instagram, TikTok and other app browsers", () => {
    expect(detectInAppBrowser(UA.messengerAndroid)).toEqual({ app: "Messenger", os: "android" });
    expect(detectInAppBrowser(UA.messengerIos)).toEqual({ app: "Messenger", os: "ios" });
    expect(detectInAppBrowser(UA.facebookAndroid)).toEqual({ app: "Facebook", os: "android" });
    expect(detectInAppBrowser(UA.instagram)).toEqual({ app: "Instagram", os: "ios" });
    expect(detectInAppBrowser(UA.tiktok)).toEqual({ app: "TikTok", os: "android" });
    expect(detectInAppBrowser(UA.otherWebview)).toEqual({ app: "this app", os: "android" });
  });
  it("leaves real browsers alone", () => {
    expect(detectInAppBrowser(UA.chromeAndroid)).toBeNull();
    expect(detectInAppBrowser(UA.safariIos)).toBeNull();
    expect(detectInAppBrowser(UA.chromeDesktop)).toBeNull();
    expect(detectInAppBrowser("")).toBeNull();
  });
});

describe("androidBrowserIntent", () => {
  it("opens the same page in Chrome, falling back to the plain link", () => {
    expect(androidBrowserIntent("https://uptopups.com/products/free-fire-diamonds?x=1")).toBe(
      "intent://uptopups.com/products/free-fire-diamonds?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fuptopups.com%2Fproducts%2Ffree-fire-diamonds%3Fx%3D1;end",
    );
  });
});
