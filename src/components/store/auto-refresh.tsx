"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Refreshes the server-rendered page every few seconds for a limited time (e.g. while a top-up is delivered). */
export function AutoRefresh({ seconds = 5, maxMinutes = 5 }: { seconds?: number; maxMinutes?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      if (Date.now() - started > maxMinutes * 60_000) return clearInterval(id);
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds, maxMinutes]);
  return null;
}
