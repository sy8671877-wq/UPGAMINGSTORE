# UP Gaming Store

Online store for game top-ups, gift cards and digital subscriptions, built for **U.P. Gaming Store Pvt. Ltd.** (Nepal, prices in NPR).

The store works **manually by default**: staff verify payments and deliver top-ups from the admin dashboard. Two optional automations can be switched on: **online payments through APINepal** (see [Online payments](#online-payments-apinepal)) and **automatic top-up delivery through Botuwa or Karauti**, per product (see [Automatic delivery](#automatic-delivery-botuwa) and [Karauti](#automatic-delivery-karauti)). Both re-check everything on the server and hand anything unclear back to staff.

---

## Contents

1. [Architecture](#architecture)
2. [Requirements](#requirements)
3. [Installation (development)](#installation-development)
4. [Environment variables](#environment-variables)
5. [Database setup](#database-setup)
6. [Admin account setup](#admin-account-setup)
7. [Running the development server](#running-the-development-server)
8. [First-run checklist for the business](#first-run-checklist-for-the-business)
9. [How orders work](#how-orders-work)
10. [Testing](#testing)
11. [Production deployment](#production-deployment)
12. [Backup and recovery](#backup-and-recovery)
13. [Security notes](#security-notes)
14. [Adding automation later](#adding-automation-later)
15. [Known limitations](#known-limitations)

---

## Architecture

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **Next.js 16** (App Router, Server Components, Server Actions), React 19, TypeScript | One codebase for the store, the admin and the server logic. Server Actions include built-in CSRF (Origin) checks. |
| Database | **PostgreSQL** with **Prisma 7** (`@prisma/adapter-pg`) | Real transactions, row-level conditional updates (no overselling), parameterised queries (no SQL injection). |
| Styling | Tailwind CSS v4, self-hosted fonts (Chakra Petch, Manrope) | Dark neon-purple theme, no external font requests. |
| Auth | Own implementation: Argon2id password hashing, server-side sessions in the DB, role-based permissions | No third-party auth dependency; sessions can be revoked. |
| Files | Storage abstraction (`src/server/storage`). Local disk by default | Images are re-encoded with `sharp`, which strips metadata. Payment screenshots are private and served only to staff. |

Money is stored as **integer paisa** (1 NPR = 100 paisa), so there are no floating-point rounding errors. Dates in reports use **Nepal time (UTC+5:45)**.

### Folder map

```
prisma/
  schema.prisma          database schema (all tables)
  migrations/            SQL migrations
  seed.ts                roles, sample catalogue, payment method, FAQs, coupon
scripts/create-admin.ts  create/promote a staff account from the command line
src/
  app/
    (store)/             public storefront pages + customer account
    admin/               admin dashboard (protected by role permissions)
    actions/             Server Actions (form handlers); admin/* re-check permissions
    api/admin/...        staff-only routes: payment screenshots, CSV export
    media/[...key]       serves PUBLIC uploads only (product images, QR code)
  components/            UI (store/, admin/, ui/)
  domain/                pure business rules: order status machine, pricing, coupons, input validation
  lib/                   money formatting, validation schemas, helpers
  server/
    auth/                passwords, sessions, permissions, guards
    orders/              cart quoting, order creation, status transitions, refunds
    payments/            manual payment proof, approve/reject, provider registry
    fulfillment/         manual fulfilment, provider registry for future APIs
    events/              domain-event bus + email notifications
    reports/             financial reports + CSV
    security/            rate limiting, request metadata
    storage/             file storage + image processing
    audit.ts             admin activity log
    settings.ts          website settings (editable from admin)
tests/
  unit/                  Vitest: pricing, coupons, status machine, validation, CSV
  integration/           Vitest against a real database: stock, coupons, idempotency
  e2e/                   Playwright: full business flows through the browser
```

---

## Requirements

- **Node.js 20.9+** (developed and tested on Node 22)
- **PostgreSQL 14+** (developed and tested on PostgreSQL 16)
- About 1 GB of disk for dependencies and the build

---

## Installation (development)

```bash
git clone <your-repo-url> upgamingstore
```

```bash
cd upgamingstore
```

```bash
npm install
```

```bash
cp .env.example .env
```

Then edit `.env` (see the next section). At minimum, set `DATABASE_URL` and `SESSION_SECRET`.

---

## Environment variables

All variables are documented in [`.env.example`](./.env.example). Never commit `.env`; it is already in `.gitignore`.

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | **yes** | PostgreSQL connection string, e.g. `postgresql://user:pass@host:5432/upgaming?schema=public`. |
| `SESSION_SECRET` | **yes** | At least 32 random characters. Signs the cookie that lets guests view their own orders. Generate with `openssl rand -base64 48`. If you change it, existing guest order links stop working (customers can still use **Track order**). |
| `APP_URL` | yes in production | Public URL with no trailing slash, e.g. `https://upgamingstore.com`. Used in emails and password-reset links. |
| `STORAGE_DIR` | no (default `./storage`) | Where uploads are stored. Holds **private payment screenshots**: keep it outside any public web root, persistent and backed up. |
| `TRUST_PROXY` | no (default `false`) | Set to `true` only behind a reverse proxy you control that sets `X-Forwarded-For`. Otherwise attackers could fake their IP and get around rate limits. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | no | Outgoing email. Without `SMTP_HOST`, emails are printed to the server log instead. Port 465 uses implicit TLS; 587 uses STARTTLS. |
| `BOTUWA_API_KEY`, `BOTUWA_WEBHOOK_SECRET` | no | Automatic top-up delivery via Botuwa (see [Automatic delivery](#automatic-delivery-botuwa)). `mk_live_…` secret key and `whsec_…` webhook secret. |
| `KARAUTI_MERCHANT_ID`, `KARAUTI_SECRET_KEY`, `KARAUTI_WEBHOOK_SECRET` | no | Automatic top-up delivery via Karauti (see [Karauti](#automatic-delivery-karauti)). Merchant ID, `sk_live_…` secret key (signs requests, never sent) and `whsec_…` webhook signing secret. |
| `BACKGROUND_SYNC` | no (default on) | Set to `false` to stop the built-in 15-second check of pending online payments and automatic deliveries (e.g. on extra app instances). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | "Continue with Google" on the sign-in and register pages (see [Google sign-in](#google-sign-in)). |
| `APINEPAL_SECRET_KEY`, `APINEPAL_WEBHOOK_SECRET` | no | Automatic online payments via APINepal (see [Online payments](#online-payments-apinepal)). `sk_test_…` keys are refused on a production server unless `APINEPAL_ALLOW_TEST_MODE=true`. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | no | If both are set, `npm run db:seed` creates a super admin. Remove them afterwards. |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | tests only | Admin account used by the Playwright tests. |

No payment credentials are stored in environment variables or code. The Fonepay QR image and account details are uploaded by an admin in **Admin → Payments**.

---

## Database setup

1. Create a database and a user (example using `psql` as the postgres superuser):

   ```sql
   CREATE ROLE upgaming WITH LOGIN PASSWORD 'choose-a-strong-password';
   CREATE DATABASE upgaming OWNER upgaming;
   ```

2. Apply the migrations:

   ```bash
   npm run db:deploy
   ```

   (While changing the schema during development, use `npm run db:migrate` instead. It creates new migrations.)

3. Seed the base data: roles, sample categories and products, the Fonepay QR payment method (no QR yet), FAQs and a sample `WELCOME5` coupon:

   ```bash
   npm run db:seed
   ```

   The seed is safe to run again; it upserts. **Sample prices, costs and products are placeholders.** Review or delete them in the admin before going live.

The Prisma client is generated into `src/generated/prisma` (git-ignored). It is generated automatically by `npm install`, `npm run build`, `db:seed` and `admin:create`; you can also run `npm run db:generate` yourself. The `allowScripts` list in `package.json` lets newer npm versions run the install scripts this project needs (Prisma, esbuild, sharp, argon2).

---

## Admin account setup

There are no default admin credentials. Create the first account in one of two ways.

**Option A: command line (recommended)**

```bash
npm run admin:create -- --email owner@yourdomain.com --name "Store Owner" --role super_admin
```

You are prompted for the password; it is hidden and must be at least 12 characters. For automation, pass it in the `ADMIN_PASSWORD` environment variable instead. Running the command again for an existing email updates that user's role and password.

**Option B: during seeding.** Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, run `npm run db:seed`, then remove both variables.

Then sign in at `/login` and open `/admin`.

### Roles

| Role | Can do |
| --- | --- |
| `super_admin` | Everything, including managing staff accounts and viewing the audit log. |
| `admin` | Catalogue, orders, payments, refunds, customers, content, coupons, reports, expenses, settings. Cannot manage staff. |
| `support` | View and process orders, **verify payments**, add notes, view customers. No refunds, products, reports, costs or settings. (If only owners should confirm payments, remove `payments.verify` from this role in the `Role` table.) |
| `customer` | Storefront only; can see only their own orders. |

More staff can be added in **Admin → Settings → Staff** (super admin only).

---

## Running the development server

```bash
npm run dev
```

Open http://localhost:3000 (store) and http://localhost:3000/admin (dashboard).

Other useful scripts:

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests |
| `npm run test:integration` | Database integration tests (uses `DATABASE_URL`; **development database only**) |
| `npm run test:e2e` | Browser tests (starts the dev server if it is not running) |
| `npm run build` / `npm start` | Production build / server |

---

## First-run checklist for the business

1. **Admin → Payments:** upload your Fonepay QR image and enter the account name, ID and instructions, then activate it.
2. **Admin → Settings:** store name, contact details, social links, checkout options.
3. **Admin → Content:** homepage hero, banners, promotions, FAQs, testimonials, footer text. Review the **policy pages** (Privacy, Terms, Refund). They ship as templates and are **not legal advice**, so have them checked.
4. **Admin → Categories / Products:** check or replace the sample products. Set real selling prices and purchase costs, stock (empty = unlimited), the customer input fields (e.g. Player ID, Zone ID) and the delivery instructions.
5. **Admin → Coupons:** keep, edit or disable `WELCOME5`.
6. Testimonials: the seeded testimonial is **inactive** on purpose. Publish only genuine customer reviews.
7. Configure SMTP so customers receive order and password-reset emails.

---

## How orders work

```
Pending Payment ──(customer uploads screenshot + transaction ID)──▶ Pending Verification
Pending Verification ──(admin confirms payment received)──▶ Paid ──▶ Processing ──▶ Completed
Pending Verification ──(admin rejects)──▶ Rejected (or back to Pending Payment so the customer can re-submit)
Pending Payment / Pending Verification ──▶ Cancelled (stock and coupon use are released)
Paid / Processing / Completed ──(refund recorded)──▶ Refunded
```

- **An uploaded screenshot never marks an order as paid.** (Online payments via APINepal are the only automatic path, and only after server-side verification. See [Online payments](#online-payments-apinepal).) Only a staff member with the payment-verification permission can approve a payment, after ticking "I confirm the money was received". The approval is written to the audit log.
- The payment review screen warns about **duplicate screenshots** (same image hash) and **reused transaction IDs**.
- Prices, discounts and totals are always **recalculated on the server** from current database prices. Prices sent by the browser are ignored.
- Each checkout carries an idempotency key, so double-clicks or retries create only one order.
- Stock is reserved with conditional database updates when the order is placed, so the store can't sell more than it has. Stock is released if the order is cancelled or rejected.
- Every status change is stored with a timestamp and the staff member who made it. Notes can be **internal** or **visible to the customer**.
- Unpaid orders can be bulk-cancelled from **Admin → Orders** ("Cancel stale orders").

### Google sign-in

Customers can sign in or register with Google. Only Google-verified emails are accepted; an existing customer account with the same email is signed in, otherwise a customer account is created. Staff accounts must use their email and password.

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project, then **APIs & Services → OAuth consent screen**: External, app name, support email. Publish it (or add test users while testing).
2. **Credentials → Create credentials → OAuth client ID → Web application.** Authorized redirect URI: `APP_URL` + `/api/auth/google/callback`, e.g. `https://www.example.com/api/auth/google/callback`.
3. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` and restart. The button appears only when both are set.

If `APP_URL` changes (a new domain or tunnel link), update the redirect URI in Google too.

### Wrong player IDs are blocked

For games with a player-name check (Admin → product → Name check, needs `BOTUWA_API_KEY`), the product page looks the ID up as it is typed. If the game says no player has that ID, the page shows "Wrong ID", the buy button turns into "Fix Player ID", and the server refuses the order too (Buy now, cart checkout and the popup), so no one can pay for a wrong ID. If the lookup service can't answer, the order is allowed and the customer is asked to double-check. Games without a name check only get the format check (5–15 digits).

### Buying from a product page

"Buy now" needs a signed-in customer and opens a confirm popup: player details, package, delivery, total and the payment method. Contact details come from the account. With the wallet the order is paid at once; with online payment the Fonepay QR and bank-app buttons appear in the popup (eSewa/Khalti through APINepal's checkout), and once APINepal confirms the payment the popup shows "Processing" and opens the order. The manual QR method opens the order page for the screenshot upload as before. "Add to cart" and `/checkout` still allow guests while **Admin → Settings → Allow guest checkout** is ticked.

Tests for this flow run against local stand-ins for Google and APINepal: stop the dev server, then `npx playwright test -c playwright.gateway.config.ts --trace off`.

### Online payments (APINepal)

Optional automatic payments for Fonepay QR, eSewa and Khalti through [APINepal](https://apinepal.com/docs/api).

1. Create an APINepal account. Ideally, connect **your own** Fonepay / eSewa / Khalti merchant accounts in APINepal → Providers, so money settles straight into them.
2. Put the keys in the server's `.env`: `APINEPAL_SECRET_KEY` (`sk_test_…` first, then `sk_live_…`) and `APINEPAL_WEBHOOK_SECRET` (`whsec_…`). Restart the app.
3. In APINepal → Developers → Webhooks, register `https://<your-domain>/api/webhooks/apinepal`.
4. In **Admin → Payments**, check the setup panel and tick **Offer online payment to customers**.

How it works: the customer clicks **Pay online** on their order page and pays on APINepal's secure checkout. The order becomes **Paid automatically** only after the server:
- verifies the webhook signature (HMAC-SHA256, 5-minute replay window), **and**
- re-reads the payment from APINepal's API, **and**
- confirms the payment belongs to this order and the paid amount equals the order total.

A browser redirect is never trusted. Without a public webhook URL (e.g. on a laptop), payments are still confirmed by a background check every 15 seconds (payments started in the last 30 minutes), and when the customer returns or presses **Check again**. APINepal refuses non-public callback URLs, so on localhost the store sends no return URLs: the customer comes back to the order page themselves.

Payments that arrive for an order that is already cancelled or paid, or with the wrong amount, are **not** applied. They appear under **Admin → Payments → Online payments needing attention** for a refund or a manual decision. The manual QR + screenshot method stays available as a fallback.

### Automatic delivery (Botuwa)

Optional automatic top-ups for Free Fire (UniPin) and Mobile Legends (Smile One) through [Botuwa](https://botuwa.com/docs). Botuwa places each top-up on **your own** supplier account and charges a small fee per delivered order.

1. Create a Botuwa account and connect your UniPin / Smile One account (use a separate account for the shop and keep only a few days of balance in it). Do one test top-up in Botuwa's console to your own player ID.
2. Put the keys in the server's `.env`: `BOTUWA_API_KEY` (`mk_live_…`) and, optionally, `BOTUWA_WEBHOOK_SECRET` (`whsec_…`). Restart the app.
3. In Botuwa → API → Webhooks, register `https://<your-domain>/api/webhooks/botuwa` (optional: deliveries are also checked every 15 seconds).
4. For each product: put the **Botuwa product code** on every package (e.g. `UPFF115`), then set **Delivery → Automatic via Botuwa** and, if wanted, **Show player name before payment**. **Admin → Auto delivery** shows the code list and checks every package's code against Botuwa's catalogue.

How it works: when an order becomes **Paid**, each unit of each automatic item is saved as a supplier order and sent to Botuwa with a stable `Idempotency-Key`, and the order moves to **Processing**. Status is followed by webhook (signature verified, then the order is re-read from Botuwa's API) and by the background check. When every unit is delivered, the order becomes **Completed** with the player name and transaction number in the customer's message.

Safety:
- A request without a clear answer is re-sent with the **same** key, so it can never buy twice. A new purchase is only made when staff press **Retry** on a failed delivery. Where the supplier may have been charged (timeout / unknown result), Retry requires confirming the supplier history was checked.
- Failures, holds, missing product codes and orders that mix manual and automatic items stay **Processing** with an internal note, and are listed under **Admin → Auto delivery → Needs attention**.
- Without a Botuwa key, nothing is sent and paid orders wait for manual delivery.

### Automatic delivery (Karauti)

A second, optional automation service, chosen per product: [Karauti](https://karauti.com/docs) places each top-up on **your own** supplier account (UniPin, Smile.one, BDGamesBazar or NetEase) connected in its console, for a small fee per order. Useful for items such as the Free Fire Level Up Pass.

1. Create a Karauti account, connect your supplier account (Console → Connection) and do one test top-up in its console to your own player ID.
2. In Karauti → Settings → Secret Key, issue a key. Put `KARAUTI_MERCHANT_ID` and `KARAUTI_SECRET_KEY` (`sk_live_…`) in the server's `.env`; optionally `KARAUTI_WEBHOOK_SECRET` (`whsec_…`, Settings → Webhook). Restart the app.
3. In Karauti → Settings → Webhook, register `https://<your-domain>/api/webhooks/karauti` (optional: deliveries are also checked every 15 seconds).
4. **Admin → Auto delivery** lists the Karauti codes you can sell (only suppliers you have connected). Copy a code exactly (codes are case-sensitive) into each package's **Supplier product code**, then set the product's **Delivery → Automatic via Karauti**.

How it works: the same flow and safety rules as Botuwa. Each unit's reference is sent as Karauti's `order_id`; sending the same `order_id` again returns the first order, so a timeout or error never buys twice. Every request is signed with HMAC-SHA256 (merchant ID, timestamp, nonce, method, path, body hash). Karauti status `0` = processing, `1` = delivered, `2` / `11` / `23` = failed (with the reason for staff), `24` = still checking: never retried or refunded, it updates by itself. If Karauti refuses a re-sent order, the order is looked up first, so an order that did go through is never marked failed. Webhooks are verified with the `whsec_` secret, test payloads are ignored, and the order is always re-read from Karauti's API. After an authentication error the background check pauses Karauti for 5 minutes (Karauti locks an address out after repeated failures).

### Wallet (store credit)

Signed-in customers can keep money in an **UP Wallet** and pay orders from it instantly.

- **Adding money** (Account → Wallet) creates a *wallet top-up* order with no items. It is paid exactly like an order: online via APINepal (confirmed automatically) or by QR and screenshot (approved by staff). The money is added **only once the payment is confirmed**, and the top-up then completes by itself. Limits: NPR 10–50,000 per top-up, NPR 1,00,000 maximum balance, 3 unpaid top-ups at a time (`src/domain/wallet.ts`).
- **Paying**: choose **UP Wallet** at checkout, or press **Pay from your wallet** on an unpaid order. The order becomes Paid at once, and automatic delivery starts if the product uses it.
- **Refunds**: on an order, choose **Refund to → Customer's wallet** to give the money back instantly as balance. Refunding a *top-up* to the customer's bank takes that amount out of their wallet, so it only works while they still have it.
- **Adjustments**: **Admin → Customers → (customer) → Adjust balance**, with a reason. Needs the `wallet.manage` permission (owner and admins).
- **On/off**: **Admin → Payments → UP Wallet**. Turning it off stops new top-ups and wallet payments; balances stay.

How the money stays right: every change is one row in an append-only ledger (`WalletTransaction`) written in the same database transaction as the balance, with a unique key per event (`topup:<order>`, `purchase:<order>`, `refund:<refund>`, …), so nothing is applied twice. Each customer's wallet changes are locked one at a time, so the same money can't be spent twice, and the database refuses a negative balance. A paid top-up that was not credited (e.g. the server stopped) is credited by the background check.

Accounting: top-ups are **not revenue**. The money belongs to the customer until they spend it. Revenue is counted when an order is paid from the wallet. **Reports** show money added, money spent, and the total **balance owed to customers now**. Keep at least that much in your bank.

Note: a wallet that holds customers' money may be regulated in Nepal (Nepal Rastra Bank rules on stored value / e-money). This wallet is store credit only: no withdrawals and no transfers between customers. Check with your accountant or a lawyer before promoting it widely.

### Financial reports

**Admin → Reports**: daily, weekly or monthly sales, product-wise and order-wise sales, payment records, refunds and expenses, all exportable to CSV.

- **Revenue** counts only orders whose payment staff have verified, dated by the verification time. Pending payments are never revenue. Refunds are subtracted on the date they were recorded.
- **Profit = Revenue − Product cost − Recorded expenses** (refunds are subtracted from revenue). Product cost uses the purchase cost **as it was when the order was placed**.

---

## Testing

| Suite | Command | Covers |
| --- | --- | --- |
| Unit (17 tests) | `npm test` | Money formatting, coupon rules, totals, order status transitions, custom input-field validation, CSV injection protection |
| Integration (7 tests) | `npm run test:integration` | Real DB: server-side pricing ignores browser values, field validation, no overselling under 8 concurrent checkouts, stock release on cancel, idempotent duplicate submissions, atomic coupon usage limits, paid orders can't be cancelled by the customer |
| End-to-end (6 tests) | `npm run test:e2e` | Admin uploads the Fonepay QR; registered customer orders → uploads proof → admin verifies → processing → completed; guest order with rejected payment, re-submission, approval, refund and the refund showing in reports; double-clicking **Place order** creates exactly one order; access control (other customers and guests can't open orders or screenshots, non-staff can't open `/admin`); admin creates a product with custom input fields and the storefront enforces them |

The integration and e2e tests write data, so run them **against a development database only**. The e2e tests need the seeded catalogue and an admin account. The defaults are `admin@upgaming.test` / `AdminPass12345`, created with `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` or `admin:create`, or override them with `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD`. Global setup clears the rate-limit table before each run.

---

## Production deployment

### Quick setup on Ubuntu 24.04 (one command)

On a fresh Ubuntu 24.04 server (2 GB RAM or more) whose domain's A record points at it, run as root:

```bash
curl -fsSL https://raw.githubusercontent.com/sy8671877-wq/UPGAMINGSTORE/claude/vigilant-volta-2gzar2/scripts/server-setup.sh -o setup.sh
```

```bash
bash setup.sh
```

It asks for the domain (and, optionally, APINepal live keys in hidden prompts), then installs Node.js 24, PostgreSQL (official repository) and Caddy (automatic Let's Encrypt HTTPS), creates the database with a random password, writes `/srv/upgamingstore/.env` with fresh secrets (mode 600), builds the app, runs it as the `upgamingstore` systemd service on 127.0.0.1:3000, enables the firewall (SSH, 80, 443) and a daily backup to `/var/backups/upgaming` (14 days). Uploads live in `/var/lib/upgaming/storage`.

- **Move data from a development machine:** make `upgaming.dump` (`pg_dump --format=custom --no-owner --no-acl`) and `storage.tar.gz` (`tar -czf storage.tar.gz storage`), copy them to the server, then run `bash /srv/upgamingstore/scripts/server-import.sh upgaming.dump storage.tar.gz`. It backs up and replaces the server database.
- **Update to the latest code:** `bash /srv/upgamingstore/scripts/server-update.sh` (backs up the database first).
- **Logs:** `journalctl -u upgamingstore -f`. **Restart:** `systemctl restart upgamingstore`.

### Manual setup

The app is a standard Node.js server. A typical single-server setup:

1. **Server:** Linux VM (e.g. 2 vCPU / 2–4 GB RAM), Node 22, PostgreSQL 16 (on the same machine or managed), nginx or Caddy as reverse proxy with HTTPS (Let's Encrypt).
2. **Configure** `.env` with production values: a strong unique `SESSION_SECRET`, `APP_URL=https://yourdomain`, `TRUST_PROXY=true` (behind your proxy), SMTP settings, and `STORAGE_DIR` pointing to a persistent directory outside the app folder, e.g. `/var/lib/upgaming/storage`, owned by the app user.
3. **Build and migrate:**

   ```bash
   npm ci
   ```

   ```bash
   npm run db:deploy
   ```

   ```bash
   npm run build
   ```

   ```bash
   npm run db:seed        # first deployment only
   ```

   ```bash
   npm run admin:create -- --email you@yourdomain.com --name "Owner" --role super_admin
   ```

4. **Run** with a process manager, e.g. systemd:

   ```ini
   [Service]
   WorkingDirectory=/srv/upgamingstore
   EnvironmentFile=/srv/upgamingstore/.env
   ExecStart=/usr/bin/npm start
   Restart=always
   User=upgaming
   Environment=NODE_ENV=production PORT=3000
   ```

5. **Reverse proxy** (nginx example):

   ```nginx
   server {
     server_name yourdomain.com;
     client_max_body_size 10m;            # payment screenshots up to 5 MB
     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```

   Do **not** serve `STORAGE_DIR` directly from nginx: payment screenshots must go through the app's permission check.

6. **Updates:** `git pull && npm ci && npm run db:deploy && npm run build`, then restart the service.

Notes:

- Run **one app instance** with local-disk storage, or move uploads to shared/object storage (implement the `StorageProvider` interface in `src/server/storage/index.ts`) before running several instances.
- Production responses send HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a restrictive permissions policy. Session cookies are `HttpOnly`, `SameSite=Lax` and `Secure`.
- Serverless platforms (e.g. Vercel) need object storage for uploads, because their local disk is not persistent.

---

## Backup and recovery

Two things hold all business data: **the PostgreSQL database** and **the `STORAGE_DIR` folder** (product images, QR code, payment screenshots). Back up both.

**Updating the Mac copy:** `bash scripts/mac-update.sh` downloads the newest code from GitHub, copies it over the project (never `.env`, `.env.*` or `storage/`), then runs `npm install`, `npm run db:deploy` and `npm run build`. Start it again with `mac-start.sh`.

**Running from a Mac with a Cloudflare quick tunnel:** `bash scripts/mac-start.sh` checks Postgres, starts a new tunnel, writes its link to `APP_URL` in `.env`, prints the Google redirect URI to update in Google Cloud (a quick tunnel's link changes on every start), then runs `npm start`. Ctrl+C stops the website; the tunnel keeps running, so the next start keeps the same link (`--new-link` forces a new one).

**Own domain (named tunnel):** once the domain is Active in Cloudflare, run `bash scripts/mac-domain.sh uptopups.com` once. It logs in to Cloudflare, creates a tunnel called `upg`, points the domain and `www.` at it, and sets `PUBLIC_DOMAIN` and `APP_URL` in `.env`. From then on `mac-start.sh` always serves `https://<domain>` and Google Cloud never needs a new link. `www.` addresses redirect to the bare domain (`next.config.ts`).

**On a Mac:** `bash scripts/mac-backup.sh` saves the database, `storage/` and `.env` into one AES-256 password-protected disk image in `~/UPGamingBackups/`. Copy it to Google Drive, iCloud or a USB drive. Its `upgaming.dump` and `storage.tar.gz` are the files `scripts/server-import.sh` takes.

**Daily database backup** (cron example, keeps 30 days):

```bash
pg_dump --format=custom --file=/var/backups/upgaming/db-$(date +%F).dump "$DATABASE_URL_WITHOUT_SCHEMA_PARAM"
```

```bash
find /var/backups/upgaming -name 'db-*.dump' -mtime +30 -delete
```

(`pg_dump` does not accept Prisma's `?schema=public` suffix; remove it from the URL for backup commands.)

**Daily files backup:**

```bash
tar -czf /var/backups/upgaming/storage-$(date +%F).tar.gz -C /var/lib/upgaming storage
```

Copy backups **off the server** (another region, provider or an encrypted cloud bucket). Payment screenshots are personal financial data: encrypt off-site copies and restrict who can access them.

**Restore:**

1. Stop the app.
2. Restore the database into an empty database:

   ```bash
   pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL_WITHOUT_SCHEMA_PARAM" /var/backups/upgaming/db-YYYY-MM-DD.dump
   ```

3. Restore files:

   ```bash
   tar -xzf /var/backups/upgaming/storage-YYYY-MM-DD.tar.gz -C /var/lib/upgaming
   ```

4. Run `npm run db:deploy` (applies any newer migrations), then start the app.

**Test a restore** onto a separate machine regularly; a backup that has never been restored is not a backup. If the server is compromised, rotate `SESSION_SECRET`, the database password and SMTP credentials, and reset staff passwords.

---

## Security notes

- Passwords are hashed with **Argon2id**. Sessions are random tokens stored hashed in the database: 30 days for customers, 1 day for staff. Logging out or disabling a user revokes their sessions.
- Login is timing-equalised to avoid revealing which emails exist; password-reset tokens are hashed, single-use and expire after 1 hour.
- **Role-based access control:** every admin page and every admin action checks permissions on the server; hiding buttons is not relied upon.
- **Rate limits** (stored in the DB) on login, registration, password reset, checkout, payment submission, order lookup, coupon checks and the contact form.
- **Input validation** with Zod on every server action. Prisma uses parameterised queries; the one raw report query uses a whitelisted unit and bound parameters.
- **XSS:** React escapes output; admin-edited content is rendered as text, not HTML.
- **CSRF:** Server Actions reject cross-origin requests; cookies are `SameSite=Lax`.
- **Uploads:** only JPEG/PNG/WebP up to 5 MB, verified by decoding and re-encoding the image (which strips EXIF/GPS data), stored under random names. Payment screenshots live under `private/` and are served only to staff with `Cache-Control: no-store`.
- Purchase costs and profit are never sent to the storefront.
- Sensitive admin actions (payment approval/rejection, status changes, refunds, price/stock changes, settings, staff and customer changes, report exports) are recorded in **Admin → Audit log**.

---

## Adding automation later

Extension points that are already in the code:

| Future feature | Where to plug it in |
| --- | --- |
| Fonepay / eSewa / Khalti gateway | **APINepal is already integrated** (`src/server/payments/apinepal.ts`, `gateway.ts`, webhook at `src/app/api/webhooks/apinepal`). For another gateway, follow the same pattern: implement a client, store attempts in `GatewayPayment`, verify server-side, then apply through the same confirmation path. |
| Supplier / top-up API | **Botuwa and Karauti are integrated** (`src/server/fulfillment/botuwa.ts`, `karauti.ts`, adapters in `suppliers.ts`, flow in `auto-delivery.ts`, webhooks under `src/app/api/webhooks/`). For another service, add an adapter to `suppliers.ts`: one `SupplierOrder` row per unit, saved before the request, with an idempotent reference. |
| SMS / WhatsApp / push notifications | Subscribe to domain events (`order.created`, `order.status_changed`, `payment.submitted`, …) in `src/server/events/index.ts`. |
| Cloud file storage (S3/R2) | Implement the `Storage` interface in `src/server/storage/index.ts`. |

Products stay `MANUAL` until an admin switches them to automatic. The code contains no simulated gateway or supplier.

---

## Known limitations

- Email delivery needs SMTP settings; without them, emails only appear in the server log.
- Uploads use local disk by default (single-instance deployment; see Production notes).
- Sample products, prices, costs, policies and FAQs are placeholders to be reviewed by the business.
- No automatic payment verification or automatic top-ups, by design (see above).
