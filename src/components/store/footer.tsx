import Link from "next/link";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import type { Settings } from "@/server/settings";
import { Logo } from "./logo";

function safeUrl(u: string) {
  return /^https:\/\//i.test(u) ? u : null;
}

export function Footer({ settings, categories, paymentNote }: { settings: Settings; categories: { name: string; slug: string }[]; paymentNote: string }) {
  const { store, contact, social } = settings;
  const socials = (
    [
      ["Facebook", social.facebook],
      ["Instagram", social.instagram],
      ["TikTok", social.tiktok],
      ["YouTube", social.youtube],
      ["Discord", social.discord],
    ] as const
  ).filter(([, u]) => safeUrl(u));
  const wa = contact.whatsapp.replace(/[^0-9]/g, "");
  return (
    <footer className="mt-24 border-t border-line bg-coal">
      <div className="container-x grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div>
          <Logo name={store.storeName} />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">{store.tagline}.{paymentNote && ` ${paymentNote}`}</p>
          {socials.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {socials.map(([label, url]) => (
                <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-muted transition hover:border-neon/60 hover:text-fg">
                  {label}
                </a>
              ))}
            </div>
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
            {contact.supportEmail && (
              <li className="flex items-start gap-2"><Mail className="mt-0.5 size-4 text-neon-soft" /><a href={`mailto:${contact.supportEmail}`} className="hover:text-fg">{contact.supportEmail}</a></li>
            )}
            {contact.supportPhone && (
              <li className="flex items-start gap-2"><Phone className="mt-0.5 size-4 text-neon-soft" /><a href={`tel:${contact.supportPhone.replace(/\s/g, "")}`} className="hover:text-fg">{contact.supportPhone}</a></li>
            )}
            {wa && (
              <li className="flex items-start gap-2"><MessageCircle className="mt-0.5 size-4 text-neon-soft" /><a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="hover:text-fg">WhatsApp support</a></li>
            )}
            {store.address && <li className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 text-neon-soft" />{store.address}</li>}
            {contact.supportHours && <li className="text-xs text-faint">{contact.supportHours}</li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="container-x flex flex-col gap-3 py-6 text-xs text-faint md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {store.companyName}. All rights reserved.
            {store.registrationNumber && <> · Reg. No. {store.registrationNumber}</>}
            {store.panNumber && <> · PAN {store.panNumber}</>}
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="hover:text-fg">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-fg">Terms &amp; Conditions</Link>
            <Link href="/refund-policy" className="hover:text-fg">Refund Policy</Link>
          </div>
        </div>
        <p className="container-x pb-6 text-[11px] leading-relaxed text-faint/80">
          Game names and trademarks belong to their respective owners. {store.storeName} is an independent reseller and is not affiliated with any game publisher.
        </p>
      </div>
    </footer>
  );
}
