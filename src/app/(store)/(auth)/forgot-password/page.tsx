import Link from "next/link";
import { AuthCard } from "@/components/store/auth-card";
import { ForgotForm } from "@/components/store/auth-forms";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Forgot password", path: "/forgot-password", description: "Reset the password for your {store} account.", noindex: true });
}

export default function ForgotPage() {
  return (
    <AuthCard title="Reset your password" subtitle="Enter your email and we'll send you a reset link." footer={<Link href="/login" className="text-neon-soft hover:text-fg">Back to sign in</Link>}>
      <ForgotForm />
    </AuthCard>
  );
}
