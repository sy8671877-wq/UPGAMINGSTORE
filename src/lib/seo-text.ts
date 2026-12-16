// Text helpers for page descriptions (pure, so they can be unit-tested).
export const MAX_DESCRIPTION = 160;

/** Search snippets are cut at about 160 characters; keep whole words and end cleanly. */
export function clip(text: string, max = MAX_DESCRIPTION): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** A main sentence plus optional extras, each added only if the whole still fits. */
export function fitDescription(description: string | string[], storeName: string): string {
  const [main, ...extras] = (Array.isArray(description) ? description : [description]).map((d) =>
    d.replaceAll("{store}", storeName).replace(/\s+/g, " ").trim(),
  );
  let out = main;
  for (const extra of extras) if (extra && `${out} ${extra}`.length <= MAX_DESCRIPTION) out = `${out} ${extra}`;
  return out;
}
