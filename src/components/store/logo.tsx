import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("size-9", className)}>
      <defs>
        <linearGradient id="upg-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#120f1a" stroke="#3a3348" />
      <path d="M14 16h9v20a5 5 0 0 0 10 0V16h9v20a14 14 0 0 1-28 0z" fill="url(#upg-logo)" />
      <path d="M44 16h6a8 8 0 0 1 0 16h-6z" fill="#a855f7" opacity=".9" />
    </svg>
  );
}

export function Logo({ name = "UP Gaming Store" }: { name?: string }) {
  const [first, ...rest] = name.split(" ");
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label={`${name} home`}>
      <LogoMark className="transition group-hover:drop-shadow-[0_0_12px_rgba(168,85,247,0.7)]" />
      <span className="font-display text-lg font-bold leading-none tracking-wide">
        {first} <span className="neon-text">{rest.join(" ")}</span>
      </span>
    </Link>
  );
}
