"use server";
import { adminAction, AdminError, bool, optInt, optStr, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { destroyAllSessionsForUser } from "@/server/auth/session";
import { createPasswordResetLink } from "@/server/auth/service";
import { hashPassword } from "@/server/auth/password";
import { nprToPaisa } from "@/lib/money";
import { emailSchema, passwordSchema, type FormState } from "@/lib/validation";

function npr(v: string, label: string) {
  try {
    return nprToPaisa(v);
  } catch {
    throw new AdminError(`${label} must be a valid NPR amount.`);
  }
}

function date(v: string, label: string, endOfDay = false): Date | null {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new AdminError(`${label} must be a date.`);
  // interpret as Nepal time
  const d = new Date(`${v}T${endOfDay ? "23:59:59" : "00:00:00"}+05:45`);
  return d;
}

// ── Coupons ──────────────────────────────────────────────

export async function saveCouponAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.COUPONS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const code = str(fd, "code").toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new AdminError("Code must be 3–30 letters/numbers (no spaces).");
    const type = str(fd, "type") === "FIXED" ? "FIXED" : "PERCENT";
    const rawValue = str(fd, "value");
    let value: number;
    if (type === "PERCENT") {
      value = Number(rawValue);
      if (!Number.isInteger(value) || value < 1 || value > 100) throw new AdminError("Percent must be a whole number from 1 to 100.");
    } else value = npr(rawValue, "Discount amount");
    const data = {
      code,
      description: optStr(fd, "description")?.slice(0, 200) ?? null,
      type: type as "PERCENT" | "FIXED",
      value,
      minOrderPaisa: str(fd, "minOrder") ? npr(str(fd, "minOrder"), "Minimum order") : 0,
      maxDiscountPaisa: str(fd, "maxDiscount") ? npr(str(fd, "maxDiscount"), "Maximum discount") : null,
      usageLimit: optInt(fd, "usageLimit"),
      perCustomerLimit: optInt(fd, "perCustomerLimit"),
      startsAt: date(str(fd, "startsAt"), "Start date"),
      endsAt: date(str(fd, "endsAt"), "End date", true),
      isActive: bool(fd, "isActive"),
    };
    const c = id ? await db.coupon.update({ where: { id }, data }) : await db.coupon.create({ data });
    await audit({ actorId: user.id, action: id ? "coupon.update" : "coupon.create", entityType: "Coupon", entityId: c.id, summary: `${id ? "Updated" : "Created"} coupon ${c.code}` });
    return "Coupon saved.";
  });
}

export async function deleteCouponAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.COUPONS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const used = await db.order.count({ where: { couponId: id } });
    if (used > 0) throw new AdminError("This coupon has been used on orders. Deactivate it instead.");
    const c = await db.coupon.delete({ where: { id } });
    await audit({ actorId: user.id, action: "coupon.delete", entityType: "Coupon", entityId: id, summary: `Deleted coupon ${c.code}` });
    return "Coupon deleted.";
  });
}

// ── Customers ──────────────────────────────────────────────

export async function setCustomerActiveAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CUSTOMERS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const active = str(fd, "active") === "true";
    if (id === user.id) throw new AdminError("You can't disable your own account.");
    const target = await db.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
    if (target.role.name !== "customer") throw new AdminError("Staff accounts are managed in Settings → Staff.");
    await db.user.update({ where: { id }, data: { isActive: active, disabledReason: active ? null : optStr(fd, "reason")?.slice(0, 200) ?? null } });
    if (!active) await destroyAllSessionsForUser(id);
    await audit({ actorId: user.id, action: active ? "customer.enable" : "customer.disable", entityType: "User", entityId: id, summary: `${active ? "Enabled" : "Disabled"} customer ${target.email}` });
    return active ? "Account enabled." : "Account disabled and signed out everywhere.";
  });
}

/** Only staff decide who is a reseller (there is no application form). Removing it also revokes their API keys. */
export async function setCustomerResellerAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CUSTOMERS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const on = str(fd, "reseller") === "true";
    const target = await db.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
    if (target.role.name !== "customer") throw new AdminError("Only customer accounts can be resellers.");
    if (on && !target.isActive) throw new AdminError("Re-enable this account before making it a reseller.");
    if (target.isReseller === on) return on ? "Already a reseller." : "Not a reseller.";
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { isReseller: on, resellerSince: on ? new Date() : null } });
      if (!on) await tx.resellerApiKey.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await audit({ actorId: user.id, action: on ? "customer.reseller_on" : "customer.reseller_off", entityType: "User", entityId: id, summary: `${on ? "Made" : "Removed"} reseller: ${target.email}` });
    return on ? "Now a reseller — they see reseller prices." : "Reseller removed. API keys revoked; normal prices from now on.";
  });
}

