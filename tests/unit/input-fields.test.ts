import { describe, expect, it } from "vitest";
import { validateFieldValues, type InputFieldDef } from "@/domain/input-fields";

const f = (o: Partial<InputFieldDef>): InputFieldDef => ({
  key: "player_id", label: "Player ID", type: "TEXT", isRequired: true, minLength: null, maxLength: null,
  pattern: null, patternError: null, options: [], ...o,
});

describe("product input fields", () => {
  it("requires required fields and allows optional ones", () => {
    const r = validateFieldValues([f({}), f({ key: "note", label: "Note", isRequired: false })], {});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors)).toEqual(["player_id"]);
  });
  it("validates number, pattern, length and select", () => {
    expect(validateFieldValues([f({ type: "NUMBER" })], { player_id: "12a" }).ok).toBe(false);
    expect(validateFieldValues([f({ pattern: "^[0-9]{8,12}$", patternError: "8–12 digits" })], { player_id: "1234" })).toEqual({
      ok: false, errors: { player_id: "8–12 digits" },
    });
    expect(validateFieldValues([f({ minLength: 5 })], { player_id: "123" }).ok).toBe(false);
    expect(validateFieldValues([f({ type: "SELECT", options: ["Asia", "Europe"] })], { player_id: "Mars" }).ok).toBe(false);
  });
  it("trims and returns labelled values", () => {
    expect(validateFieldValues([f({ type: "NUMBER" })], { player_id: " 123456 " })).toEqual({
      ok: true, values: [{ key: "player_id", label: "Player ID", value: "123456" }],
    });
  });
  it("ignores a broken admin regex instead of blocking orders", () => {
    expect(validateFieldValues([f({ pattern: "([" })], { player_id: "abc" }).ok).toBe(true);
  });
});
