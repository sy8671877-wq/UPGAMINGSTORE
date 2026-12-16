import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Refund Policy", path: "/refund-policy", description: "When {store} gives a refund, how to ask for one, and how the money reaches your original payment account." });
}

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.refund || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).refund;
  return <ContentPage eyebrow="Legal" title="Refund Policy"><RichText text={text} /></ContentPage>;
}
