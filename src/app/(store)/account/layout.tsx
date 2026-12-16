import { requireUser } from "@/server/auth/guards";
import { AccountNav } from "./account-nav";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/account");
  return (
    <div className="container-x py-10 sm:py-14">
      <p className="eyebrow mb-2">My account</p>
      <h1 className="text-3xl font-bold">Hi, {user.name.split(" ")[0]}</h1>
      <div className="mt-8 grid gap-8 lg:grid-cols-[220px_1fr]">
        <AccountNav isReseller={user.isReseller} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
