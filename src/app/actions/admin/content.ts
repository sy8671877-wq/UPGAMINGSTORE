"use server";
import { adminAction, AdminError, bool, file, optInt, optStr, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { getSettings, saveSetting } from "@/server/settings";
import { storeUploadedImage } from "@/server/storage/images";
import { storage } from "@/server/storage";
import type { FormState } from "@/lib/validation";
import { revalidatePath } from "next/cache";
import { setReviewHidden } from "@/server/reviews/service";

/** Only allow site-relative links or https URLs in admin-entered CTAs. */
function href(fd: FormData, k: string): string | null {
  const v = optStr(fd, k);
  if (!v) return null;
  if (v.startsWith("/") && !v.startsWith("//")) return v.slice(0, 200);
  if (/^https:\/\//i.test(v)) return v.slice(0, 300);
  throw new AdminError("Links must start with / (a page on this site) or https://");
}

function httpsOrEmpty(fd: FormData, k: string) {
  const v = str(fd, k);
  if (v && !/^https:\/\//i.test(v)) throw new AdminError(`${k} must be a full https:// link.`);
  return v;
}

/** A four-digit year between 1900 and next year, or empty. */
function year(fd: FormData, k: string) {
  const v = str(fd, k);
  if (!v) return "";
  if (!/^(19|20)\d{2}$/.test(v) || Number(v) > new Date().getFullYear() + 1) throw new AdminError("Year registered must be a year like 2025.");
  return v;
}

// ── Settings groups ──────────────────────────────────────────────

export async function saveStoreSettingsAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.SETTINGS_MANAGE, async (user) => {
    const s = await getSettings();
    await saveSetting("store", {
      ...s.store,
      storeName: str(fd, "storeName"),
      companyName: str(fd, "companyName"),
      tagline: str(fd, "tagline"),
      registrationNumber: str(fd, "registrationNumber"),
      panNumber: str(fd, "panNumber"),
      registeredYear: year(fd, "registeredYear"),
      address: str(fd, "address"),
      aboutText: str(fd, "aboutText"),
    });
    await saveSetting("contact", { supportEmail: str(fd, "supportEmail"), supportPhone: str(fd, "supportPhone"), whatsapp: str(fd, "whatsapp"), supportHours: s.contact.supportHours });
    await saveSetting("social", {
      facebook: httpsOrEmpty(fd, "facebook"), instagram: httpsOrEmpty(fd, "instagram"), tiktok: httpsOrEmpty(fd, "tiktok"),
      youtube: httpsOrEmpty(fd, "youtube"), discord: httpsOrEmpty(fd, "discord"), googleBusiness: httpsOrEmpty(fd, "googleBusiness"),
    });
    await audit({ actorId: user.id, action: "settings.store", entityType: "Settings", summary: "Updated store, contact and social settings" });
    return "Store settings saved.";
  });
}

export async function saveCheckoutSettingsAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.SETTINGS_MANAGE, async (user) => {
    await saveSetting("checkout", {
      orderInstructions: str(fd, "orderInstructions"),
      paymentInstructions: str(fd, "paymentInstructions"),
      paymentWindowHours: optInt(fd, "paymentWindowHours") ?? 24,
      guestCheckout: bool(fd, "guestCheckout"),
    });
    await audit({ actorId: user.id, action: "settings.checkout", entityType: "Settings", summary: "Updated order & payment settings" });
    return "Order & payment settings saved.";
  });
}

export async function saveHomepageSettingsAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const whyItems = [0, 1, 2]
      .map((i) => ({ title: str(fd, `why${i}title`), text: str(fd, `why${i}text`), icon: str(fd, `why${i}icon`) || "sparkles" }))
      .filter((w) => w.title);
    await saveSetting("homepage", {
      searchPlaceholder: str(fd, "searchPlaceholder"),
      whyTitle: str(fd, "whyTitle"),
      whyItems,
      trustStats: [],
      announcement: str(fd, "announcement"),
      recentDeliveries: bool(fd, "recentDeliveries"),
    });
    await audit({ actorId: user.id, action: "content.homepage", entityType: "Settings", summary: "Updated homepage settings" });
    return "Homepage saved.";
  });
}

export async function savePoliciesAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    await saveSetting("policies", { privacy: str(fd, "privacy"), terms: str(fd, "terms"), refund: str(fd, "refund") });
    await audit({ actorId: user.id, action: "content.policies", entityType: "Settings", summary: "Updated policy pages" });
    return "Policies saved.";
  });
}

// ── Banners / promotions / testimonials / FAQ ──────────────────────────────

async function maybeImage(fd: FormData, folder: string) {
  const f = file(fd, "image");
  return f ? (await storeUploadedImage(f, { visibility: "public", folder, maxWidth: 1800 })).key : undefined;
}

