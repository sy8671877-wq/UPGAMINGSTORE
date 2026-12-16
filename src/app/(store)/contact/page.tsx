import { Clock, Mail, MapPin, Phone } from "lucide-react";
import type { Store } from "schema-dts";
import { getCurrentUser } from "@/server/auth/session";
import { ContentPage } from "@/components/store/content-page";
import { ContactForm } from "./contact-form";
import { pageMeta } from "@/server/seo";
import { getSiteInfo } from "@/server/site-info";
import { storeLd } from "@/server/structured-data";
import { JsonLd } from "@/components/json-ld";
import { SocialIcon } from "@/components/store/social-icon";

export async function generateMetadata() {
  return pageMeta({ title: "Contact Us", path: "/contact", description: "Need help with an order, a payment or a top-up? Contact the {store} support team in Kathmandu, Nepal by phone, WhatsApp or email." });
}

type Channel = { icon: React.ReactNode; label: string; value: string; href?: string; external?: boolean };

export default async function ContactPage() {
  const [info, user] = await Promise.all([getSiteInfo(), getCurrentUser()]);
  const icon = "size-5 shrink-0 text-neon-soft";
  // Same values, in the same spelling, as the footer and the Organization / Store structured data.
  const channels = [
    info.phone && { icon: <Phone className={icon} />, label: "Phone", value: info.phone.display, href: `tel:${info.phone.tel}` },
    info.whatsapp && info.whatsappUrl && { icon: <SocialIcon name="whatsapp" className={icon} />, label: "WhatsApp", value: info.whatsapp.display, href: info.whatsappUrl, external: true },
    info.email && { icon: <Mail className={icon} />, label: "Email", value: info.email, href: `mailto:${info.email}` },
    { icon: <MapPin className={icon} />, label: "Address", value: info.address.text },
    { icon: <Clock className={icon} />, label: "Support hours", value: info.hours.text },
  ].filter(Boolean) as Channel[];
  return (
    <ContentPage eyebrow="Support" title={`Contact ${info.name}`} intro="Questions about an order or a product? Send us a message — a real person will reply.">
      <JsonLd<Store> data={storeLd(info)} />
      <div className="grid gap-8 md:grid-cols-[1fr_300px]">
        <div className="surface p-6"><ContactForm user={user ? { name: user.name, email: user.email, phone: user.phone ?? "" } : null} /></div>
        <aside className="space-y-3">
          <address className="space-y-3 not-italic">
            <p className="font-semibold">{info.name}<span className="block text-xs font-normal text-faint">{info.legalName}</span></p>
            {channels.map((c) => {
              const body = (
                <>
                  {c.icon}
                  <span className="min-w-0"><span className="block text-xs text-faint">{c.label}</span><span className="break-words text-sm font-semibold">{c.value}</span></span>
                </>
              );
              return c.href ? (
                <a key={c.label} href={c.href} target={c.external ? "_blank" : undefined} rel={c.external ? "noopener noreferrer" : undefined} className="surface flex items-center gap-3 p-4 transition hover:border-neon/50">{body}</a>
              ) : (
                <div key={c.label} className="surface flex items-center gap-3 p-4">{body}</div>
              );
            })}
          </address>
          {info.socials.length > 0 && (
            <ul className="flex flex-wrap gap-2 pt-1" aria-label={`${info.name} on social media`}>
              {info.socials.map((s) => (
                <li key={s.icon}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer me" aria-label={`${info.name} on ${s.label}`} title={s.label} className="grid size-10 place-items-center rounded-xl border border-line text-muted transition hover:border-neon/60 hover:text-fg">
                    <SocialIcon name={s.icon} className="size-[18px]" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </ContentPage>
  );
}
