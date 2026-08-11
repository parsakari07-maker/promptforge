import { describe, expect, it } from "vitest";
import { isValidEnglishPrompt, isValidTitle, validateTagCount } from "../../src/validation/prompt";
import { MAX_TAG_COUNT, MIN_TAG_COUNT } from "../../src/types/prompt";

describe("validateTagCount — Amendment 002 (1-3, not exactly 3, not unbounded)", () => {
  it("rejects 0 tags", () => {
    expect(validateTagCount(0).valid).toBe(false);
  });

  it("accepts every count from MIN to MAX", () => {
    for (let n = MIN_TAG_COUNT; n <= MAX_TAG_COUNT; n++) {
      expect(validateTagCount(n).valid).toBe(true);
    }
  });

  it("rejects 4 tags — the actual behavior change from Amendment 001's unbounded interim rule", () => {
    expect(validateTagCount(4).valid).toBe(false);
  });

  it("rejects a large count too, not just the boundary", () => {
    expect(validateTagCount(10).valid).toBe(false);
  });

  it("returns a Persian error message on rejection", () => {
    const result = validateTagCount(0);
    expect(result.error).toMatch(/تگ/);
  });
});

describe("isValidTitle", () => {
  it("accepts a normal non-empty string", () => {
    expect(isValidTitle("جنگل آبرنگی")).toBe(true);
  });

  it("rejects null, undefined, and whitespace-only strings", () => {
    expect(isValidTitle(null)).toBe(false);
    expect(isValidTitle(undefined)).toBe(false);
    expect(isValidTitle("   ")).toBe(false);
    expect(isValidTitle("")).toBe(false);
  });
});

describe("isValidEnglishPrompt", () => {
  it("mirrors the DB's prompts_english_prompt_not_blank constraint", () => {
    expect(isValidEnglishPrompt("Turn this into a watercolor painting")).toBe(true);
    expect(isValidEnglishPrompt("   ")).toBe(false);
    expect(isValidEnglishPrompt(null)).toBe(false);
  });
});
