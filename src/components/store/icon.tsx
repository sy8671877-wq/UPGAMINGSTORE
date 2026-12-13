import { BadgeCheck, Crown, Gamepad2, Gift, Headphones, ShieldCheck, Sparkles, Zap, Clock, Wallet, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  zap: Zap,
  "shield-check": ShieldCheck,
  "badge-check": BadgeCheck,
  "gamepad-2": Gamepad2,
  gift: Gift,
  crown: Crown,
  sparkles: Sparkles,
  headphones: Headphones,
  clock: Clock,
  wallet: Wallet,
};
export const ICON_NAMES = Object.keys(ICONS);

export function DynamicIcon({ name, className }: { name?: string | null; className?: string }) {
  const Icon = (name && ICONS[name]) || Sparkles;
  return <Icon className={className} aria-hidden />;
}
