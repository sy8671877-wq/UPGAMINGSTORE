import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/store/auth-card";
import { RegisterForm } from "@/components/store/auth-forms";
import { getCurrentUser } from "@/server/auth/session";
import { getGoogleConfig } from "@/server/auth/google";
import { GoogleInAppGuard } from "@/components/store/in-app-browser";
import { GoogleButton } from "@/components/store/google-button";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Register", path: "/register", description: "Create a free {store} account to buy game top-ups faster, keep a wallet balance and follow every order.", noindex: true });
}

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  if (await getCurrentUser()) redirect("/account");
  return (
    <AuthCard title="Create your account" subtitle="Keep all your orders in one place." footer={<>Already have an account? <Link href={`/login${sp.next ? `?next=${encodeURIComponent(sp.next)}` : ""}`} className="font-semibold text-neon-soft hover:text-fg">Sign in</Link></>}>
      {getGoogleConfig() && <GoogleInAppGuard><GoogleButton next={sp.next} label="Sign up with Google" /></GoogleInAppGuard>}
      <RegisterForm next={sp.next} />
    </AuthCard>
  );
}
