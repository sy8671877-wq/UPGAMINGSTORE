import Link from "next/link";
import { AuthCard } from "@/components/store/auth-card";
import { ResetForm } from "@/components/store/auth-forms";

export const metadata = { title: "Set a new password", robots: { index: false } };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Set a new password">
      {token ? <ResetForm token={token} /> : <p className="text-center text-sm text-muted">This link is incomplete. <Link href="/forgot-password" className="text-neon-soft">Request a new one</Link>.</p>}
    </AuthCard>
  );
}
