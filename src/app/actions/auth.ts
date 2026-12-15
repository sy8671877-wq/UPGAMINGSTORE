"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { registerSchema, loginSchema, emailSchema, passwordSchema, nameSchema, phoneSchema, zodErrors, type FormState } from "@/lib/validation";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";
import { AuthFailure, changePassword, login, registerCustomer, requestPasswordReset, resetPassword } from "@/server/auth/service";
import { destroyCurrentSession, getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";

function safeNext(next: unknown, fallback: string) {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : fallback;
}

function failure(err: unknown): FormState {
  if (err instanceof AuthFailure || err instanceof RateLimitError) return { ok: false, message: err.message };
  console.error(err);
  return { ok: false, message: "Something went wrong. Please try again." };
}

export async function loginAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  let staff = false;
  try {
    await enforceRateLimit(RATE_LIMITS.login, parsed.data.email);
    ({ staff } = await login(parsed.data.email, parsed.data.password));
  } catch (err) {
    return failure(err);
  }
  redirect(safeNext(formData.get("next"), staff ? "/admin" : "/account"));
}

export async function registerAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  // The register form shows the password instead of asking for it twice; older pages may still send a copy.
  if (formData.has("confirmPassword") && formData.get("confirmPassword") !== parsed.data.password) return { ok: false, errors: { confirmPassword: "Passwords do not match." } };
  try {
    await enforceRateLimit(RATE_LIMITS.register);
    await registerCustomer(parsed.data);
  } catch (err) {
    return failure(err);
  }
  redirect(safeNext(formData.get("next"), "/account"));
}

export async function logoutAction() {
  await destroyCurrentSession();
  redirect("/");
}

export async function forgotPasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { ok: false, errors: { email: "Enter a valid email address." } };
  try {
    await enforceRateLimit(RATE_LIMITS.passwordReset, parsed.data);
    await requestPasswordReset(parsed.data);
  } catch (err) {
    if (err instanceof RateLimitError) return failure(err);
    console.error(err);
  }
  // Same response whether or not the account exists (prevents account enumeration).
  return { ok: true, message: "If an account exists for that email, a reset link has been sent. It expires in 1 hour." };
}

export async function resetPasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const token = String(formData.get("token") ?? "");
  const pw = passwordSchema.safeParse(formData.get("password"));
  if (!pw.success) return { ok: false, errors: { password: pw.error.issues[0]!.message } };
  if (formData.get("confirmPassword") !== pw.data) return { ok: false, errors: { confirmPassword: "Passwords do not match." } };
  try {
    await enforceRateLimit(RATE_LIMITS.passwordReset, "reset");
    await resetPassword(token, pw.data);
  } catch (err) {
    return failure(err);
  }
  redirect("/login?reset=1");
}

const profileSchema = z.object({ name: nameSchema, phone: phoneSchema });

export async function updateProfileAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in again." };
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  await db.user.update({ where: { id: user.id }, data: parsed.data });
  return { ok: true, message: "Profile updated." };
}

export async function changePasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in again." };
  const pw = passwordSchema.safeParse(formData.get("newPassword"));
  if (!pw.success) return { ok: false, errors: { newPassword: pw.error.issues[0]!.message } };
  if (formData.get("confirmPassword") !== pw.data) return { ok: false, errors: { confirmPassword: "Passwords do not match." } };
  try {
    await enforceRateLimit(RATE_LIMITS.login, user.email);
    await changePassword(user.id, String(formData.get("currentPassword") ?? ""), pw.data);
  } catch (err) {
    return failure(err);
  }
  return { ok: true, message: "Password changed. Other devices have been signed out." };
}
