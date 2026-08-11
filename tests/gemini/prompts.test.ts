import { describe, expect, it } from "vitest";
import {
  buildTaggingInstructions,
  buildTitleInstructions,
  decideTitleAction,
} from "../../src/gemini/prompts";

describe("decideTitleAction — Amendment 002 title preservation", () => {
  it("preserves an existing valid title instead of generating", () => {
    expect(decideTitleAction({ persianTitle: "جنگل آبرنگی" })).toBe("PRESERVE_EXISTING");
  });

  it("generates when there is no title", () => {
    expect(decideTitleAction({ persianTitle: null })).toBe("GENERATE");
  });

  it("generates when the title is blank/whitespace-only (not a valid title)", () => {
    expect(decideTitleAction({ persianTitle: "   " })).toBe("GENERATE");
  });
});

describe("buildTaggingInstructions", () => {
  it("lists existing tags so Gemini can reuse them", () => {
    const text = buildTaggingInstructions(["افزایش کیفیت", "حذف پس‌زمینه"]);
    expect(text).toContain("افزایش کیفیت");
    expect(text).toContain("حذف پس‌زمینه");
  });

  it("states the 1-3 range explicitly, not an unbounded or exact-3 count", () => {
    const text = buildTaggingInstructions([]);
    expect(text).toMatch(/between 1 and 3/);
  });

  it("handles an empty existing-tag list without producing a broken prompt", () => {
    const text = buildTaggingInstructions([]);
    expect(text.length).toBeGreaterThan(0);
    expect(text).toContain("first prompt processed");
  });
});

describe("buildTitleInstructions", () => {
  it("explicitly forbids translating or altering the original prompt", () => {
    const text = buildTitleInstructions();
    expect(text.toLowerCase()).toContain("do not translate");
  });

  it("asks for Persian, concise, descriptive output", () => {
    const text = buildTitleInstructions();
    expect(text).toContain("Persian");
    expect(text).toContain("Concise");
  });
});
