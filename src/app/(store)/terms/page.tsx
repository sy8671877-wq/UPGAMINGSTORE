import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";

export const metadata = { title: "Terms and Conditions" };

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.terms || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).terms;
  return <ContentPage eyebrow="Legal" title="Terms and Conditions"><RichText text={text} /></ContentPage>;
}
