import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { AdminShell } from "@/components/admin/shell";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage();
  const [pendingVerification, toDeliver, openSupport, settings, deliveryAttention] = await Promise.all([
    db.order.count({ where: { status: "PENDING_VERIFICATION" } }),
    db.order.count({ where: { status: { in: ["PAID", "PROCESSING"] } } }),
    db.supportMessage.count({ where: { status: "OPEN" } }),
    getSettings(),
    db.supplierOrder.count({ where: { superseded: false, status: { in: ["FAILED", "ON_HOLD"] }, order: { status: "PROCESSING" } } }),
  ]);
  return (
    <AdminShell
      user={{ name: user.name, role: user.role, permissions: user.permissions }}
      storeName={settings.store.storeName}
      badges={{ payments: pendingVerification, orders: toDeliver, support: openSupport, delivery: deliveryAttention }}
    >
      {children}
    </AdminShell>
  );
}
