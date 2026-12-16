import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "./globals.css";
import { getSettings } from "@/server/settings";
import { env } from "@/server/env";
import { registerEventHandlers } from "@/server/events";

registerEventHandlers();

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: { default: `${s.store.storeName} — ${s.store.tagline}`, template: `%s · ${s.store.storeName}` },
    description: `${s.store.tagline}. Game top-ups, gift cards and gaming subscriptions in NPR with Fonepay QR payment.`,
    applicationName: s.store.storeName,
    metadataBase: new URL(env.appUrl),
  };
}

export const viewport: Viewport = { themeColor: "#050409", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
