# UP Gaming Store

A responsive, original gaming top-up storefront preview built with semantic HTML, CSS, and browser JavaScript. The interface includes seven game catalogs, search and filters, a cart, a simulated checkout, local order history and tracking, account forms, and a browser-local admin dashboard.

## Run locally

Open `index.html` in a modern browser, or serve this folder with any static web server. There is no build step or package installation.

## Store preview features

- Browse Free Fire, PUBG Mobile, Mobile Legends, Honor of Kings, Blood Strike, Delta Force, and Roblox packages.
- Search products, filter by game or offers, and add packages to a cart.
- Complete a simulated checkout using a player ID, region, and a displayed payment choice.
- View locally saved demo orders and look them up by reference.
- Use the account and admin interfaces to preview common storefront flows.
- Add, update, or remove catalog packages and create a local discount coupon in the demo admin view.
- Adjust cart quantities and submit a manual Fonepay-style verification form.

The cart, demo products, coupon, and order records use this browser's local storage. Account forms only simulate signing in for the current page session; passwords are not stored.

## Important production boundary

This project is a frontend concept, not a production commerce system. It does not connect to Stripe, eSewa, Khalti, Fonepay, IME Pay, a bank, a game-credit supplier, a PostgreSQL database, or a server. Demo orders do not take payment or deliver game credits. The browser-visible admin tools are intentionally not secure and must not be used to manage real customers or orders.

A production implementation needs a maintained application stack (for example Next.js/React with Tailwind and a Node.js API), server-side authentication and role checks, PostgreSQL or Supabase persistence, validated APIs, CSRF/session protections, rate limits, audit logging, trusted payment-provider integrations with verified webhooks, and an authorized top-up supplier. Never trust client-submitted prices, coupon values, payment state, or admin permissions. Confirm local gateway and Stripe availability and merchant requirements before integration.

Package names, prices, discounts, reviews, ratings, and player counts on this page are illustrative demo content and should be replaced with verified information before commercial use.
