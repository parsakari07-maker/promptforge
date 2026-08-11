import { MAX_TAG_COUNT, MIN_TAG_COUNT } from "../types/prompt";

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Amendment 002: every prompt needs 1-3 tags, not exactly 3, not unbounded.
 * This is the one place that range is defined — Gemini processing, the
 * admin API, and the public/create-edit paths should all call this instead
 * of re-checking "1 to 3" independently, so the rule can't drift between
 * layers (spec section 6: "must be enforced consistently across the
 * system"). The database trigger (check_prompt_tag_count in the
 * migrations) enforces the same range as the last line of defense, not the
 * only one.
 */
export function validateTagCount(count: number): ValidationResult {
  if (!Number.isInteger(count) || count < MIN_TAG_COUNT) {
    return { valid: false, error: `هر پرامپت باید حداقل ${MIN_TAG_COUNT} تگ داشته باشد.` };
  }
  if (count > MAX_TAG_COUNT) {
    return { valid: false, error: `هر پرامپت حداکثر می‌تواند ${MAX_TAG_COUNT} تگ داشته باشد.` };
  }
  return { valid: true };
}

/**
 * A title counts as "existing/valid" only if it is non-blank after
 * trimming. Used by decideTitleAction() to decide preserve-vs-generate,
 * and should be reused by the admin edit path so "clearing" a title back
 * to blank is treated consistently with "never had a title."
 */
export function isValidTitle(title: string | null | undefined): boolean {
  return typeof title === "string" && title.trim().length > 0;
}

/** Same non-blank check as the DB's `prompts_english_prompt_not_blank` constraint — kept here so application code can validate before ever attempting the write. */
export function isValidEnglishPrompt(prompt: string | null | undefined): boolean {
  return typeof prompt === "string" && prompt.trim().length > 0;
}
