import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";

export const metadata = { title: "Refund Policy" };

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.refund || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).refund;
  return <ContentPage eyebrow="Legal" title="Refund Policy"><RichText text={text} /></ContentPage>;
}
