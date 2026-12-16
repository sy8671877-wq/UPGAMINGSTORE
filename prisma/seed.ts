/**
 * Seeds roles, categories, a starter catalog, the Fonepay QR payment method and homepage content.
 * Safe to re-run: existing rows (matched by unique keys) are left untouched.
 *
 * ALL prices/costs below are SAMPLE values. Review every product in /admin/products before going live.
 */
import { hash } from "@node-rs/argon2";
import { prisma } from "../scripts/prisma-script-client";
import { DEFAULT_ROLES } from "../src/server/auth/permissions";

const npr = (n: number) => Math.round(n * 100);

type SeedPackage = { name: string; price: number; compareAt?: number; cost: number; stock?: number | null };
type SeedField = {
  key: string; label: string; type?: "TEXT" | "NUMBER" | "SELECT"; placeholder?: string; helpText?: string;
  isRequired?: boolean; minLength?: number; maxLength?: number; pattern?: string; patternError?: string; options?: string[];
};

const PLAYER_ID: SeedField = {
  key: "player_id", label: "Player ID", type: "NUMBER", placeholder: "e.g. 1234567890",
  helpText: "Open your in-game profile — the numeric ID is shown under your name.", minLength: 5, maxLength: 15,
};

const catalog: {
  category: string; name: string; slug: string; short: string; description: string; accent: string;
  featured?: boolean; popular?: boolean; instructions?: string; delivery?: string; fields: SeedField[]; packages: SeedPackage[];
}[] = [
  {
    category: "game-top-ups", name: "Free Fire Diamonds", slug: "free-fire-diamonds", accent: "#f97316", featured: true, popular: true,
    short: "Top up Free Fire diamonds using your Player ID.",
    description: "Diamonds are delivered directly to your Free Fire account using your Player ID. No login or password is ever required.",
    instructions: "Enter the Player ID exactly as shown in your Free Fire profile. We never ask for your password.",
    delivery: "Usually 10–30 minutes after payment verification",
    fields: [PLAYER_ID],
    packages: [
      { name: "25 Diamonds", price: 35, cost: 28 }, { name: "50 Diamonds", price: 65, cost: 54 },
      { name: "115 Diamonds", price: 140, cost: 118 }, { name: "240 Diamonds", price: 285, compareAt: 300, cost: 240 },
      { name: "610 Diamonds", price: 699, compareAt: 750, cost: 600 }, { name: "1240 Diamonds", price: 1399, cost: 1215 },
      { name: "Weekly Membership", price: 230, cost: 195 }, { name: "Monthly Membership", price: 1099, cost: 960 },
    ],
  },
  {
    category: "game-top-ups", name: "PUBG Mobile UC", slug: "pubg-mobile-uc", accent: "#eab308", featured: true, popular: true,
    short: "Unknown Cash for PUBG Mobile, delivered to your Character ID.",
    description: "Buy PUBG Mobile UC for Royale Pass, outfits and crates. Delivered to your Character ID — no login required.",
    instructions: "Use your Character ID from the PUBG Mobile profile screen (not your nickname).",
    delivery: "Usually 10–30 minutes after payment verification",
    fields: [{ ...PLAYER_ID, label: "Character ID", placeholder: "e.g. 5123456789" }],
    packages: [
      { name: "60 UC", price: 135, cost: 115 }, { name: "325 UC", price: 650, compareAt: 690, cost: 570 },
      { name: "660 UC", price: 1299, cost: 1140 }, { name: "1800 UC", price: 3299, compareAt: 3499, cost: 2900 },
      { name: "3850 UC", price: 6499, cost: 5750 },
    ],
  },
  {
    category: "game-top-ups", name: "Mobile Legends Diamonds", slug: "mobile-legends-diamonds", accent: "#3b82f6", featured: true, popular: true,
    short: "MLBB diamonds via User ID + Zone ID.",
    description: "Mobile Legends: Bang Bang diamonds for skins, heroes and passes. Requires both your User ID and Zone ID.",
    instructions: "Find both IDs by tapping your avatar: User ID first, Zone ID in brackets, e.g. 12345678 (1234).",
    delivery: "Usually 10–30 minutes after payment verification",
    fields: [
      { ...PLAYER_ID, label: "User ID", placeholder: "e.g. 12345678" },
      { key: "zone_id", label: "Zone ID", type: "NUMBER", placeholder: "e.g. 1234", helpText: "The number in brackets next to your User ID.", minLength: 3, maxLength: 6 },
    ],
    packages: [
      { name: "86 Diamonds", price: 175, cost: 150 }, { name: "172 Diamonds", price: 345, cost: 300 },
      { name: "257 Diamonds", price: 510, compareAt: 540, cost: 445 }, { name: "706 Diamonds", price: 1375, cost: 1210 },
      { name: "Weekly Diamond Pass", price: 245, cost: 210 },
    ],
  },
  {
    category: "game-top-ups", name: "Honor of Kings Tokens", slug: "honor-of-kings-tokens", accent: "#a855f7", popular: true,
    short: "Honor of Kings tokens by Player ID.",
    description: "Top up Honor of Kings tokens for skins and battle passes using your Player ID.",
    delivery: "Usually 15–45 minutes after payment verification",
    fields: [PLAYER_ID],
    packages: [{ name: "80 Tokens", price: 145, cost: 122 }, { name: "240 Tokens", price: 420, cost: 360 }, { name: "400 Tokens", price: 690, cost: 600 }],
  },
  {
    category: "gift-cards", name: "Roblox Gift Card", slug: "roblox-gift-card", accent: "#ef4444", featured: true,
    short: "Digital Roblox gift card codes (Global).",
    description: "A Roblox gift card code that you redeem yourself at roblox.com/redeem. The code is sent to you in your order's delivery note.",
    instructions: "We send the code in your order page once delivered. Redeem it at roblox.com/redeem.",
    delivery: "Usually within 1 hour after payment verification",
    fields: [{ key: "roblox_username", label: "Roblox username", type: "TEXT", placeholder: "Your Roblox username", helpText: "Used only to identify your order.", minLength: 3, maxLength: 20, pattern: "^[A-Za-z0-9_]+$", patternError: "Usernames contain letters, numbers and underscores only." }],
    packages: [
      { name: "USD 10 (800 Robux)", price: 1650, cost: 1450, stock: 10 },
      { name: "USD 25 (2,000 Robux)", price: 4050, cost: 3600, stock: 5 },
    ],
  },
  {
    category: "gift-cards", name: "Steam Wallet Code", slug: "steam-wallet-code", accent: "#0ea5e9",
    short: "Steam wallet codes in USD.",
    description: "Steam wallet top-up codes. Make sure your Steam account region supports USD codes before ordering.",
    delivery: "Usually within 1 hour after payment verification",
    fields: [],
    packages: [{ name: "USD 5", price: 820, cost: 720, stock: 10 }, { name: "USD 10", price: 1620, cost: 1440, stock: 10 }],
  },
  {
    category: "gaming-subscriptions", name: "PlayStation Plus Essential", slug: "playstation-plus-essential", accent: "#2563eb",
    short: "PS Plus Essential membership codes.",
    description: "PlayStation Plus Essential membership voucher codes. Check your PSN region before ordering.",
    delivery: "Usually within 2 hours after payment verification",
    fields: [{ key: "psn_region", label: "PSN account region", type: "SELECT", options: ["United States", "United Kingdom", "India"], helpText: "Codes only work in the matching region." }],
    packages: [{ name: "1 Month", price: 1350, cost: 1180, stock: 5 }, { name: "3 Months", price: 3350, cost: 2950, stock: 5 }],
  },
  {
    category: "other-digital-products", name: "Discord Nitro", slug: "discord-nitro", accent: "#6366f1",
    short: "Discord Nitro gift links.",
    description: "A Discord Nitro gift link delivered in your order page.",
    delivery: "Usually within 2 hours after payment verification",
    fields: [{ key: "discord_username", label: "Discord username", type: "TEXT", minLength: 2, maxLength: 32 }],
    packages: [{ name: "Nitro Basic – 1 Month", price: 520, cost: 450, stock: 5 }, { name: "Nitro – 1 Month", price: 1450, cost: 1300, stock: 5 }],
  },
];

