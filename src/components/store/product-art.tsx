import { cn, mediaUrl } from "@/lib/utils";

/** Product image, or an original generated emblem (initials + accent gradient) when none is uploaded. */
export function ProductArt({
  name,
  imageKey,
  accent,
  className,
  size = "md",
  priority = false,
}: {
  name: string;
  imageKey?: string | null;
  accent?: string | null;
  className?: string;
  size?: "sm" | "md" | "lg" | "responsive";
  /** The main above-the-fold image: load it right away instead of lazily (better LCP). */
  priority?: boolean;
}) {
  const url = mediaUrl(imageKey);
  const color = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#ffffff";
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name}
        className={cn("h-full w-full object-cover", className)}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <div
      role="img"
      aria-label={name}
      className={cn("relative grid h-full w-full place-items-center overflow-hidden", className)}
      style={{ background: `radial-gradient(120% 90% at 20% 10%, ${color}55, transparent 55%), radial-gradient(90% 80% at 90% 100%, #ffffff14, transparent 60%), #0b0b0b` }}
    >
      <div className="grid-bg absolute inset-0 opacity-60" />
      <div
        className="absolute aspect-square h-[78%] rounded-full border opacity-40"
        style={{ borderColor: color, boxShadow: `0 0 60px -10px ${color}` }}
      />
      <span
        className={cn(
          "relative font-display font-bold tracking-tight text-white drop-shadow-[0_0_18px_rgba(255,255,255,0.35)]",
          size === "sm" ? "text-lg" : size === "lg" ? "text-6xl" : size === "responsive" ? "text-2xl sm:text-4xl" : "text-4xl",
        )}
      >
        {initials}
      </span>
    </div>
  );
}
