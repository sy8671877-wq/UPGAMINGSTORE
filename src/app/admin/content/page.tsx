import Link from "next/link";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Sel } from "@/components/admin/ui";
import { ICON_NAMES } from "@/components/store/icon";
import { Badge } from "@/components/ui/misc";
import { mediaUrl, cn } from "@/lib/utils";
import {
  deleteContentAction, saveBannerAction, saveFaqAction, saveHomepageSettingsAction, savePoliciesAction, savePromotionAction, saveTestimonialAction,
} from "@/app/actions/admin/content";

export const metadata = { title: "Website content" };
const TABS = [["home", "Homepage"], ["banners", "Banners"], ["promotions", "Promotions"], ["testimonials", "Testimonials"], ["faq", "FAQ"], ["policies", "Policies"]] as const;
const ymd = (d: Date | null) => (d ? new Date(d.getTime() + 345 * 60_000).toISOString().slice(0, 10) : "");

function Del({ kind, id }: { kind: string; id: string }) {
  return <ActionForm action={deleteContentAction} inline submitLabel="Delete" variant="ghost" confirm="Delete this item?"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /></ActionForm>;
}

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAdminPage(PERMISSIONS.CONTENT_MANAGE);
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "home";
  const settings = await getSettings();
  const icons = ICON_NAMES.map((i) => [i, i] as [string, string]);

  return (
    <div>
      <PageHeader title="Website content" description="Everything customers see on the homepage and info pages." />
      <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {TABS.map(([k, l]) => <Link key={k} href={`/admin/content?tab=${k}`} className={cn("shrink-0 rounded-full border px-4 py-1.5 text-sm", tab === k ? "border-neon bg-neon/15" : "border-line text-muted hover:text-fg")}>{l}</Link>)}
      </div>

      {tab === "home" && (
        <Panel title="Homepage">
          <ActionForm action={saveHomepageSettingsAction}>
            <F label="Announcement bar (leave empty to hide)" name="announcement" defaultValue={settings.homepage.announcement} placeholder="Dashain offer: 10% off with code DASHAIN10" />
            <Check label={'Show the "Recently delivered" strip under the header (real completed orders, first letter of the name only)'} name="recentDeliveries" defaultChecked={settings.homepage.recentDeliveries} />
            <F label="Search box placeholder" name="searchPlaceholder" defaultValue={settings.homepage.searchPlaceholder} />
            <F label="'How it works' section title" name="whyTitle" defaultValue={settings.homepage.whyTitle} />
            <p className="pt-2 text-sm font-semibold">Why choose us — 3 highlights</p>
            {[0, 1, 2].map((i) => {
              const w = settings.homepage.whyItems[i];
              return (
                <div key={i} className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-[1fr_2fr_160px]">
                  <F label="Title" name={`why${i}title`} defaultValue={w?.title} />
                  <F label="Text" name={`why${i}text`} defaultValue={w?.text} />
                  <Sel label="Icon" name={`why${i}icon`} defaultValue={w?.icon ?? "sparkles"} options={icons} />
                </div>
              );
            })}
          </ActionForm>
          <p className="mt-4 text-xs text-muted">Featured, popular and recently added products are controlled from each product&apos;s settings (Featured / Popular ticks).</p>
        </Panel>
      )}

      {tab === "banners" && <BannersTab />}
      {tab === "promotions" && <PromotionsTab />}
      {tab === "testimonials" && <TestimonialsTab />}
      {tab === "faq" && <FaqTab />}

      {tab === "policies" && (() => {
        const d = defaultPolicies(settings.store.companyName, settings.store.storeName, settings.contact.supportEmail);
        return (
          <Panel title="Policy pages">
            <p className="mb-4 text-sm text-muted">Pre-filled with starter templates. Please have them reviewed for Nepalese law. Format: blank line = paragraph, “## ” = heading, “- ” = bullet.</p>
            <ActionForm action={savePoliciesAction}>
              <F label="Privacy Policy" name="privacy" type="textarea" rows={12} defaultValue={settings.policies.privacy || d.privacy} />
              <F label="Terms and Conditions" name="terms" type="textarea" rows={12} defaultValue={settings.policies.terms || d.terms} />
              <F label="Refund Policy" name="refund" type="textarea" rows={12} defaultValue={settings.policies.refund || d.refund} />
            </ActionForm>
          </Panel>
        );
      })()}
    </div>
  );

  async function BannersTab() {
    const banners = await db.banner.findMany({ orderBy: { sortOrder: "asc" } });
    const fields = (b?: (typeof banners)[number]) => (
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Small heading" name="eyebrow" defaultValue={b?.eyebrow} />
        <F label="Title" name="title" defaultValue={b?.title} required />
        <F label="Subtitle" name="subtitle" type="textarea" rows={2} defaultValue={b?.subtitle} className="sm:col-span-2" />
        <F label="Button label" name="ctaLabel" defaultValue={b?.ctaLabel} />
        <F label="Button link" name="ctaHref" defaultValue={b?.ctaHref} placeholder="/games" />
        <label className="block space-y-1.5 sm:col-span-2"><span className="text-xs font-medium text-muted">Image (optional, wide works best)</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-coal-3 file:px-3 file:py-2 file:text-fg" /></label>
        <F label="Sort" name="sortOrder" type="number" defaultValue={b?.sortOrder ?? 0} />
        <div className="flex items-center gap-4"><Check name="isActive" label="Active" defaultChecked={b ? b.isActive : true} />{b?.imageKey && <Check name="removeImage" label="Remove image" />}</div>
      </div>
    );
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted">The first active banner is the homepage hero. The next two show as secondary banners.</p>
        {banners.map((b, i) => (
          <Panel key={b.id} title={<span className="flex items-center gap-2">{b.title} {i === 0 && b.isActive && <Badge tone="neon">hero</Badge>}{!b.isActive && <Badge>hidden</Badge>}</span>} actions={<Del kind="banner" id={b.id} />}>
            {b.imageKey && /* eslint-disable-next-line @next/next/no-img-element */ <img src={mediaUrl(b.imageKey)!} alt="" className="mb-3 h-24 rounded-lg object-cover" />}
            <ActionForm action={saveBannerAction}><input type="hidden" name="id" value={b.id} />{fields(b)}</ActionForm>
          </Panel>
        ))}
        <Panel title="New banner" className="border-dashed"><ActionForm action={saveBannerAction} submitLabel="Add banner" resetOnSuccess>{fields()}</ActionForm></Panel>
      </div>
    );
  }

  async function PromotionsTab() {
    const promos = await db.promotion.findMany({ orderBy: { sortOrder: "asc" } });
    const fields = (p?: (typeof promos)[number]) => (
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Title" name="title" defaultValue={p?.title} required />
        <F label="Badge" name="badge" defaultValue={p?.badge} placeholder="Limited" />
        <F label="Description" name="description" type="textarea" rows={2} defaultValue={p?.description} className="sm:col-span-2" />
        <F label="Coupon code to display" name="couponCode" defaultValue={p?.couponCode} hint="Create the coupon in Coupons first. The card hides itself while that coupon is deleted, switched off, expired or used up." />
        <F label="Sort" name="sortOrder" type="number" defaultValue={p?.sortOrder ?? 0} />
        <F label="Button label" name="ctaLabel" defaultValue={p?.ctaLabel} />
        <F label="Button link" name="ctaHref" defaultValue={p?.ctaHref} placeholder="/products/free-fire-diamonds" />
        <F label="Show from" name="startsAt" type="date" defaultValue={ymd(p?.startsAt ?? null)} />
        <F label="Show until" name="endsAt" type="date" defaultValue={ymd(p?.endsAt ?? null)} />
        <Check name="isActive" label="Active" defaultChecked={p ? p.isActive : true} />
      </div>
    );
    return (
      <div className="space-y-4">
        {promos.map((p) => <Panel key={p.id} title={p.title} actions={<Del kind="promotion" id={p.id} />}><ActionForm action={savePromotionAction}><input type="hidden" name="id" value={p.id} />{fields(p)}</ActionForm></Panel>)}
        <Panel title="New promotion" className="border-dashed"><ActionForm action={savePromotionAction} submitLabel="Add promotion" resetOnSuccess>{fields()}</ActionForm></Panel>
      </div>
    );
  }

  async function TestimonialsTab() {
    const items = await db.testimonial.findMany({ orderBy: { sortOrder: "asc" } });
    const fields = (t?: (typeof items)[number]) => (
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Customer name" name="name" defaultValue={t?.name} required />
        <F label="Context" name="context" defaultValue={t?.context} placeholder="Free Fire player" />
        <F label="Quote" name="quote" type="textarea" rows={2} defaultValue={t?.quote} required className="sm:col-span-2" />
        <F label="Rating (1–5)" name="rating" type="number" min={1} max={5} defaultValue={t?.rating ?? 5} />
        <F label="Sort" name="sortOrder" type="number" defaultValue={t?.sortOrder ?? 0} />
        <Check name="isActive" label="Show on homepage" defaultChecked={t ? t.isActive : true} />
      </div>
    );
    return (
      <div className="space-y-4">
        <p className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning">Only publish genuine reviews from real customers, with their permission.</p>
        {items.map((t) => <Panel key={t.id} title={<span className="flex items-center gap-2">{t.name}{!t.isActive && <Badge>hidden</Badge>}</span>} actions={<Del kind="testimonial" id={t.id} />}><ActionForm action={saveTestimonialAction}><input type="hidden" name="id" value={t.id} />{fields(t)}</ActionForm></Panel>)}
        <Panel title="New testimonial" className="border-dashed"><ActionForm action={saveTestimonialAction} submitLabel="Add testimonial" resetOnSuccess>{fields()}</ActionForm></Panel>
      </div>
    );
  }

  async function FaqTab() {
    const items = await db.faq.findMany({ orderBy: { sortOrder: "asc" } });
    const fields = (f?: (typeof items)[number]) => (
      <div className="grid gap-3">
        <F label="Question" name="question" defaultValue={f?.question} required />
        <F label="Answer" name="answer" type="textarea" rows={3} defaultValue={f?.answer} required />
        <div className="flex flex-wrap items-center gap-6"><F label="Sort" name="sortOrder" type="number" defaultValue={f?.sortOrder ?? 0} className="w-24" /><Check name="isActive" label="Active" defaultChecked={f ? f.isActive : true} /><Check name="showOnHome" label="Show on homepage" defaultChecked={f ? f.showOnHome : true} /></div>
      </div>
    );
    return (
      <div className="space-y-4">
        {items.map((f) => <Panel key={f.id} title={f.question} actions={<Del kind="faq" id={f.id} />}><ActionForm action={saveFaqAction}><input type="hidden" name="id" value={f.id} />{fields(f)}</ActionForm></Panel>)}
        <Panel title="New FAQ" className="border-dashed"><ActionForm action={saveFaqAction} submitLabel="Add FAQ" resetOnSuccess>{fields()}</ActionForm></Panel>
      </div>
    );
  }
}
