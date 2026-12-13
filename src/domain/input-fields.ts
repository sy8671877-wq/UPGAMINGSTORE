// Validation of admin-configured product input fields (Player ID, Server ID ...). Runs on the server
// for every order; the same function gives instant feedback in the browser.

export type InputFieldDef = {
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "EMAIL" | "PHONE" | "SELECT";
  isRequired: boolean;
  minLength: number | null;
  maxLength: number | null;
  pattern: string | null;
  patternError: string | null;
  options: string[];
};

export type FieldValue = { key: string; label: string; value: string };

const HARD_MAX = 200;

export function validateFieldValues(
  defs: InputFieldDef[],
  raw: Record<string, unknown>,
): { ok: true; values: FieldValue[] } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const values: FieldValue[] = [];
  for (const def of defs) {
    const input = raw[def.key];
    const value = typeof input === "string" ? input.trim() : input == null ? "" : String(input).trim();
    if (!value) {
      if (def.isRequired) errors[def.key] = `${def.label} is required.`;
      continue;
    }
    if (value.length > HARD_MAX) {
      errors[def.key] = `${def.label} is too long.`;
      continue;
    }
    if (def.minLength !== null && value.length < def.minLength) {
      errors[def.key] = `${def.label} must be at least ${def.minLength} characters.`;
      continue;
    }
    if (def.maxLength !== null && value.length > def.maxLength) {
      errors[def.key] = `${def.label} must be at most ${def.maxLength} characters.`;
      continue;
    }
    if (def.type === "NUMBER" && !/^\d+$/.test(value)) {
      errors[def.key] = `${def.label} must contain digits only.`;
      continue;
    }
    if (def.type === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      errors[def.key] = `${def.label} must be a valid email.`;
      continue;
    }
    if (def.type === "PHONE" && !/^\+?[0-9 -]{7,15}$/.test(value)) {
      errors[def.key] = `${def.label} must be a valid phone number.`;
      continue;
    }
    if (def.type === "SELECT" && !def.options.includes(value)) {
      errors[def.key] = `Choose a valid ${def.label}.`;
      continue;
    }
    if (def.pattern) {
      let re: RegExp | null = null;
      try {
        re = new RegExp(def.pattern);
      } catch {
        re = null; // a broken admin regex must not block orders
      }
      if (re && !re.test(value)) {
        errors[def.key] = def.patternError || `${def.label} format is not valid.`;
        continue;
      }
    }
    values.push({ key: def.key, label: def.label, value });
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}