async function main() {
  for (const r of DEFAULT_ROLES) {
    await prisma.role.upsert({ where: { name: r.name }, create: r, update: { permissions: r.permissions, label: r.label } });
  }

  const categories = [
    { name: "Game Top-ups", slug: "game-top-ups", icon: "gamepad-2", description: "Diamonds, UC, tokens and in-game currency." },
    { name: "Gift Cards", slug: "gift-cards", icon: "gift", description: "Digital gift cards and wallet codes." },
    { name: "Gaming Subscriptions", slug: "gaming-subscriptions", icon: "crown", description: "Memberships and passes." },
    { name: "Other Digital Products", slug: "other-digital-products", icon: "sparkles", description: "Everything else digital." },
  ];
  for (const [i, c] of categories.entries()) {
    await prisma.category.upsert({ where: { slug: c.slug }, create: { ...c, sortOrder: i }, update: {} });
  }

  for (const [i, p] of catalog.entries()) {
    if (await prisma.product.findUnique({ where: { slug: p.slug } })) continue;
    const category = await prisma.category.findUniqueOrThrow({ where: { slug: p.category } });
    await prisma.product.create({
      data: {
        name: p.name, slug: p.slug, shortDescription: p.short, description: p.description, accentColor: p.accent,
        categoryId: category.id, status: "ACTIVE", isFeatured: !!p.featured, isPopular: !!p.popular,
        instructions: p.instructions, deliveryTimeText: p.delivery, sortOrder: i,
        packages: {
          create: p.packages.map((pk, j) => ({
            name: pk.name, pricePaisa: npr(pk.price), compareAtPaisa: pk.compareAt ? npr(pk.compareAt) : null,
            costPaisa: npr(pk.cost), stock: pk.stock ?? null, sortOrder: j,
          })),
        },
        inputFields: {
          create: p.fields.map((f, j) => ({
            key: f.key, label: f.label, type: f.type ?? "TEXT", placeholder: f.placeholder, helpText: f.helpText,
            isRequired: f.isRequired ?? true, minLength: f.minLength, maxLength: f.maxLength, pattern: f.pattern,
            patternError: f.patternError, options: f.options ?? [], sortOrder: j,
          })),
        },
      },
    });
  }

  await prisma.paymentMethod.upsert({
    where: { code: "fonepay_qr" },
    create: {
      code: "fonepay_qr", name: "Fonepay QR", provider: "manual_qr", isManual: true, isActive: true,
      instructions: "Scan with any Fonepay-enabled bank or wallet app and pay the exact amount.",
    },
    update: {},
  });

  // Automatic online payments via APINepal. Off until an admin activates it AND the server has keys.
  await prisma.paymentMethod.upsert({
    where: { code: "apinepal" },
    create: {
      code: "apinepal", name: "Pay online (Fonepay QR / eSewa / Khalti)", provider: "apinepal", isManual: false, isActive: false, sortOrder: -1,
      instructions: "Pay instantly with any bank app, eSewa or Khalti. Confirmed automatically.",
    },
    update: {},
  });

  if ((await prisma.banner.count()) === 0) {
    await prisma.banner.create({
      data: {
        eyebrow: "Nepal's gaming top-up store", title: "Power up your game in minutes",
        subtitle: "Diamonds, UC, gift cards and subscriptions — priced in NPR, paid by Fonepay QR, delivered by a real team.",
        ctaLabel: "Browse games", ctaHref: "/games",
      },
    });
  }
  if ((await prisma.promotion.count()) === 0) {
    await prisma.promotion.createMany({
      data: [
        { title: "Weekend diamond deals", description: "Selected Free Fire and MLBB packs at lower prices every weekend.", badge: "Limited", ctaLabel: "See Free Fire", ctaHref: "/products/free-fire-diamonds" },
        { title: "First order? Save 5%", description: "Use code WELCOME5 on your first order (max NPR 100 off).", badge: "Coupon", couponCode: "WELCOME5", ctaLabel: "Shop now", ctaHref: "/games" },
      ],
    });
  }
  await prisma.coupon.upsert({
    where: { code: "WELCOME5" },
    create: { code: "WELCOME5", description: "5% off first order", type: "PERCENT", value: 5, maxDiscountPaisa: npr(100), perCustomerLimit: 1 },
    update: {},
  });
  if ((await prisma.faq.count()) === 0) {
    await prisma.faq.createMany({
      data: [
        { question: "How long does delivery take?", answer: "Most top-ups are delivered within 10–30 minutes after your payment is confirmed. Gift cards can take up to a few hours. Each product page shows its usual delivery time, and your order page shows live status.", sortOrder: 0 },
        { question: "How do I pay?", answer: "Choose a payment method when you buy; checkout shows the ones available right now. Online payment lets you pay by Fonepay QR, eSewa or Khalti and is confirmed automatically. With the manual Fonepay QR, pay the exact amount and upload the screenshot and transaction ID on your order page. Signed-in customers can also pay from their wallet.", sortOrder: 1 },
        { question: "Is my payment confirmed automatically?", answer: "Online payments (Fonepay QR, eSewa or Khalti) are confirmed automatically within seconds. If you pay with the manual Fonepay QR and upload a screenshot, a team member checks it before your order is processed. Your order page always shows the current status.", sortOrder: 2 },
        { question: "Do you need my game password?", answer: "Never. We only need your Player ID (and Server/Zone ID where the game requires it). Never share your password with anyone.", sortOrder: 3 },
        { question: "What if I entered the wrong Player ID?", answer: "Contact support immediately with your order number. If the top-up hasn't been delivered yet we can correct it. Delivered top-ups cannot be reversed.", sortOrder: 4 },
        { question: "Can I get a refund?", answer: "If we cannot deliver your order, you'll get a full refund. See our Refund Policy for details.", sortOrder: 5 },
      ],
    });
  }
  if ((await prisma.testimonial.count()) === 0) {
    // SAMPLE testimonials are created INACTIVE. Publish only genuine customer reviews.
    await prisma.testimonial.createMany({
      data: [
        { name: "Sample Customer", context: "SAMPLE – replace with a real review", quote: "Replace this with a genuine review from a customer, with their permission.", isActive: false },
      ],
    });
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: "super_admin" } });
    await prisma.user.upsert({
      where: { email: adminEmail },
      create: { email: adminEmail, name: "Store Owner", passwordHash: await hash(adminPassword, { memoryCost: 19456, timeCost: 2, parallelism: 1 }), roleId: role.id },
      update: {},
    });
    console.log(`Admin account ensured for ${adminEmail}`);
  }
  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
