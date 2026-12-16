import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="font-display text-7xl font-bold neon-text">404</p>
        <h1 className="mt-4 text-2xl font-semibold">Page not found</h1>
        <p className="mt-2 text-muted">The page you&apos;re looking for doesn&apos;t exist or was moved.</p>
        <Link href="/" className="mt-6 inline-block rounded-xl bg-gradient-to-r from-neon to-[#cfcfcf] px-6 py-3 font-semibold text-ink">Back to home</Link>
      </div>
    </div>
  );
}
