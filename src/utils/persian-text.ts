/**
 * Deterministic normalization for comparing Persian tag text.
 *
 * This catches ONLY orthographic variants of the same text — extra
 * whitespace, Arabic-vs-Persian letterforms, diacritics, ZWNJ differences.
 * It does NOT and cannot detect synonyms ("افزایش کیفیت" vs "کیفیت بالا"
 * normalize to different strings, on purpose — they are different words).
 * Semantic equivalence is Layer 2: Gemini (src/gemini/prompts.ts) plus
 * admin tag merging. See docs/amendments/001-tag-semantic-standardization.md.
 *
 * The SQL function `normalize_tag_name` in
 * supabase/migrations/20260810000001_tag_semantic_standardization.sql
 * mirrors this exactly, as a database-level backstop against concurrent
 * writes. If you change one, change both.
 */

const ARABIC_DIACRITICS = /[\u064B-\u0652\u0670]/g; // fatha..sukun, dagger alif
const TATWEEL = /\u0640/g;
const ZERO_WIDTH = /[\u200B\u200C\u200D\uFEFF]/g; // ZWSP, ZWNJ, ZWJ, BOM
const WHITESPACE_RUN = /\s+/g;

const LETTER_MAP: Record<string, string> = {
  "\u064A": "\u06CC", // Arabic yeh -> Persian yeh (ي -> ی)
  "\u0649": "\u06CC", // Arabic alef maksura -> Persian yeh (ى -> ی)
  "\u0643": "\u06A9", // Arabic kaf -> Persian keheh (ك -> ک)
};

/**
 * Normalizes Persian text for tag-identity comparison. Not a display
 * transform — only use this to compare/dedupe, never to show text to a
 * person (it deliberately discards diacritics and letter-shape distinctions
 * that are meaningless for matching but may matter for other purposes).
 */
export function normalizeForTagComparison(input: string): string {
  let s = input.normalize("NFC");
  s = s.replace(ARABIC_DIACRITICS, "");
  s = s.replace(TATWEEL, "");
  s = s.replace(ZERO_WIDTH, " ");
  s = Array.from(s)
    .map((ch) => LETTER_MAP[ch] ?? ch)
    .join("");
  s = s.replace(WHITESPACE_RUN, " ").trim();
  return s.toLowerCase();
}
