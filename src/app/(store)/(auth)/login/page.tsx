import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/store/auth-card";
import { LoginForm } from "@/components/store/auth-forms";
import { getCurrentUser } from "@/server/auth/session";

export const metadata = { title: "Login" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const sp = await searchParams;
  if (await getCurrentUser()) redirect("/account");
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to track orders and check out faster." footer={<>New here? <Link href={`/register${sp.next ? `?next=${encodeURIComponent(sp.next)}` : ""}`} className="font-semibold text-neon-soft hover:text-fg">Create an account</Link></>}>
      <LoginForm next={sp.next} notice={sp.reset ? "Password updated. Please sign in with your new password." : undefined} />
    </AuthCard>
  );
}
