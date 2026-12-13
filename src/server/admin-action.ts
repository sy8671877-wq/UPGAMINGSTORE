import "server-only";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { assertPermission, AuthError } from "./auth/guards";
import type { SessionUser } from "./auth/session";
import type { Permission } from "./auth/permissions";
import { OrderError } from "./orders/service";
import { UploadError } from "./storage/images";
import { zodErrors, type FormState } from "@/lib/validation";

export class AdminError extends Error {}

/**
 * Every admin mutation goes through here: permission is re-checked on the server for each call,
 * known errors become friendly messages, and admin pages are revalidated on success.
 */
export async function adminAction(
  permission: Permission,
  fn: (user: SessionUser) => Promise<string | void | FormState>,
): Promise<FormState> {
  try {
    const user = await assertPermission(permission);
    const result = await fn(user);
    revalidatePath("/", "layout");
    if (result && typeof result === "object") return result;
    return { ok: true, message: result || "Saved." };
  } catch (err) {
    if (err instanceof ZodError) {
      const errors = zodErrors(err);
      return { ok: false, message: Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join(" · "), errors };
    }
    if (err instanceof AuthError || err instanceof OrderError || err instanceof UploadError || err instanceof AdminError) {
      return { ok: false, message: err.message };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") return { ok: false, message: "That value is already in use (must be unique)." };
      if (err.code === "P2003") return { ok: false, message: "This record is linked to other data (e.g. orders) and can't be deleted. Disable it instead." };
      if (err.code === "P2025") return { ok: false, message: "Record not found. It may have been deleted." };
    }
    if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
    console.error("[admin action]", err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

// FormData helpers
export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
export const optStr = (fd: FormData, k: string) => str(fd, k) || null;
export const bool = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";
export const optInt = (fd: FormData, k: string) => {
  const s = str(fd, k);
  if (!s) return null;
  const n = Number(s);
  if (!Number.isInteger(n)) throw new AdminError(`${k} must be a whole number.`);
  return n;
};
export const file = (fd: FormData, k: string) => {
  const f = fd.get(k);
  return f instanceof File && f.size > 0 ? f : null;
};
