/**
 * The tagging and title portions of the instructions given to Gemini when
 * processing a prompt (spec section 13, Amendment 002). This is a
 * self-contained piece of the full per-prompt Gemini call (structured JSON
 * schema, ad removal, etc.) that gets assembled in the Gemini
 * client/service — added in a later phase. Written and tested now because
 * the instruction text and the preserve-vs-generate decision needed to
 * exist and be reviewable independent of the HTTP client around them.
 */

import { isValidTitle } from "../validation/prompt";

/**
 * Amendment 002: 1-3 tags, not exactly 3, not unbounded. Layer 2 (semantic
 * reuse) is still the part only Gemini can do — see
 * docs/amendments/001-tag-semantic-standardization.md for why this is
 * deliberately separate from the orthographic layer
 * (src/utils/persian-text.ts, the DB's name_normalized column).
 */
export function buildTaggingInstructions(existingTags: readonly string[]): string {
  const tagList =
    existingTags.length > 0
      ? existingTags.map((t) => `- ${t}`).join("\n")
      : "(none yet — this is the first prompt processed)";

  return `Choose Persian tags for this prompt from our standardized tag system.

Existing standardized tags already in use:
${tagList}

Rules:
1. If an existing tag above already captures a concept in this prompt, reuse it EXACTLY as written above. Do not invent new phrasing for a concept that already has a standardized tag.
2. Differences in wording, synonyms, phrasing, sentence structure, singular/plural, or word order do NOT justify a new tag. Example: if "افزایش کیفیت" is already in the list and this prompt is about improving quality, reuse "افزایش کیفیت" — do not propose "کیفیت بالا" or "بهبود کیفیت" instead.
3. Only propose a genuinely new tag when no existing tag reasonably covers the concept.
4. Choose between 1 and 3 tags — whichever number of standardized tags accurately and meaningfully describes this prompt. Never pad with an irrelevant tag just to reach 3, and never omit a genuinely relevant tag to stay under 3; if a prompt truly has more than 3 distinct relevant concepts, choose the 3 most central ones.
5. Tags must be Persian, concise, meaningful, and free of advertising or filler.

Return only the tag names chosen — each one either copied exactly from the existing list above, or a new concise Persian tag if genuinely nothing existing fits.`;
}

/**
 * Whether the Gemini call should generate a title at all. A pure decision,
 * deliberately separate from a database trigger — see Amendment 002 for
 * why "does a valid title already exist" is something the DB can check,
 * but "is this caller allowed to overwrite it" is an application-layer
 * contract instead. The future Gemini service must call this before ever
 * including persian_title in a write, and must skip that field entirely
 * on PRESERVE_EXISTING — not send back the same value, actually omit it,
 * so an unrelated future bug in the generation path can never clobber it.
 */
export type TitleAction = "PRESERVE_EXISTING" | "GENERATE";

export function decideTitleAction(existing: { persianTitle: string | null }): TitleAction {
  return isValidTitle(existing.persianTitle) ? "PRESERVE_EXISTING" : "GENERATE";
}

/** Instructions for the GENERATE branch only — decideTitleAction() must return "GENERATE" before this is ever used. */
export function buildTitleInstructions(): string {
  return `Generate one Persian title for this prompt.

Rules:
1. Concise and natural Persian.
2. Directly related to what the prompt does — descriptive, not a sentence copied from the prompt text.
3. Suitable for display as a short card title in the Eitaa Mini App.
4. Do not translate or alter the original prompt text itself. Only the title is Persian — the prompt stays exactly as given, in whatever language it was written.`;
}
