import "server-only";
import { db } from "../db";
import { env } from "../env";
import { randomToken, sha256 } from "../security/crypto";
import { emailTransport } from "../events/notifications";
import { fakeVerify, hashPassword, verifyPassword } from "./password";
import { createSession, destroyAllSessionsForUser } from "./session";
import { hasPermission, PERMISSIONS } from "./permissions";

export class AuthFailure extends Error {}

export async function registerCustomer(input: { name: string; email: string; phone: string; password: string }) {
  const existing = await db.user.findUnique({ where: { email: input.email } });
  if (existing) throw new AuthFailure("An account with this email already exists. Try signing in.");
  const role = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
  const user = await db.user.create({
    data: { name: input.name, email: input.email, phone: input.phone, passwordHash: await hashPassword(input.password), roleId: role.id },
  });
  // Attach earlier guest orders placed with this email so the customer sees their history.
  await db.order.updateMany({ where: { customerEmail: input.email, userId: null }, data: { userId: user.id } });
  await createSession(user.id, false);
  return user;
}

export async function login(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email }, include: { role: true } });
  if (!user) {
    await fakeVerify(password);
    throw new AuthFailure("Incorrect email or password.");
  }
  if (!(await verifyPassword(user.passwordHash, password))) throw new AuthFailure("Incorrect email or password.");
  if (!user.isActive) throw new AuthFailure("This account has been disabled. Please contact support.");
  const staff = hasPermission(user.role.permissions, PERMISSIONS.ADMIN_ACCESS);
  await createSession(user.id, staff);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { user, staff };
}

const RESET_TTL_MS = 60 * 60 * 1000;

/** Creates a single-use reset token and returns the link. Always behaves the same whether or not the email exists. */
export async function createPasswordResetLink(userId: string): Promise<string> {
  const token = randomToken(32);
  await db.passwordResetToken.deleteMany({ where: { userId, usedAt: null } });
  await db.passwordResetToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
  return `${env.appUrl}/reset-password?token=${token}`;
}

export async function requestPasswordReset(email: string) {
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return;
  const link = await createPasswordResetLink(user.id);
  await emailTransport().send({
    to: user.email,
    subject: "Reset your UP Gaming Store password",
    text: `Hi ${user.name},\n\nUse this link within 1 hour to set a new password:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
  });
}

export async function resetPassword(token: string, newPassword: string) {
  const row = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) throw new AuthFailure("This reset link is invalid or has expired.");
  const used = await db.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count === 0) throw new AuthFailure("This reset link has already been used.");
  await db.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(newPassword) } });
  await destroyAllSessionsForUser(row.userId); // sign out everywhere after a reset
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, current))) throw new AuthFailure("Your current password is incorrect.");
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
  await destroyAllSessionsForUser(userId);
  await createSession(userId, false);
}
