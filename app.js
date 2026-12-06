const games = [
  { id: "freefire", name: "Free Fire", currency: "Diamonds", glyph: "FF", colors: ["#9e3c28", "#e88946"] },
  { id: "pubg", name: "PUBG Mobile", currency: "UC", glyph: "UC", colors: ["#655331", "#b99b4c"] },
  { id: "ml", name: "Mobile Legends", currency: "Diamonds", glyph: "ML", colors: ["#31578e", "#7a66c4"] },
  { id: "hok", name: "Honor of Kings", currency: "Tokens", glyph: "王", colors: ["#63447d", "#c2806b"] },
  { id: "bloodstrike", name: "Blood Strike", currency: "Gold", glyph: "BS", colors: ["#863c47", "#d56c54"] },
  { id: "deltaforce", name: "Delta Force", currency: "Delta Coins", glyph: "ΔF", colors: ["#385e54", "#7c9f63"] },
  { id: "roblox", name: "Roblox", currency: "Robux", glyph: "R", colors: ["#9a363d", "#d96769"] }
];

const initialProducts = [
  { id: "ff-100", gameId: "freefire", amount: 100, price: 99, oldPrice: 120, badge: "PLAYER PICK", popular: true },
  { id: "ff-310", gameId: "freefire", amount: 310, price: 279, oldPrice: 310, badge: "SAVE 10%", popular: true },
  { id: "ff-520", gameId: "freefire", amount: 520, price: 449, oldPrice: 520, badge: "BEST VALUE", popular: true },
  { id: "pubg-60", gameId: "pubg", amount: 60, price: 125, oldPrice: 140, badge: "QUICK DROP", popular: true },
  { id: "pubg-325", gameId: "pubg", amount: 325, price: 599, oldPrice: 650, badge: "SAVE 8%", popular: true },
  { id: "pubg-660", gameId: "pubg", amount: 660, price: 1199, oldPrice: 1299, badge: "BEST VALUE", popular: true },
  { id: "ml-86", gameId: "ml", amount: 86, price: 149, oldPrice: 165, badge: "PLAYER PICK", popular: true },
  { id: "ml-172", gameId: "ml", amount: 172, price: 289, oldPrice: 315, badge: "SAVE 8%", popular: true },
  { id: "ml-257", gameId: "ml", amount: 257, price: 429, oldPrice: 480, badge: "BEST VALUE", popular: true },
  { id: "hok-80", gameId: "hok", amount: 80, price: 129, oldPrice: 145, badge: "QUICK DROP", popular: true },
  { id: "hok-240", gameId: "hok", amount: 240, price: 379, oldPrice: 420, badge: "SAVE 10%", popular: true },
  { id: "hok-400", gameId: "hok", amount: 400, price: 629, oldPrice: 690, badge: "BEST VALUE", popular: true },
  { id: "bs-100", gameId: "bloodstrike", amount: 100, price: 99, oldPrice: 115, badge: "PLAYER PICK", popular: true },
  { id: "bs-500", gameId: "bloodstrike", amount: 500, price: 449, oldPrice: 500, badge: "SAVE 10%", popular: true },
  { id: "bs-1000", gameId: "bloodstrike", amount: 1000, price: 879, oldPrice: 990, badge: "BEST VALUE", popular: true },
  { id: "df-60", gameId: "deltaforce", amount: 60, price: 119, oldPrice: 135, badge: "QUICK DROP", popular: true },
  { id: "df-300", gameId: "deltaforce", amount: 300, price: 549, oldPrice: 599, badge: "SAVE 8%", popular: true },
  { id: "df-680", gameId: "deltaforce", amount: 680, price: 1149, oldPrice: 1299, badge: "BEST VALUE", popular: true },
  { id: "rb-400", gameId: "roblox", amount: 400, price: 549, oldPrice: 599, badge: "PLAYER PICK", popular: true },
  { id: "rb-800", gameId: "roblox", amount: 800, price: 1049, oldPrice: 1199, badge: "SAVE 12%", popular: true },
  { id: "rb-1700", gameId: "roblox", amount: 1700, price: 2099, oldPrice: 2299, badge: "BEST VALUE", popular: true }
];

