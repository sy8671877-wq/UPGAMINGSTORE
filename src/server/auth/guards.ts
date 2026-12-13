import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser, type SessionUser } from "./session";
import { PERMISSIONS, hasPermission, type Permission } from "./permissions";

export class AuthError extends Error {}

/** Pages: redirect to login when signed out. */
export async function requireUser(nextPath = "/account"): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return user;
}

/** Pages: staff-only. Non-staff see a 404-style redirect to home. */
export async function requireAdminPage(permission?: Permission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/admin`);
  if (!hasPermission(user.permissions, PERMISSIONS.ADMIN_ACCESS)) redirect("/");
  if (permission && !hasPermission(user.permissions, permission)) redirect("/admin?denied=1");
  return user;
}

/** Server actions / route handlers: throws instead of redirecting. Always re-checked server-side. */
export async function assertPermission(permission: Permission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.permissions, PERMISSIONS.ADMIN_ACCESS) || !hasPermission(user.permissions, permission)) {
    throw new AuthError("You do not have permission to perform this action.");
  }
  return user;
}

export function isStaff(user: SessionUser | null): boolean {
  return !!user && hasPermission(user.permissions, PERMISSIONS.ADMIN_ACCESS);
}
