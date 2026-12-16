import { requireUser } from "@/server/auth/guards";
import { ProfileForms } from "./profile-forms";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Profile", path: "/account/profile", description: "Update your {store} profile and password.", noindex: true });
}

export default async function ProfilePage() {
  const user = await requireUser("/account/profile");
  return <ProfileForms user={{ name: user.name, email: user.email, phone: user.phone ?? "" }} />;
}
