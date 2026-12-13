"use client";
import { useSyncExternalStore } from "react";

// The browser cart holds ONLY identifiers, quantities and game-ID inputs. Prices are always
// fetched from the server (quoteCartAction) and recomputed again when the order is placed.
export type CartItem = {
  lineId: string;
  packageId: string;
  quantity: number;
  fields: Record<string, string>;
  // display hints only — never used for pricing
  productName: string;
  packageName: string;
  productSlug: string;
};

const KEY = "upg_cart_v2";
const listeners = new Set<() => void>();
let cache: CartItem[] | null = null;
const EMPTY: CartItem[] = [];

function read(): CartItem[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(raw)
      ? raw
          .filter((i) => i && typeof i.packageId === "string" && Number.isInteger(i.quantity) && i.quantity > 0)
          .slice(0, 20)
      : [];
  } catch {
    cache = [];
  }
  return cache!;
}

function write(items: CartItem[]) {
  cache = items;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage full / disabled */
  }
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      cache = null;
      listeners.forEach((l) => l());
    }
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useCart() {
  const items = useSyncExternalStore(subscribe, read, () => EMPTY);
  return items;
}

const sameFields = (a: Record<string, string>, b: Record<string, string>) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export const cart = {
  add(item: Omit<CartItem, "lineId">) {
    const items = [...read()];
    const existing = items.find((i) => i.packageId === item.packageId && sameFields(i.fields, item.fields));
    if (existing) {
      write(items.map((i) => (i === existing ? { ...i, quantity: Math.min(100, i.quantity + item.quantity) } : i)));
    } else {
      write([...items, { ...item, lineId: crypto.randomUUID() }].slice(-20));
    }
  },
  setQuantity(lineId: string, quantity: number) {
    write(read().map((i) => (i.lineId === lineId ? { ...i, quantity: Math.max(1, Math.min(100, Math.floor(quantity))) } : i)));
  },
  remove(lineId: string) {
    write(read().filter((i) => i.lineId !== lineId));
  },
  clear() {
    write([]);
  },
};

export function useCartCount() {
  return useCart().reduce((s, i) => s + i.quantity, 0);
}
