import { getSettings } from "@/server/settings";
import { defaultPolicies } from "@/server/content/default-policies";
import { ContentPage } from "@/components/store/content-page";
import { RichText } from "@/components/ui/misc";

export const metadata = { title: "Privacy Policy" };

export default async function Page() {
  const s = await getSettings();
  const text = s.policies.privacy || defaultPolicies(s.store.companyName, s.store.storeName, s.contact.supportEmail).privacy;
  return <ContentPage eyebrow="Legal" title="Privacy Policy"><RichText text={text} /></ContentPage>;
}
