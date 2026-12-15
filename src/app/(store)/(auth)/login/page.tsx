import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/store/auth-card";
import { LoginForm } from "@/components/store/auth-forms";
import { getCurrentUser } from "@/server/auth/session";
import { getGoogleConfig } from "@/server/auth/google";
import { GoogleButton, googleErrorMessage } from "@/components/store/google-button";
import { FormMessage } from "@/components/ui/form";

export const metadata = { title: "Login" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; error?: string }> }) {
  const sp = await searchParams;
  if (await getCurrentUser()) redirect("/account");
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to buy top-ups and track your orders." footer={<>New here? <Link href={`/register${sp.next ? `?next=${encodeURIComponent(sp.next)}` : ""}`} className="font-semibold text-neon-soft hover:text-fg">Create an account</Link></>}>
      {googleErrorMessage(sp.error) && <div className="mb-4"><FormMessage state={{ ok: false, message: googleErrorMessage(sp.error) }} /></div>}
      {getGoogleConfig() && <GoogleButton next={sp.next} />}
      <LoginForm next={sp.next} notice={sp.reset ? "Password updated. Please sign in with your new password." : undefined} />
    </AuthCard>
  );
}