export async function saveBannerAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const id = str(fd, "id");
    const title = str(fd, "title");
    if (!title) throw new AdminError("Title is required.");
    const imageKey = await maybeImage(fd, "banners");
    const data = {
      title: title.slice(0, 120), subtitle: optStr(fd, "subtitle")?.slice(0, 300) ?? null, eyebrow: optStr(fd, "eyebrow")?.slice(0, 60) ?? null,
      ctaLabel: optStr(fd, "ctaLabel")?.slice(0, 40) ?? null, ctaHref: href(fd, "ctaHref"), isActive: bool(fd, "isActive"), sortOrder: optInt(fd, "sortOrder") ?? 0,
    };
    if (id) {
      const before = await db.banner.findUniqueOrThrow({ where: { id } });
      await db.banner.update({ where: { id }, data: { ...data, ...(imageKey ? { imageKey } : bool(fd, "removeImage") ? { imageKey: null } : {}) } });
      if ((imageKey || bool(fd, "removeImage")) && before.imageKey) await storage.delete(before.imageKey);
    } else await db.banner.create({ data: { ...data, imageKey: imageKey ?? null } });
    await audit({ actorId: user.id, action: "content.banner", entityType: "Banner", entityId: id || null, summary: `${id ? "Updated" : "Created"} banner “${data.title}”` });
    return "Banner saved.";
  });
}

export async function savePromotionAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const id = str(fd, "id");
    const title = str(fd, "title");
    if (!title) throw new AdminError("Title is required.");
    const d = (k: string, end = false) => (str(fd, k) ? new Date(`${str(fd, k)}T${end ? "23:59:59" : "00:00:00"}+05:45`) : null);
    const data = {
      title: title.slice(0, 120), description: optStr(fd, "description")?.slice(0, 400) ?? null, badge: optStr(fd, "badge")?.slice(0, 30) ?? null,
      couponCode: optStr(fd, "couponCode")?.toUpperCase().slice(0, 40) ?? null, ctaLabel: optStr(fd, "ctaLabel")?.slice(0, 40) ?? null, ctaHref: href(fd, "ctaHref"),
      isActive: bool(fd, "isActive"), sortOrder: optInt(fd, "sortOrder") ?? 0, startsAt: d("startsAt"), endsAt: d("endsAt", true),
    };
    if (id) await db.promotion.update({ where: { id }, data });
    else await db.promotion.create({ data });
    await audit({ actorId: user.id, action: "content.promotion", entityType: "Promotion", entityId: id || null, summary: `${id ? "Updated" : "Created"} promotion “${data.title}”` });
    return "Promotion saved.";
  });
}

export async function saveTestimonialAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const id = str(fd, "id");
    const data = {
      name: str(fd, "name").slice(0, 60), context: optStr(fd, "context")?.slice(0, 80) ?? null, quote: str(fd, "quote").slice(0, 500),
      rating: Math.min(5, Math.max(1, optInt(fd, "rating") ?? 5)), isActive: bool(fd, "isActive"), sortOrder: optInt(fd, "sortOrder") ?? 0,
    };
    if (!data.name || !data.quote) throw new AdminError("Name and quote are required.");
    if (id) await db.testimonial.update({ where: { id }, data });
    else await db.testimonial.create({ data });
    await audit({ actorId: user.id, action: "content.testimonial", entityType: "Testimonial", entityId: id || null, summary: `${id ? "Updated" : "Added"} testimonial from ${data.name}` });
    return "Testimonial saved.";
  });
}

export async function saveFaqAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const id = str(fd, "id");
    const data = { question: str(fd, "question").slice(0, 200), answer: str(fd, "answer").slice(0, 2000), showOnHome: bool(fd, "showOnHome"), isActive: bool(fd, "isActive"), sortOrder: optInt(fd, "sortOrder") ?? 0 };
    if (!data.question || !data.answer) throw new AdminError("Question and answer are required.");
    if (id) await db.faq.update({ where: { id }, data });
    else await db.faq.create({ data });
    await audit({ actorId: user.id, action: "content.faq", entityType: "Faq", entityId: id || null, summary: `${id ? "Updated" : "Added"} FAQ “${data.question}”` });
    return "FAQ saved.";
  });
}

export async function deleteContentAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const id = str(fd, "id");
    const kind = str(fd, "kind");
    if (kind === "banner") {
      const b = await db.banner.delete({ where: { id } });
      if (b.imageKey) await storage.delete(b.imageKey);
    } else if (kind === "promotion") await db.promotion.delete({ where: { id } });
    else if (kind === "testimonial") await db.testimonial.delete({ where: { id } });
    else if (kind === "faq") await db.faq.delete({ where: { id } });
    else throw new AdminError("Unknown item.");
    await audit({ actorId: user.id, action: `content.${kind}.delete`, entityType: kind, entityId: id, summary: `Deleted ${kind}` });
    return "Deleted.";
  });
}

/** Hide a customer review from the store, or show it again. */
export async function setReviewHiddenAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CONTENT_MANAGE, async (user) => {
    const hidden = str(fd, "hidden") === "true";
    await setReviewHidden({ reviewId: str(fd, "id"), hidden, actorId: user.id });
    revalidatePath("/products/[slug]", "page");
    return hidden ? "Review hidden from the store." : "Review shown on the store again.";
  });
}
