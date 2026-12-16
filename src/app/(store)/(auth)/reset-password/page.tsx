import Link from "next/link";
import { AuthCard } from "@/components/store/auth-card";
import { ResetForm } from "@/components/store/auth-forms";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Set a new password", path: "/reset-password", description: "Choose a new password for your {store} account.", noindex: true });
}

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Set a new password">
      {token ? <ResetForm token={token} /> : <p className="text-center text-sm text-muted">This link is incomplete. <Link href="/forgot-password" className="text-neon-soft">Request a new one</Link>.</p>}
    </AuthCard>
  );
}