const storageKey = "up-gaming-store-demo-v1";
const paymentMethods = ["eSewa", "Khalti", "Fonepay", "IME Pay", "Bank transfer", "Card (Stripe demo)"];
const gameById = (id) => games.find((game) => game.id === id);
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);
const money = (value) => `NPR ${Number(value).toLocaleString("en-IN")}`;
const createId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const defaultState = () => ({ cart: [], orders: [], products: initialProducts.map((product) => ({ ...product })), coupon: null });

let state = loadState();
let activeFilter = "all";
let searchTerm = "";
let visibleProducts = 8;
let toastTimer;
let currentUser = null;
let adminTab = "products";

const productGrid = document.querySelector("#product-grid");
const dialog = document.querySelector("#app-dialog");
const dialogContent = document.querySelector("#dialog-content");
const cartDrawer = document.querySelector("#cart-drawer");
const overlay = document.querySelector("#overlay");
const toast = document.querySelector("#toast");

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!saved || typeof saved !== "object") return defaultState();
    const products = Array.isArray(saved.products) ? saved.products.filter(isValidProduct) : initialProducts.map((product) => ({ ...product }));
    const productIds = new Set(products.map((product) => product.id));
    return {
      products,
      cart: Array.isArray(saved.cart) ? saved.cart.filter((item) => productIds.has(item.productId) && Number.isInteger(item.quantity) && item.quantity > 0) : [],
      orders: Array.isArray(saved.orders) ? saved.orders.filter((order) => order && typeof order.id === "string").slice(0, 50) : [],
      coupon: saved.coupon && typeof saved.coupon.code === "string" && Number.isFinite(saved.coupon.percent) ? saved.coupon : null
    };
  } catch {
    return defaultState();
  }
}

function isValidProduct(product) {
  return product && typeof product.id === "string" && gameById(product.gameId) &&
    Number.isFinite(product.amount) && product.amount > 0 && Number.isFinite(product.price) && product.price >= 0;
}

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    showToast("Browser storage is unavailable. This change may not be saved.");
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function discountPercent(product) {
  return product.oldPrice > product.price ? Math.round((1 - product.price / product.oldPrice) * 100) : 0;
}

