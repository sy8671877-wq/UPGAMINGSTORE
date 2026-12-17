import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { isEmailConfigured } from "@/server/events/notifications";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Sel, Table } from "@/components/admin/ui";
import { saveCheckoutSettingsAction, saveStoreSettingsAction } from "@/app/actions/admin/content";
import { removeStaffAction, saveStaffAction } from "@/app/actions/admin/business";
import { Badge } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireAdminPage(PERMISSIONS.SETTINGS_MANAGE);
  const s = await getSettings();
  const canStaff = hasPermission(user.permissions, PERMISSIONS.STAFF_MANAGE);
  const staff = canStaff ? await db.user.findMany({ where: { role: { name: { not: "customer" } } }, include: { role: true }, orderBy: { createdAt: "asc" } }) : [];
  const roles = canStaff ? await db.role.findMany({ where: { name: { not: "customer" } } }) : [];
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Store identity, contact details and how ordering & payment work." />
      <Panel title="Store & company">
        <ActionForm action={saveStoreSettingsAction}>
          <div className="grid gap-3 md:grid-cols-2">
            <F label="Store name" name="storeName" defaultValue={s.store.storeName} required />
            <F label="Company name" name="companyName" defaultValue={s.store.companyName} required />
            <F label="Tagline" name="tagline" defaultValue={s.store.tagline} className="md:col-span-2" />
            <F label="Company registration no." name="registrationNumber" defaultValue={s.store.registrationNumber} />
            <F label="PAN / VAT no." name="panNumber" defaultValue={s.store.panNumber} />
            <F label="Year registered" name="registeredYear" defaultValue={s.store.registeredYear} placeholder="2025" hint="Shown on the About page. Leave empty to hide." />
            <F label="Address" name="address" defaultValue={s.store.address} className="md:col-span-2" />
            <F label="About us text" name="aboutText" type="textarea" rows={4} defaultValue={s.store.aboutText} className="md:col-span-2" />
            <F label="Currency" name="currency" defaultValue="NPR (Nepalese Rupee)" hint="All prices are stored and charged in NPR." />
            <div />
            <F label="Support email" name="supportEmail" type="email" defaultValue={s.contact.supportEmail} />
            <F label="Support phone" name="supportPhone" defaultValue={s.contact.supportPhone} />
            <F label="WhatsApp number (with country code)" name="whatsapp" defaultValue={s.contact.whatsapp} placeholder="+97798XXXXXXXX" />
            <F label="Facebook URL" name="facebook" defaultValue={s.social.facebook} placeholder="https://facebook.com/…" />
            <F label="Instagram URL" name="instagram" defaultValue={s.social.instagram} />
            <F label="TikTok URL" name="tiktok" defaultValue={s.social.tiktok} />
            <F label="YouTube URL" name="youtube" defaultValue={s.social.youtube} />
            <F label="Discord URL" name="discord" defaultValue={s.social.discord} />
            <F label="Google Business Profile URL" name="googleBusiness" defaultValue={s.social.googleBusiness} placeholder="https://maps.app.goo.gl/…" hint="The share link of your Google Business Profile." />
          </div>
        </ActionForm>
      </Panel>

      <Panel title="Ordering & payment">
        <ActionForm action={saveCheckoutSettingsAction}>
          <F label="Order instructions (shown on product pages & checkout)" name="orderInstructions" type="textarea" rows={2} defaultValue={s.checkout.orderInstructions} />
          <F label="Payment instructions (shown with the QR)" name="paymentInstructions" type="textarea" rows={3} defaultValue={s.checkout.paymentInstructions} />
          <F label="Payment window (hours)" name="paymentWindowHours" type="number" min={1} max={168} defaultValue={s.checkout.paymentWindowHours} className="max-w-xs" />
          <Check name="guestCheckout" label="Allow guest checkout (no account needed)" defaultChecked={s.checkout.guestCheckout} />
        </ActionForm>
        <p className="mt-4 text-xs text-muted">The Fonepay QR image is managed in <a href="/admin/payments#methods" className="text-neon-soft">Payment verification → Payment methods</a>.</p>
      </Panel>

      <Panel title="Email notifications">
        {isEmailConfigured() ? <p className="text-sm text-success">SMTP is configured. Customers receive order status and password reset emails.</p> : <p className="text-sm text-warning">SMTP is not configured (set SMTP_* environment variables). Emails are not sent; use Customers → “Generate link” for password resets.</p>}
      </Panel>

      {canStaff && (
        <Panel title="Staff accounts">
          <Table className="mb-5 border-0 bg-transparent">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last login</th><th></th></tr></thead>
            <tbody>
              {staff.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td><td className="text-muted">{u.email}</td><td><Badge tone="neon">{u.role.label}</Badge></td><td className="text-xs text-faint">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "never"}</td>
                  <td>{u.id !== user.id && <ActionForm action={removeStaffAction} inline submitLabel="Remove access" variant="ghost" confirm={`Remove staff access from ${u.email}?`}><input type="hidden" name="id" value={u.id} /></ActionForm>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          <h3 className="mb-2 text-sm font-semibold">Add staff or change a role</h3>
          <p className="mb-3 text-xs text-muted">For an existing account only the role is changed. Support agents can verify payments and deliver orders but can&apos;t see reports or change prices.</p>
          <ActionForm action={saveStaffAction} submitLabel="Save staff member" resetOnSuccess>
            <div className="grid gap-3 md:grid-cols-4">
              <F label="Email" name="email" type="email" required />
              <F label="Name (new accounts)" name="name" />
              <F label="Temporary password (new accounts)" name="password" type="password" hint="10+ chars, letters & numbers" />
              <Sel label="Role" name="role" defaultValue="support" options={roles.map((r) => [r.name, r.label])} />
            </div>
          </ActionForm>
        </Panel>
      )}
    </div>
  );
}
