import { Clock, Mail, MessageCircle, Phone } from "lucide-react";
import { getSettings } from "@/server/settings";
import { getCurrentUser } from "@/server/auth/session";
import { ContentPage } from "@/components/store/content-page";
import { ContactForm } from "./contact-form";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Contact Us", path: "/contact", description: "Need help with an order, a payment or a top-up? Contact the {store} support team in Nepal and we will get back to you." });
}

export default async function ContactPage() {
  const [s, user] = await Promise.all([getSettings(), getCurrentUser()]);
  const wa = s.contact.whatsapp.replace(/[^0-9]/g, "");
  const channels = [
    s.contact.supportEmail && { icon: Mail, label: "Email", value: s.contact.supportEmail, href: `mailto:${s.contact.supportEmail}` },
    s.contact.supportPhone && { icon: Phone, label: "Phone", value: s.contact.supportPhone, href: `tel:${s.contact.supportPhone.replace(/\s/g, "")}` },
    wa && { icon: MessageCircle, label: "WhatsApp", value: s.contact.whatsapp, href: `https://wa.me/${wa}` },
  ].filter(Boolean) as { icon: typeof Mail; label: string; value: string; href: string }[];
  return (
    <ContentPage eyebrow="Support" title="Contact us" intro="Questions about an order or a product? Send us a message — a real person will reply.">
      <div className="grid gap-8 md:grid-cols-[1fr_280px]">
        <div className="surface p-6"><ContactForm user={user ? { name: user.name, email: user.email, phone: user.phone ?? "" } : null} /></div>
        <aside className="space-y-3">
          {channels.map((c) => (
            <a key={c.label} href={c.href} target={c.label === "WhatsApp" ? "_blank" : undefined} rel="noopener noreferrer" className="surface flex items-center gap-3 p-4 transition hover:border-neon/50">
              <c.icon className="size-5 text-neon-soft" />
              <span><span className="block text-xs text-faint">{c.label}</span><span className="text-sm font-semibold">{c.value}</span></span>
            </a>
          ))}
          {s.contact.supportHours && (
            <div className="surface flex items-center gap-3 p-4">
              <Clock className="size-5 text-neon-soft" />
              <span><span className="block text-xs text-faint">Support hours</span><span className="text-sm">{s.contact.supportHours}</span></span>
            </div>
          )}
        </aside>
      </div>
    </ContentPage>
  );
}
