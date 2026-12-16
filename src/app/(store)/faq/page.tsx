import { ChevronDown } from "lucide-react";
import { getFaqs } from "@/server/content/queries";
import { ContentPage } from "@/components/store/content-page";
import { ButtonLink } from "@/components/ui/button";
import { pageMeta } from "@/server/seo";
import { getPaymentWording } from "@/server/payments/wording";
import type { FAQPage } from "schema-dts";
import { JsonLd } from "@/components/json-ld";

export async function generateMetadata() {
  const { hasOnline } = await getPaymentWording();
  const paying = hasOnline ? "paying with Fonepay QR, eSewa or Khalti" : "paying with Fonepay QR";
  return pageMeta({ title: "FAQ", path: "/faq", description: `Answers to common questions about {store}: ${paying}, finding your player ID, delivery times, refunds and order tracking.` });
}

export default async function FaqPage() {
  const faqs = await getFaqs();
  return (
    <ContentPage eyebrow="Help centre" title="Frequently asked questions">
      {faqs.length > 0 && (
        <JsonLd<FAQPage>
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
          }}
        />
      )}
      <div className="space-y-3">
        {faqs.map((f) => (
          <details key={f.id} className="group surface [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 font-semibold">
              {f.question}
              <ChevronDown className="size-4 shrink-0 text-faint transition group-open:rotate-180" />
            </summary>
            <p className="whitespace-pre-line px-5 pb-5 text-sm leading-relaxed text-muted">{f.answer}</p>
          </details>
        ))}
      </div>
      <div className="surface mt-10 flex flex-wrap items-center justify-between gap-4 p-6">
        <p className="text-muted">Didn&apos;t find your answer?</p>
        <ButtonLink href="/contact">Contact support</ButtonLink>
      </div>
    </ContentPage>
  );
}
