import { describe, expect, it } from "vitest";
import { clip, fitDescription, MAX_DESCRIPTION } from "@/lib/seo-text";

describe("fitDescription", () => {
  it("fills in the store name", () => {
    expect(fitDescription("Shop at {store}.", "UP Gaming Store")).toBe("Shop at UP Gaming Store.");
  });
  it("adds extras only while the text fits", () => {
    const main = "a".repeat(140);
    expect(fitDescription([main, "short one.", "this extra is far too long to fit here."], "S")).toBe(`${main} short one.`);
  });
  it("skips empty extras", () => {
    expect(fitDescription(["Main.", "", "Extra."], "S")).toBe("Main. Extra.");
  });
});

describe("clip", () => {
  it("leaves short text alone", () => {
    expect(clip("Hello  world")).toBe("Hello world");
  });
  it("cuts long text at a word and marks it", () => {
    const out = clip("word ".repeat(60));
    expect(out.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    expect(out.endsWith("word…")).toBe(true);
  });
});
