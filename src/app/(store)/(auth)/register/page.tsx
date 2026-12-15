import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/store/auth-card";
import { RegisterForm } from "@/components/store/auth-forms";
import { getCurrentUser } from "@/server/auth/session";
import { getGoogleConfig } from "@/server/auth/google";
import { GoogleButton } from "@/components/store/google-button";

export const metadata = { title: "Register" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  if (await getCurrentUser()) redirect("/account");
  return (
    <AuthCard title="Create your account" subtitle="Keep all your orders in one place." footer={<>Already have an account? <Link href={`/login${sp.next ? `?next=${encodeURIComponent(sp.next)}` : ""}`} className="font-semibold text-neon-soft hover:text-fg">Sign in</Link></>}>
      {getGoogleConfig() && <GoogleButton next={sp.next} label="Sign up with Google" />}
      <RegisterForm next={sp.next} />
    </AuthCard>
  );
}
