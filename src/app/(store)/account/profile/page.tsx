import { requireUser } from "@/server/auth/guards";
import { ProfileForms } from "./profile-forms";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser("/account/profile");
  return <ProfileForms user={{ name: user.name, email: user.email, phone: user.phone ?? "" }} />;
}
