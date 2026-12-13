// Human-friendly, non-sequential order numbers: UPG-YYMMDD-XXXXXX (no 0/O/1/I to avoid misreading).
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateOrderNumber(now = new Date(), random: (n: number) => Uint8Array = defaultRandom): string {
  const npt = new Date(now.getTime() + (5 * 60 + 45) * 60_000); // Nepal time, UTC+5:45
  const date = npt.toISOString().slice(2, 10).replace(/-/g, "");
  const bytes = random(6);
  let suffix = "";
  for (const b of bytes) suffix += ALPHABET[b % ALPHABET.length];
  return `UPG-${date}-${suffix}`;
}

function defaultRandom(n: number): Uint8Array {
  const arr = new Uint8Array(n);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

export const ORDER_NUMBER_PATTERN = /^UPG-\d{6}-[2-9A-HJ-NP-Z]{6}$/;
