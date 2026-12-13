import Link from "next/link";
import { AuthCard } from "@/components/store/auth-card";
import { ForgotForm } from "@/components/store/auth-forms";

export const metadata = { title: "Forgot password" };

export default function ForgotPage() {
  return (
    <AuthCard title="Reset your password" subtitle="Enter your email and we'll send you a reset link." footer={<Link href="/login" className="text-neon-soft hover:text-fg">Back to sign in</Link>}>
      <ForgotForm />
    </AuthCard>
  );
}
