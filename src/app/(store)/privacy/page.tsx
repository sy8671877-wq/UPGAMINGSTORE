import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Privacy Policy", path: "/privacy", description: "How {store} collects, uses and protects your personal data, payment screenshots and order details, and the choices you have." });
}

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.privacy || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).privacy;
  return <ContentPage eyebrow="Legal" title="Privacy Policy"><RichText text={text} /></ContentPage>;
}
