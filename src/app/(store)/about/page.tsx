import { BadgeCheck, Headphones, ShieldCheck, Zap } from "lucide-react";
import { getSettings } from "@/server/settings";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "About Us", path: "/about", description: "{store} is run by U.P. Gaming Store Pvt. Ltd. in Nepal. We sell game top-ups and gift cards in NPR, and a real team checks every payment." });
}

export default async function AboutPage() {
  const s = await getSettings();
  return (
    <ContentPage eyebrow="About us" title={`About ${s.store.storeName}`} intro={s.store.tagline}>
      <RichText text={s.store.aboutText} />
      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        {[
          [Zap, "Fast, human delivery", "A real team member processes every order as soon as your payment is verified."],
          [ShieldCheck, "Verified payments", "Every Fonepay payment is checked by hand. Nothing is delivered on an unverified payment."],
          [BadgeCheck, "Clear NPR pricing", "What you see is what you pay — no hidden fees."],
          [Headphones, "Local support", s.contact.supportHours || "We're here to help."],
        ].map(([Icon, t, d]) => {
          const I = Icon as typeof Zap;
          return (
            <div key={t as string} className="surface p-5">
              <I className="size-6 text-neon-soft" />
              <h2 className="mt-3 font-semibold">{t as string}</h2>
              <p className="mt-1 text-sm text-muted">{d as string}</p>
            </div>
          );
        })}
      </div>
      <div className="surface mt-10 p-6 text-sm text-muted">
        <p className="font-semibold text-fg">{s.store.companyName}</p>
        {s.store.address && <p>{s.store.address}</p>}
        {s.store.registrationNumber && <p>Company Reg. No. {s.store.registrationNumber}</p>}
        {s.store.panNumber && <p>PAN {s.store.panNumber}</p>}
      </div>
      <ButtonLink href="/games" className="mt-8">Start shopping</ButtonLink>
    </ContentPage>
  );
}
