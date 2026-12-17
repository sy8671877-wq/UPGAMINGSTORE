// Draws the site's default share image (public/og-image.png, 1200 × 630) from the UP logo
// and the site's own fonts. Run again after changing the logo or the wording:
//   node scripts/make-og-image.mjs
// Needs Playwright with Chromium (a development tool only; the site itself does not use it).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p));
const logo = read("src/components/store/logo-path.ts").toString();
const d = logo.match(/LOGO_PATH = "([^"]+)"/)[1];
const transform = logo.match(/LOGO_TRANSFORM = "([^"]+)"/)[1];
const font = (p) => `data:font/woff2;base64,${read(p).toString("base64")}`;

const html = `<!doctype html><html><head><style>
@font-face { font-family: Chakra; font-weight: 700; src: url(${font("node_modules/@fontsource/chakra-petch/files/chakra-petch-latin-700-normal.woff2")}); }
@font-face { font-family: Manrope; font-weight: 200 800; src: url(${font("node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2")}); }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; background: #050409; color: #fff; font-family: Manrope; }
.bg { position: absolute; inset: 0;
  background:
    radial-gradient(60% 80% at 18% 30%, rgba(255,255,255,0.10), transparent 60%),
    radial-gradient(50% 70% at 95% 110%, rgba(255,255,255,0.06), transparent 60%); }
.grid { position: absolute; inset: 0; opacity: 0.35;
  background-image: linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px);
  background-size: 48px 48px; }
.wrap { position: relative; height: 100%; display: flex; align-items: center; gap: 64px; padding: 0 96px; }
.tile { width: 300px; height: 300px; flex: none; border-radius: 64px; background: #000; border: 3px solid rgba(255,255,255,0.15);
  display: grid; place-items: center; box-shadow: 0 0 120px -20px rgba(255,255,255,0.35); }
.tile svg { width: 210px; height: 210px; }
h1 { font-family: Chakra; font-weight: 700; font-size: 84px; line-height: 0.95; letter-spacing: 2px; text-transform: uppercase; }
h1 span { display: block; background: linear-gradient(180deg, #fff, #9a9a9a); -webkit-background-clip: text; color: transparent; }
p { margin-top: 28px; font-size: 40px; font-weight: 600; color: #d4d4d4; }
.url { margin-top: 36px; display: inline-block; font-size: 26px; font-weight: 600; color: #a3a3a3; border: 2px solid rgba(255,255,255,0.18); border-radius: 999px; padding: 10px 26px; }
</style></head><body>
<div class="bg"></div><div class="grid"></div>
<div class="wrap">
  <div class="tile"><svg viewBox="-198 0 1064 1064"><g transform="${transform}"><path d="${d}" fill="#fff"/></g></svg></div>
  <div>
    <h1>UP Gaming<span>Store</span></h1>
    <p>Game top-ups in Nepal</p>
    <div class="url">uptopups.com</div>
  </div>
</div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
const out = path.join(root, "public/og-image.png");
await page.screenshot({ path: out, type: "png" });
await browser.close();
console.log(`Wrote ${path.relative(root, out)}`);