/** Manual fallback when email isn't configured: staff create a one-time reset link and send it via WhatsApp/SMS. */
export async function generateResetLinkAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CUSTOMERS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const target = await db.user.findUniqueOrThrow({ where: { id } });
    const link = await createPasswordResetLink(id);
    await audit({ actorId: user.id, action: "customer.reset_link", entityType: "User", entityId: id, summary: `Generated password reset link for ${target.email}` });
    return { ok: true, message: `One-time link (valid 1 hour): ${link}` };
  });
}

// ── Support inbox ──────────────────────────────────────────────

export async function updateSupportAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.CUSTOMERS_VIEW, async (user) => {
    const id = str(fd, "id");
    const resolved = str(fd, "status") === "RESOLVED";
    await db.supportMessage.update({
      where: { id },
      data: { status: resolved ? "RESOLVED" : "OPEN", staffNote: optStr(fd, "staffNote")?.slice(0, 2000) ?? null, resolvedAt: resolved ? new Date() : null },
    });
    await audit({ actorId: user.id, action: "support.update", entityType: "SupportMessage", entityId: id, summary: `Support message marked ${resolved ? "resolved" : "open"}` });
    return "Saved.";
  });
}

// ── Expenses ──────────────────────────────────────────────

export async function saveExpenseAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.EXPENSES_MANAGE, async (user) => {
    const d = date(str(fd, "date"), "Date");
    if (!d) throw new AdminError("Date is required.");
    const category = str(fd, "category");
    const description = str(fd, "description");
    if (!category || !description) throw new AdminError("Category and description are required.");
    const amountPaisa = npr(str(fd, "amount"), "Amount");
    if (amountPaisa <= 0) throw new AdminError("Amount must be positive.");
    const e = await db.expense.create({
      data: { date: d, category: category.slice(0, 60), description: description.slice(0, 300), amountPaisa, reference: optStr(fd, "reference")?.slice(0, 100) ?? null, recordedById: user.id },
    });
    await audit({ actorId: user.id, action: "expense.create", entityType: "Expense", entityId: e.id, summary: `Recorded expense ${category}: NPR ${amountPaisa / 100}` });
    return "Expense recorded.";
  });
}

export async function deleteExpenseAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.EXPENSES_MANAGE, async (user) => {
    const e = await db.expense.delete({ where: { id: str(fd, "id") } });
    await audit({ actorId: user.id, action: "expense.delete", entityType: "Expense", entityId: e.id, summary: `Deleted expense ${e.category}: NPR ${e.amountPaisa / 100}`, metadata: { description: e.description, date: e.date.toISOString() } });
    return "Expense deleted.";
  });
}

// ── Staff (super admin) ──────────────────────────────────────────────

export async function saveStaffAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.STAFF_MANAGE, async (user) => {
    const email = emailSchema.parse(str(fd, "email"));
    const role = await db.role.findUnique({ where: { name: str(fd, "role") } });
    if (!role || role.name === "customer") throw new AdminError("Choose a staff role.");
    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.id === user.id) throw new AdminError("You can't change your own role.");
      await db.user.update({ where: { id: existing.id }, data: { roleId: role.id } });
      await destroyAllSessionsForUser(existing.id);
      await audit({ actorId: user.id, action: "staff.role", entityType: "User", entityId: existing.id, summary: `Set ${email} role to ${role.name}` });
      return `${email} is now ${role.label}.`;
    }
    const password = passwordSchema.parse(str(fd, "password"));
    const name = str(fd, "name") || email.split("@")[0]!;
    const created = await db.user.create({ data: { email, name: name.slice(0, 80), passwordHash: await hashPassword(password), roleId: role.id } });
    await audit({ actorId: user.id, action: "staff.create", entityType: "User", entityId: created.id, summary: `Created staff ${email} (${role.name})` });
    return `Staff account created for ${email}.`;
  });
}

export async function removeStaffAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.STAFF_MANAGE, async (user) => {
    const id = str(fd, "id");
    if (id === user.id) throw new AdminError("You can't remove your own access.");
    const customer = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
    const target = await db.user.update({ where: { id }, data: { roleId: customer.id } });
    await destroyAllSessionsForUser(id);
    await audit({ actorId: user.id, action: "staff.remove", entityType: "User", entityId: id, summary: `Removed staff access from ${target.email}` });
    return "Staff access removed.";
  });
}
