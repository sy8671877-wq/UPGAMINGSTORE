import Link from "next/link";
import { cn } from "@/lib/utils";
import { LOGO_PATH, LOGO_TRANSFORM } from "./logo-path";

/** The crowned UP mark. Drawn in currentColor (white by default), centred in a square. */
export function LogoMark({ className, tile = false }: { className?: string; tile?: boolean }) {
  return (
    <svg viewBox={tile ? "-298 -100 1264 1264" : "-198 0 1064 1064"} aria-hidden className={cn("size-9 text-white", className)}>
      {tile && <rect x="-298" y="-100" width="1264" height="1264" rx="240" className="fill-black stroke-white/15" strokeWidth="14" />}
      <g transform={LOGO_TRANSFORM}>
        <path d={LOGO_PATH} fill="currentColor" />
      </g>
    </svg>
  );
}

export function Logo({ name = "UP Gaming Store" }: { name?: string }) {
  const [first, ...rest] = name.split(" ");
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label={`${name} home`}>
      <LogoMark tile className="transition group-hover:drop-shadow-[0_0_12px_rgba(255,255,255,0.35)]" />
      <span className="font-display text-lg font-bold uppercase leading-none tracking-wider">
        {first} <span className="chrome-text">{rest.join(" ")}</span>
      </span>
    </Link>
  );
}
