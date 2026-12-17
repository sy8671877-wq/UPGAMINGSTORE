import Link from "next/link";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import type { SiteInfo } from "@/server/site-info";
import { Logo } from "./logo";
import { SocialIcon } from "./social-icon";

/** Brand name, contact details and social links on every store page, from the same values as the structured data. */
export function Footer({ info, categories, paymentNote }: { info: SiteInfo; categories: { name: string; slug: string }[]; paymentNote: string }) {
  return (
    <footer className="mt-24 border-t border-line bg-coal">
      <div className="container-x grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div>
          <Logo name={info.name} />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">{info.tagline}.{paymentNote && ` ${paymentNote}`}</p>
          {(info.socials.length > 0 || info.whatsappUrl) && (
            <ul className="mt-5 flex flex-wrap gap-2" aria-label={`${info.name} on social media`}>
              {info.socials.map((s) => (
                <li key={s.icon}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer me" aria-label={`${info.name} on ${s.label}`} title={s.label} className="grid size-10 place-items-center rounded-xl border border-line text-muted transition hover:border-neon/60 hover:text-fg">
                    <SocialIcon name={s.icon} className="size-[18px]" />
                  </a>
                </li>
              ))}
              {info.whatsappUrl && (
                <li>
                  <a href={info.whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label={`Chat with ${info.name} on WhatsApp`} title="WhatsApp" className="grid size-10 place-items-center rounded-xl border border-line text-muted transition hover:border-neon/60 hover:text-fg">
                    <SocialIcon name="whatsapp" className="size-[18px]" />
                  </a>
                </li>
              )}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-widest text-faint">Shop</h3>
          <ul className="space-y-2.5 text-sm">
            <li><Link className="text-muted hover:text-fg" href="/games">All games</Link></li>
            {categories.map((c) => (
              <li key={c.slug}><Link className="text-muted hover:text-fg" href={`/categories/${c.slug}`}>{c.name}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-widest text-faint">Help</h3>
          <ul className="space-y-2.5 text-sm">
            <li><Link className="text-muted hover:text-fg" href="/track">Track order</Link></li>
            <li><Link className="text-muted hover:text-fg" href="/faq">FAQ</Link></li>
            <li><Link className="text-muted hover:text-fg" href="/contact">Contact us</Link></li>
            <li><Link className="text-muted hover:text-fg" href="/about">About us</Link></li>
            <li><Link className="text-muted hover:text-fg" href="/refund-policy">Refund policy</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-widest text-faint">Contact</h3>
          <ul className="space-y-3 text-sm text-muted">
            <li className="font-semibold text-fg">{info.name}</li>
            {info.phone && (
              <li className="flex items-start gap-2"><Phone className="mt-0.5 size-4 shrink-0 text-neon-soft" /><a href={`tel:${info.phone.tel}`} className="hover:text-fg">{info.phone.display}</a></li>
            )}
            {info.whatsapp && info.whatsappUrl && (
              <li className="flex items-start gap-2"><SocialIcon name="whatsapp" className="mt-0.5 size-4 shrink-0 text-neon-soft" /><a href={info.whatsappUrl} target="_blank" rel="noopener noreferrer" className="hover:text-fg">WhatsApp {info.whatsapp.display}</a></li>
            )}
            {info.email && (
              <li className="flex items-start gap-2"><Mail className="mt-0.5 size-4 shrink-0 text-neon-soft" /><a href={`mailto:${info.email}`} className="break-all hover:text-fg">{info.email}</a></li>
            )}
            <li className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-neon-soft" />{info.address.text}</li>
            <li className="flex items-start gap-2 text-xs text-faint"><Clock className="mt-0.5 size-4 shrink-0" />{info.hours.text}</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="container-x flex flex-col gap-3 py-6 text-xs text-faint md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {info.legalName.replace(/\.$/, "")}. All rights reserved.
            {info.registrationNumber && <> · Reg. No. {info.registrationNumber}</>}
            {info.panNumber && <> · PAN {info.panNumber}</>}
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="hover:text-fg">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-fg">Terms &amp; Conditions</Link>
            <Link href="/refund-policy" className="hover:text-fg">Refund Policy</Link>
          </div>
        </div>
        <p className="container-x pb-6 text-[11px] leading-relaxed text-faint/80">
          Game names and trademarks belong to their respective owners. {info.name} is an independent reseller and is not affiliated with any game publisher.
        </p>
      </div>
    </footer>
  );
}
