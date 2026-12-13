// All money is stored as integer paisa. 1 NPR = 100 paisa.

export function nprToPaisa(input: string | number): number {
  const text = String(input).trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Invalid amount");
  const [whole, frac = ""] = text.split(".");
  const paisa = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isSafeInteger(paisa)) throw new Error("Amount too large");
  return paisa;
}

export function paisaToNprString(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(paisa));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}${frac ? "." + String(frac).padStart(2, "0") : ""}`;
}

/** "NPR 1,299" or "NPR 1,299.50" using Indian/Nepali digit grouping. */
export function formatNpr(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(paisa));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const grouped = whole.toLocaleString("en-IN");
  return `${sign}NPR ${grouped}${frac ? "." + String(frac).padStart(2, "0") : ""}`;
}

/** Percentage of an amount, rounded down to the paisa (never over-discount). */
export function percentOf(paisa: number, percent: number): number {
  return Math.floor((paisa * percent) / 100);
}
