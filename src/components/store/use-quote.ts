"use client";
import { useEffect, useState } from "react";
import { quoteCartAction } from "@/app/actions/checkout";
import type { PublicQuote } from "@/server/orders/quote";
import type { CartItem } from "./cart-store";

/** Asks the server to price the cart. Prices shown to the customer always come from here. */
export function useQuote(items: CartItem[], couponCode: string, email?: string) {
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(items.map((i) => [i.packageId, i.quantity, i.fields])) + couponCode + (email ?? "");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      const res = await quoteCartAction({
        items: items.map((i) => ({ packageId: i.packageId, quantity: i.quantity, fields: i.fields })),
        couponCode: couponCode || undefined,
        email,
      }).catch(() => ({ error: "Could not load prices. Check your connection." }));
      if (cancelled) return;
      if ("error" in res) setError(res.error);
      else {
        setError(null);
        setQuote(res);
      }
      setLoading(false);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { quote, error, loading };
}