function filteredProducts() {
  const query = searchTerm.trim().toLowerCase();
  return state.products.filter((product) => {
    const game = gameById(product.gameId);
    const matchesFilter = activeFilter === "all" || (activeFilter === "offers" ? discountPercent(product) >= 8 : product.gameId === activeFilter);
    const matchesSearch = !query || `${game.name} ${game.currency} ${product.amount} ${product.badge}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });
}

function renderFilters() {
  const root = document.querySelector("#game-filters");
  const filters = [{ id: "all", label: "All games" }, { id: "offers", label: "Offers" }, ...games.map((game) => ({ id: game.id, label: game.name }))];
  root.replaceChildren();
  filters.forEach((filter) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `filter-chip${activeFilter === filter.id ? " is-active" : ""}`;
    button.textContent = filter.label;
    button.setAttribute("aria-pressed", String(activeFilter === filter.id));
    button.addEventListener("click", () => {
      activeFilter = filter.id;
      visibleProducts = 8;
      renderFilters();
      renderProducts();
    });
    root.append(button);
  });
}

function renderProducts() {
  const products = filteredProducts();
  const shown = products.slice(0, visibleProducts);
  document.querySelector("#catalog-result-count").textContent = `${products.length} packages`;
  document.querySelector("#catalog-title").textContent = activeFilter === "offers" ? "Special offers" : activeFilter === "all" ? "Popular right now" : `${gameById(activeFilter)?.name || "Game"} top-ups`;
  productGrid.replaceChildren();
  if (!shown.length) {
    productGrid.innerHTML = `<div class="no-results"><strong>No top-ups found.</strong>Try another search or choose a different game.</div>`;
  } else {
    shown.forEach((product, index) => {
      const game = gameById(product.gameId);
      const discount = discountPercent(product);
      const card = document.createElement("article");
      card.className = "product-card";
      card.style.animationDelay = `${Math.min(index * 35, 280)}ms`;
      card.innerHTML = `
        <div class="product-art" style="--art-a:${game.colors[0]};--art-b:${game.colors[1]}">
          <span class="product-badge">${escapeHTML(product.badge || "TOP-UP")}</span>
          <span class="art-glyph">${escapeHTML(game.glyph)}</span>
          <span class="art-caption">${escapeHTML(game.name.toUpperCase())} / ${escapeHTML(game.currency.toUpperCase())}</span>
        </div>
        <div class="product-content">
          <div class="product-title-line"><h3>${escapeHTML(game.name)}</h3></div>
          <p class="product-subtitle">${Number(product.amount).toLocaleString("en-IN")} ${escapeHTML(game.currency)}</p>
          <div class="product-price-line"><strong class="product-price">${money(product.price)}</strong><span class="product-old-price">${product.oldPrice > product.price ? money(product.oldPrice) : ""}</span><span class="product-discount">${discount ? `−${discount}%` : ""}</span></div>
          <button class="buy-button" type="button" data-add-product="${escapeHTML(product.id)}">Buy now <span>↗</span></button>
        </div>`;
      productGrid.append(card);
    });
  }
  const more = document.querySelector("#view-more");
  more.hidden = products.length <= visibleProducts;
}

function addToCart(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) {
    showToast("That top-up is no longer available.");
    return;
  }
  const entry = state.cart.find((item) => item.productId === productId);
  if (entry) entry.quantity += 1;
  else state.cart.push({ productId, quantity: 1 });
  saveState();
  renderCart();
  showToast(`${product.amount.toLocaleString("en-IN")} ${gameById(product.gameId).currency} added to your cart.`);
}

function renderCart() {
  const count = state.cart.reduce((total, item) => total + item.quantity, 0);
  document.querySelector("#cart-count").textContent = String(count);
  document.querySelector("#drawer-cart-count").textContent = `(${count})`;
  const cartRoot = document.querySelector("#cart-items");
  cartRoot.replaceChildren();
  state.cart.forEach((item) => {
    const product = state.products.find((candidate) => candidate.id === item.productId);
    const game = product && gameById(product.gameId);
    if (!product || !game) return;
    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `<span class="cart-item-art" style="background:linear-gradient(135deg,${game.colors[0]},${game.colors[1]})">${escapeHTML(game.glyph)}</span><span class="cart-item-copy"><strong>${escapeHTML(game.name)} · ${Number(product.amount).toLocaleString("en-IN")} ${escapeHTML(game.currency)}</strong><span class="quantity-control"><button type="button" data-cart-quantity="${escapeHTML(product.id)}" data-quantity-change="-1" aria-label="Decrease quantity">−</button><b>${item.quantity}</b><button type="button" data-cart-quantity="${escapeHTML(product.id)}" data-quantity-change="1" aria-label="Increase quantity">＋</button></span></span><span class="cart-item-price">${money(product.price * item.quantity)}<br /><button class="remove-item" type="button" data-remove-item="${escapeHTML(product.id)}">Remove</button></span>`;
    cartRoot.append(row);
  });
  const empty = state.cart.length === 0;
  document.querySelector("#cart-empty").hidden = !empty;
  document.querySelector("#cart-footer").hidden = empty;
  document.querySelector("#cart-subtotal").textContent = money(cartSubtotal());
}

function cartSubtotal() {
  return state.cart.reduce((total, item) => {
    const product = state.products.find((candidate) => candidate.id === item.productId);
    return total + (product ? product.price * item.quantity : 0);
  }, 0);
}

function showCart() {
  overlay.hidden = false;
  cartDrawer.hidden = false;
  document.querySelector("#cart-trigger").setAttribute("aria-expanded", "true");
  document.querySelector('[data-close]', cartDrawer).focus();
}

function hideCart() {
  cartDrawer.hidden = true;
  if (dialog.open) return;
  overlay.hidden = true;
  document.querySelector("#cart-trigger").setAttribute("aria-expanded", "false");
}

function openDialog(content, focusSelector = "button, input, select") {
  hideCart();
  overlay.hidden = true;
  dialogContent.innerHTML = content;
  dialog.showModal();
  dialog.querySelector(focusSelector)?.focus();
}

function closeDialog() {
  if (dialog.open) dialog.close();
  dialogContent.replaceChildren();
}

function paymentOptions() {
  return `<div class="payment-choice-grid">${paymentMethods.map((method, index) => `<label class="payment-choice"><input type="radio" name="payment" value="${escapeHTML(method)}" ${index === 0 ? "checked" : ""} />${escapeHTML(method)}</label>`).join("")}</div>`;
}

function openCheckout() {
  if (!state.cart.length) {
    showToast("Add a top-up to your cart first.");
    return;
  }
  const subtotal = cartSubtotal();
  const discount = state.coupon ? Math.round(subtotal * state.coupon.percent / 100) : 0;
  const total = subtotal - discount;
  openDialog(`
    <p class="eyebrow">LAST STEP / POWER UP</p><h2>Checkout</h2><p class="dialog-copy">Enter customer and in-game details, then submit for manual Fonepay verification.</p>
    <form class="dialog-form" id="checkout-form">
      <div class="checkout-contact-grid">
        <label>Full name<input name="customerName" required minlength="2" maxlength="80" autocomplete="name" placeholder="Your name" /></label>
        <label>Phone number<input name="phone" required minlength="7" maxlength="20" autocomplete="tel" placeholder="+977 98..." /></label>
      </div>
      <label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" /></label>
      <label>Player ID<input name="playerId" required minlength="3" maxlength="40" autocomplete="off" placeholder="Your in-game player ID" /></label>
      <label>Game region<select name="region"><option>Nepal</option><option>South Asia</option><option>Global</option><option>Other</option></select></label>
      <label>Payment method</label>${paymentOptions()}
      <div class="fonepay-submission">
        <div class="fonepay-placeholder" aria-label="Fonepay QR placeholder"><span>Fonepay QR</span><b>UP</b><small>Admin-configured in production</small></div>
        <div>
          <label>Transaction reference<input name="transactionRef" required maxlength="80" autocomplete="off" placeholder="Reference / voucher number" /></label>
          <label>Payment screenshot<input name="paymentScreenshot" type="file" accept="image/jpeg,image/png,image/webp" /></label>
          <p class="field-hint">Upload a clear screenshot only. The business administrator manually verifies it.</p>
        </div>
      </div>
      ${state.coupon ? `<div class="demo-notice">Coupon ${escapeHTML(state.coupon.code)} applied: ${state.coupon.percent}% off this demo order.</div>` : ""}
      <div class="checkout-summary"><div><span>Subtotal</span><strong>${money(subtotal)}</strong></div>${discount ? `<div><span>Discount</span><strong>−${money(discount)}</strong></div>` : ""}<div><span>Total</span><strong>${money(total)}</strong></div></div>
      <button class="primary-button" type="submit">Submit order for verification <span>↗</span></button>
    </form>
    <p class="demo-notice">This preview stores no real payment files or customer data on a server. A production system must securely store screenshots and only allow authorized administrators to view them.</p>`);
}

function placeOrder(form) {
  if (form.dataset.submitted === "true") return;
  const formData = new FormData(form);
  const customerName = String(formData.get("customerName") || "").trim();
  const email = String(formData.get("email") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  const playerId = String(formData.get("playerId") || "").trim();
  const transactionRef = String(formData.get("transactionRef") || "").trim();
  if (customerName.length < 2 || email.length < 5 || phone.length < 7) {
    showToast("Enter valid customer contact details.");
    return;
  }
  if (playerId.length < 3) {
    form.elements.playerId.focus();
    showToast("Enter a valid player ID to continue.");
    return;
  }
  if (!transactionRef) {
    form.elements.transactionRef.focus();
    showToast("Enter your payment transaction reference.");
    return;
  }
  const subtotal = cartSubtotal();
  const discount = state.coupon ? Math.round(subtotal * state.coupon.percent / 100) : 0;
  const paymentMethod = String(formData.get("payment"));
  const screenshot = formData.get("paymentScreenshot");
  const order = {
    id: createId("UP"),
    items: state.cart.map((item) => ({ ...item })),
    customerName,
    email,
    phone,
    playerId,
    region: String(formData.get("region")),
    payment: paymentMethod,
    transactionRef,
    screenshotName: screenshot instanceof File && screenshot.name ? screenshot.name : "",
    total: subtotal - discount,
    status: "Pending Verification",
    createdAt: new Date().toISOString()
  };
  form.dataset.submitted = "true";
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  state.orders.unshift(order);
  state.orders = state.orders.slice(0, 50);
  state.cart = [];
  state.coupon = null;
  saveState();
  renderCart();
  renderProducts();
  closeDialog();
  showToast(`Demo order ${order.id} created. No payment was taken.`);
  openOrders();
}

function openAccount() {
  const userName = currentUser ? escapeHTML(currentUser.name) : "";
  openDialog(`<p class="eyebrow">PLAYER ACCOUNT</p><h2>${currentUser ? `Hey, ${userName}.` : "Welcome back."}</h2><p class="dialog-copy">${currentUser ? "Your demo account is active for this browser session." : "Sign in or create an account to keep your orders together."}</p>
    ${currentUser ? `<div class="track-order-card"><strong>Signed in as ${userName}</strong><p>This preview keeps account details in memory only. Passwords are not stored.</p></div><button class="outline-button" id="sign-out" type="button" style="margin-top:12px">Sign out</button><button class="primary-button" id="account-orders" type="button" style="margin:12px 0 0 8px">Order history <span>↗</span></button>` : accountForm("signin")}
    <p class="demo-notice">Account actions in this browser preview are simulated. Real authentication needs a secure server.</p>`);
}

function accountForm(mode) {
  const registering = mode === "register";
  return `<form class="dialog-form" id="account-form" data-mode="${mode}">
    ${registering ? `<label>Your name<input name="name" required minlength="2" maxlength="60" autocomplete="name" placeholder="Player name" /></label>` : ""}
    <label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" /></label>
    <label>Password<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="${registering ? "new-password" : "current-password"}" placeholder="At least 8 characters" /></label>
    <button class="primary-button" type="submit">${registering ? "Create demo account" : "Sign in"} <span>↗</span></button>
  </form><p class="dialog-switch">${registering ? "Already have an account?" : "New around here?"} <button type="button" data-account-mode="${registering ? "signin" : "register"}">${registering ? "Sign in" : "Create account"}</button></p>`;
}

function openOrders() {
  const ordersMarkup = state.orders.length ? state.orders.map((order) => {
    const summary = order.items.map((item) => {
      const product = state.products.find((candidate) => candidate.id === item.productId);
      if (!product) return "Updated item";
      const game = gameById(product.gameId);
      return `${game.name} ${Number(product.amount).toLocaleString("en-IN")} × ${item.quantity}`;
    }).join(", ");
    return `<article class="order-record"><div><strong>${escapeHTML(order.id)}</strong><span class="status-pill">${escapeHTML(order.status)}</span></div><p>${escapeHTML(summary)}</p><div><span>Player ID: ${escapeHTML(order.playerId)}</span><strong>${money(order.total)}</strong></div><span>${new Date(order.createdAt).toLocaleString()}</span></article>`;
  }).join("") : `<div class="track-order-card"><strong>No orders yet.</strong><p>Your demo orders will show up here after checkout.</p></div>`;
  openDialog(`<p class="eyebrow">PLAYER ACCOUNT</p><h2>Order history</h2><p class="dialog-copy">Recent orders placed in this browser preview.</p>${ordersMarkup}<button class="outline-button" type="button" data-open-track style="margin-top:13px">Track an order</button><p class="demo-notice">Order records are stored locally in this browser. They are not fulfilled or shared with a game publisher.</p>`);
}

function openTrack() {
  openDialog(`<p class="eyebrow">ORDER SUPPORT</p><h2>Track an order</h2><p class="dialog-copy">Enter the reference shown in your order history.</p><form class="dialog-form" id="track-form"><label>Order reference<input name="orderId" required placeholder="UP-123ABC" /></label><button class="primary-button" type="submit">Find order <span>↗</span></button></form><div id="track-result"></div><p class="demo-notice">Tracking here searches only local demo orders from this browser.</p>`);
}

function showTrackedOrder(orderId) {
  const order = state.orders.find((entry) => entry.id.toLowerCase() === orderId.toLowerCase().trim());
  const result = document.querySelector("#track-result");
  if (!order) {
    result.innerHTML = `<p class="demo-notice">No matching order in this browser. Check the reference and try again.</p>`;
    return;
  }
  result.innerHTML = `<article class="order-record"><div><strong>${escapeHTML(order.id)}</strong><span class="status-pill">${escapeHTML(order.status)}</span></div><p>Demo status: waiting for secure payment and supplier integration.</p><span>${new Date(order.createdAt).toLocaleString()}</span></article>`;
}

function renderAdmin() {
  const totals = state.orders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const productRows = state.products.map((product) => {
    const game = gameById(product.gameId);
    return `<tr><td>${escapeHTML(game.name)} · ${Number(product.amount).toLocaleString("en-IN")}</td><td>${money(product.price)}</td><td><button type="button" data-edit-product="${escapeHTML(product.id)}">Edit</button> <button type="button" data-delete-product="${escapeHTML(product.id)}">Delete</button></td></tr>`;
  }).join("");
  const orderRows = state.orders.map((order) => `<tr><td>${escapeHTML(order.id)}</td><td>${escapeHTML(order.playerId)}</td><td>${money(order.total)}</td><td>${escapeHTML(order.status)}</td></tr>`).join("");
  const content = adminTab === "products" ? `<button class="outline-button" type="button" id="add-product" style="margin:0 0 8px">＋ Add product</button><div style="overflow:auto"><table class="admin-table"><thead><tr><th>Package</th><th>Price</th><th>Manage</th></tr></thead><tbody>${productRows || `<tr><td colspan="3">No products. Add a package above.</td></tr>`}</tbody></table></div>` :
    adminTab === "orders" ? `<div style="overflow:auto"><table class="admin-table"><thead><tr><th>Order</th><th>Player</th><th>Total</th><th>Status</th></tr></thead><tbody>${orderRows || `<tr><td colspan="4">No demo orders yet.</td></tr>`}</tbody></table></div>` :
    adminTab === "users" ? `<div class="track-order-card"><strong>Account management preview</strong><p>No account records are collected in this browser demo. Production user management belongs behind authenticated server-side admin permissions.</p></div>` :
    `<form class="dialog-form" id="coupon-form"><label>Coupon code<input name="code" required maxlength="20" value="${escapeHTML(state.coupon?.code || "")}" placeholder="UPSTART" /></label><label>Discount percent<input name="percent" type="number" min="1" max="80" value="${state.coupon?.percent || 10}" required /></label><button class="primary-button" type="submit">${state.coupon ? "Update coupon" : "Create coupon"} <span>↗</span></button><button class="outline-button" id="remove-coupon" type="button">Remove coupon</button></form><p class="demo-notice">${state.coupon ? `Active local coupon: ${escapeHTML(state.coupon.code)} (${state.coupon.percent}% off).` : "Coupons are created locally and apply to demo checkout only."}</p>`;
  dialogContent.innerHTML = `<p class="eyebrow">STORE TOOLS / DEMO</p><h2>Admin dashboard</h2><p class="dialog-copy">A local interface preview. It has no server-side access control.</p><div class="admin-stats"><div class="admin-stat"><span>Catalog items</span><strong>${state.products.length}</strong></div><div class="admin-stat"><span>Demo orders</span><strong>${state.orders.length}</strong></div><div class="admin-stat"><span>Order value</span><strong>${money(totals)}</strong></div></div><div class="admin-tabs">${[["products", "Products"], ["orders", "Orders"], ["users", "Users"], ["coupons", "Coupons"]].map(([key, label]) => `<button class="admin-tab${adminTab === key ? " is-active" : ""}" type="button" data-admin-tab="${key}">${label}</button>`).join("")}</div>${content}<p class="demo-notice">Never expose admin tools in a public production frontend without server-side authentication, authorization, audit logging, and validated APIs.</p>`;
}

function openAdmin() {
  adminTab = "products";
  openDialog(`<div id="admin-root"></div>`);
  renderAdmin();
}

function openProductForm(product = null) {
  const item = product || { gameId: games[0].id, amount: "", price: "", oldPrice: "", badge: "NEW PACKAGE" };
  const options = games.map((game) => `<option value="${game.id}" ${item.gameId === game.id ? "selected" : ""}>${escapeHTML(game.name)}</option>`).join("");
  openDialog(`<p class="eyebrow">CATALOG MANAGEMENT</p><h2>${product ? "Edit package" : "Add package"}</h2><form class="dialog-form" id="product-form" data-product-id="${escapeHTML(product?.id || "")}">
    <label>Game<select name="gameId">${options}</select></label>
    <label>Amount<input name="amount" type="number" min="1" max="10000000" required value="${item.amount}" /></label>
    <label>Price (NPR)<input name="price" type="number" min="0" max="10000000" required value="${item.price}" /></label>
    <label>Original price (NPR)<input name="oldPrice" type="number" min="0" max="10000000" value="${item.oldPrice || ""}" /></label>
    <label>Badge<input name="badge" maxlength="24" value="${escapeHTML(item.badge || "")}" /></label>
    <button class="primary-button" type="submit">${product ? "Save changes" : "Add product"} <span>↗</span></button>
  </form><p class="demo-notice">Catalog changes are stored only in this browser.</p>`);
}

function switchAccountMode(mode) {
  const form = document.querySelector("#account-form");
  if (form) form.outerHTML = accountForm(mode);
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("button, [data-open-orders], [data-open-track]");
  if (!target) return;
  if (target.matches("[data-add-product]")) addToCart(target.dataset.addProduct);
  else if (target.matches("[data-cart-quantity]")) {
    const item = state.cart.find((cartItem) => cartItem.productId === target.dataset.cartQuantity);
    if (!item) return;
    item.quantity += Number(target.dataset.quantityChange);
    if (item.quantity <= 0) state.cart = state.cart.filter((cartItem) => cartItem.productId !== item.productId);
    saveState();
    renderCart();
  }
  else if (target.matches("[data-remove-item]")) {
    state.cart = state.cart.filter((item) => item.productId !== target.dataset.removeItem);
    saveState();
    renderCart();
  } else if (target.id === "cart-trigger") showCart();
  else if (target.matches("[data-close]")) {
    closeDialog();
    hideCart();
  } else if (target.id === "checkout-trigger") openCheckout();
  else if (target.matches("[data-account-mode]")) switchAccountMode(target.dataset.accountMode);
  else if (target.matches("[data-open-account]") || target.id === "account-trigger") openAccount();
  else if (target.matches("[data-open-orders]") || target.id === "account-orders") openOrders();
  else if (target.matches("[data-open-track]")) openTrack();
  else if (target.id === "admin-trigger") openAdmin();
  else if (target.matches("[data-admin-tab]")) {
    adminTab = target.dataset.adminTab;
    renderAdmin();
  } else if (target.id === "add-product") openProductForm();
  else if (target.matches("[data-edit-product]")) {
    const product = state.products.find((item) => item.id === target.dataset.editProduct);
    if (product) openProductForm(product);
  } else if (target.matches("[data-delete-product]")) {
    const id = target.dataset.deleteProduct;
    state.products = state.products.filter((product) => product.id !== id);
    state.cart = state.cart.filter((item) => item.productId !== id);
    saveState();
    renderProducts();
    renderCart();
    renderAdmin();
    showToast("Package removed from the local catalog.");
  } else if (target.id === "remove-coupon") {
    state.coupon = null;
    saveState();
    renderAdmin();
    showToast("Demo coupon removed.");
  } else if (target.id === "sign-out") {
    currentUser = null;
    openAccount();
    showToast("Signed out of this demo session.");
  } else if (target.matches("[data-filter-offers]")) {
    activeFilter = "offers";
    renderFilters();
    renderProducts();
    document.querySelector("#games").scrollIntoView({ behavior: "smooth" });
  } else if (target.classList.contains("announcement-close")) {
    target.closest(".announcement").remove();
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === "checkout-form") placeOrder(form);
  else if (form.id === "track-form") showTrackedOrder(String(new FormData(form).get("orderId") || ""));
  else if (form.id === "account-form") {
    const data = new FormData(form);
    const email = String(data.get("email") || "").trim().toLowerCase();
    const mode = form.dataset.mode;
    currentUser = { name: mode === "register" ? String(data.get("name")).trim() : email.split("@")[0], email };
    openAccount();
    showToast(mode === "register" ? "Demo account created for this session." : "Signed in to this demo session.");
  } else if (form.id === "product-form") {
    const data = new FormData(form);
    const oldPrice = Number(data.get("oldPrice")) || Number(data.get("price"));
    const product = {
      id: form.dataset.productId || createId("PKG"),
      gameId: String(data.get("gameId")),
      amount: Number(data.get("amount")),
      price: Number(data.get("price")),
      oldPrice,
      badge: String(data.get("badge") || "TOP-UP").trim().slice(0, 24)
    };
    if (!isValidProduct(product)) {
      showToast("Check the game, package amount, and price.");
      return;
    }
    const index = state.products.findIndex((item) => item.id === product.id);
    if (index < 0) state.products.unshift(product);
    else state.products[index] = product;
    saveState();
    renderProducts();
    renderCart();
    closeDialog();
    openAdmin();
    showToast(index < 0 ? "Package added to the local catalog." : "Package details updated.");
  } else if (form.id === "coupon-form") {
    const data = new FormData(form);
    const code = String(data.get("code") || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const percent = Number(data.get("percent"));
    if (!code || percent < 1 || percent > 80) {
      showToast("Enter a code and a discount between 1% and 80%.");
      return;
    }
    state.coupon = { code, percent };
    saveState();
    renderAdmin();
    showToast(`Demo coupon ${code} saved.`);
  }
});

document.querySelector("#product-search").addEventListener("input", (event) => {
  searchTerm = event.target.value;
  visibleProducts = 8;
  renderProducts();
});
document.querySelector("#view-more").addEventListener("click", () => {
  visibleProducts += 8;
  renderProducts();
});
document.querySelector("#cart-trigger").setAttribute("aria-expanded", "false");
document.querySelector("#account-trigger").setAttribute("aria-haspopup", "dialog");
document.querySelector("#cart-trigger").setAttribute("aria-haspopup", "dialog");
document.querySelector(".announcement-close").addEventListener("click", (event) => event.currentTarget.closest(".announcement").remove());

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) closeDialog();
});
dialog.addEventListener("close", () => {
  if (cartDrawer.hidden) overlay.hidden = true;
});
overlay.addEventListener("click", () => {
  if (dialog.open) closeDialog();
  hideCart();
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    document.querySelector("#product-search").focus();
  }
  if (event.key === "Escape" && !dialog.open) hideCart();
});

renderFilters();
renderProducts();
renderCart();
