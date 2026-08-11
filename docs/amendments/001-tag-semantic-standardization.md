# Amendment 001 — Semantic tag standardization replaces "exactly 3 tags"

**Status:** Adopted. Supersedes the master spec wherever it required exactly
3 tags per prompt (sections 11, 19, 22, 41, 48, 49, 58, 62, 63) and section
11's tag rules generally.

## The rule, as given

Tags must form a standardized, unique, **semantically** non-duplicate set —
not just textually distinct. Tags that express the same concept must never
exist as separate tags. Given examples:

- «افزایش کیفیت» / «کیفیت بالا» / «بهبود کیفیت» → one standard tag
- «حذف پس‌زمینه» / «برداشتن پس‌زمینه» → one standard tag
- «تغییر لباس» / «تعویض لباس» → one standard tag

Differences in wording, synonyms, phrasing, sentence structure,
singular/plural, or word order must not produce a new tag. Before any new
tag is created, the system must check existing tags for semantic closeness
and reuse a standard existing tag instead of creating a near-duplicate.

**The fixed "exactly 3 tags per prompt" rule is revoked.** Tag count per
prompt is now emergent — determined by which standardized tags genuinely
apply to that prompt — not a target number to fill.

The final call on tag identity/merging must stay controllable and
correctable through the admin system, whatever automated method (Gemini or
otherwise) proposes it — automation must never be free to silently multiply
near-duplicate tags with no human backstop.

## Design: two layers, not one

Nothing can fully solve "are these two phrases the same concept" with a
database constraint — that needs judgment. So this is deliberately two
layers with different, honest guarantees:

**Layer 1 — deterministic normalization (database-enforced, always correct).**
Catches only *orthographic* variants of the same text: extra whitespace,
Arabic vs. Persian ی/ك‌-ک, diacritics, ZWNJ differences. Implemented as a
generated `name_normalized` column with a `UNIQUE` index — the database
physically cannot hold two orthographic variants of the same tag string,
even under concurrent writes from parallel queue consumers.

This layer **cannot** and does not claim to catch the examples above
(«افزایش کیفیت» vs «کیفیت بالا» are different *words* — not spelling
variants of the same word). Anyone who reads this file should not expect
Layer 1 to solve semantic duplication; that would be overclaiming what a
generated-column uniqueness constraint can do.

**Layer 2 — semantic resolution (Gemini-assisted, human-correctable).**
The single Gemini call that already processes each prompt (spec section
13) is given the current list of standardized tags as context and
instructed with this amendment's exact rules: prefer an existing tag over
inventing new phrasing; synonyms, word order, and singular/plural must not
produce a new tag. See `src/gemini/prompts.ts` (`buildTaggingInstructions`)
for the literal instruction text — written now, wired to a real API call in
the Gemini phase.

This is a judgment call, not a guarantee, so it is backstopped by people,
not more automation:
- Every prompt still passes through admin review before `PUBLISHED` (spec
  section 16-17, unchanged) — tags Gemini chose are visible and editable
  there.
- The admin panel additionally gets a **tag management** view
  (`tag_usage` — see migration) listing every standardized tag and how many
  prompts use it, plus a **merge** action: fold tag B into tag A. Merging
  reassigns every `prompt_tags` row from B to A, then marks B
  `merged_into_tag_id = A` instead of deleting it outright, so any future
  lookup of B's name (Layer 1's normalized match) transparently redirects
  to A. This is the "controllable and correctable through the admin
  system" requirement — implemented in the database now so the Admin phase
  builds directly on it.

No second, separate "is this a duplicate?" Gemini call was added — the
existing per-prompt call already carries this context, which matches the
cost-control rule in the master spec (section 43) and avoids new
infrastructure (section 4).

## What changed in the schema

New migration `20260810000001_tag_semantic_standardization.sql` (does not
edit the already-applied-and-tested `20260810000000_init_schema.sql` —
migrations are additive from here on, same as any real Postgres project):

- `check_prompt_tag_count()` trigger: `<> 3` → `< 1`. A prompt needs **at
  least one** standardized tag to reach `READY_FOR_REVIEW`/`PUBLISHED` —
  not exactly three. (The minimum-of-1 floor is my own addition, not
  explicitly stated in the amendment — flagging it as an assumption since
  section 29 of the master spec asks not to silently invent decisions like
  this. Reasoning: the amendment's own stated goal is "a clean, *searchable*
  tag set," and a prompt with zero tags is unsearchable by tag. Tell me if
  zero-tag prompts should be allowed and I'll drop this floor.)
- `tags.name_normalized`: generated column + unique index (Layer 1).
- `tags.merged_into_tag_id`: nullable self-reference, plus a trigger that
  blocks `prompt_tags` from ever pointing at a merged (non-canonical) tag.
- `tag_usage` view: per-tag prompt counts for the admin tag management
  screen, canonical (non-merged) tags only.

## What did not change

- `prompt_images` (max 2), idempotency, RLS/grants, `updated_at` triggers —
  untouched.
- Public API impact is minimal: a published prompt's `tags` field is now a
  variable-length array instead of always length 3. No new endpoint shape
  needed.
