import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Terms and Conditions", path: "/terms", description: "The terms for buying game top-ups, gift cards and subscriptions from {store}: orders, payments, delivery and account rules." });
}

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.terms || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).terms;
  return <ContentPage eyebrow="Legal" title="Terms and Conditions"><RichText text={text} /></ContentPage>;
}
