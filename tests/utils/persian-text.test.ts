import { describe, expect, it } from "vitest";
import { normalizeForTagComparison } from "../../src/utils/persian-text";

describe("normalizeForTagComparison — Layer 1 (orthographic only)", () => {
  it("trims surrounding whitespace", () => {
    expect(normalizeForTagComparison(" واترکالر ")).toBe(normalizeForTagComparison("واترکالر"));
  });

  it("treats ZWNJ the same as a regular space", () => {
    expect(normalizeForTagComparison("علمی\u200Cتخیلی")).toBe(
      normalizeForTagComparison("علمی تخیلی"),
    );
  });

  it("collapses repeated whitespace", () => {
    expect(normalizeForTagComparison("علمی   تخیلی")).toBe(
      normalizeForTagComparison("علمی تخیلی"),
    );
  });

  it("unifies Arabic kaf (ك) and Persian keheh (ک)", () => {
    expect(normalizeForTagComparison("كیفیت")).toBe(normalizeForTagComparison("کیفیت"));
  });

  it("unifies Arabic yeh (ي) and Persian yeh (ی)", () => {
    expect(normalizeForTagComparison("يک")).toBe(normalizeForTagComparison("یک"));
  });

  it("strips Arabic diacritics", () => {
    expect(normalizeForTagComparison("کیفیت\u064Bبالا")).toBe(
      normalizeForTagComparison("کیفیتبالا"),
    );
  });

  it("does NOT match true synonyms — this layer is orthographic only, not semantic", () => {
    // These are Amendment 001/002's own examples. If any of these ever
    // start matching, something has gone very wrong with this function's
    // scope — semantic matches belong in Gemini + admin merge, never here.
    expect(normalizeForTagComparison("افزایش کیفیت")).not.toBe(
      normalizeForTagComparison("کیفیت بالا"),
    );
    expect(normalizeForTagComparison("افزایش کیفیت")).not.toBe(
      normalizeForTagComparison("بهبود کیفیت"),
    );
    expect(normalizeForTagComparison("حذف پس‌زمینه")).not.toBe(
      normalizeForTagComparison("برداشتن پس‌زمینه"),
    );
    expect(normalizeForTagComparison("تغییر لباس")).not.toBe(
      normalizeForTagComparison("تعویض لباس"),
    );
  });
});
