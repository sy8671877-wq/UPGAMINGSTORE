// Central list of permissions. Roles (DB table `Role`) hold arrays of these strings.
export const PERMISSIONS = {
  ADMIN_ACCESS: "admin.access",
  ORDERS_VIEW: "orders.view",
  ORDERS_MANAGE: "orders.manage",
  PAYMENTS_VERIFY: "payments.verify",
  REFUNDS_MANAGE: "refunds.manage",
  WALLET_MANAGE: "wallet.manage",
  PRODUCTS_MANAGE: "products.manage",
  COUPONS_MANAGE: "coupons.manage",
  CUSTOMERS_VIEW: "customers.view",
  CUSTOMERS_MANAGE: "customers.manage",
  CONTENT_MANAGE: "content.manage",
  SETTINGS_MANAGE: "settings.manage",
  REPORTS_VIEW: "reports.view",
  EXPENSES_MANAGE: "expenses.manage",
  AUDIT_VIEW: "audit.view",
  STAFF_MANAGE: "staff.manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[];

export const DEFAULT_ROLES: { name: string; label: string; permissions: Permission[] }[] = [
  { name: "super_admin", label: "Super Administrator", permissions: ALL_PERMISSIONS },
  {
    name: "admin",
    label: "Administrator",
    permissions: ALL_PERMISSIONS.filter((p) => p !== PERMISSIONS.STAFF_MANAGE),
  },
  {
    name: "support",
    label: "Support Agent",
    permissions: [
      PERMISSIONS.ADMIN_ACCESS,
      PERMISSIONS.ORDERS_VIEW,
      PERMISSIONS.ORDERS_MANAGE,
      PERMISSIONS.PAYMENTS_VERIFY,
      PERMISSIONS.CUSTOMERS_VIEW,
    ],
  },
  { name: "customer", label: "Customer", permissions: [] },
];

export function hasPermission(perms: readonly string[] | undefined, perm: Permission): boolean {
  return !!perms && perms.includes(perm);
}
