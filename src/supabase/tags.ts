import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tag } from "../types/prompt";

export interface FindOrCreateTagResult {
  tag: Tag;
  wasCreated: boolean;
}

/**
 * Resolves a candidate tag name to a canonical tag row, creating one only
 * if nothing matches even after orthographic normalization.
 *
 * This is Layer 1 only (see docs/amendments/001-tag-semantic-standardization.md).
 * It will happily create a second tag for a genuine synonym — "کیفیت بالا"
 * next to an existing "افزایش کیفیت" — because no code can safely decide
 * those are the same concept without judgment. That judgment is supposed
 * to have already happened one level up, in the Gemini call that chose
 * this candidate name in the first place (src/gemini/prompts.ts, given the
 * existing tag list and instructed to prefer reuse). Anything that still
 * slips through is a job for admin review + mergeTags() below, not for
 * this function to silently "fix" by guessing at semantics.
 *
 * Matching runs entirely inside Postgres via find_tag_by_normalized_name(),
 * on purpose — see that function's comment for why a client-side copy of
 * the normalization logic is not used for the actual lookup decision.
 */
export async function findOrCreateTag(
  supabase: SupabaseClient,
  rawName: string,
): Promise<FindOrCreateTagResult> {
  const name = rawName.trim();
  if (!name) {
    throw new Error("findOrCreateTag: tag name cannot be blank");
  }

  const existing = await lookupByNormalizedName(supabase, name);
  if (existing) {
    if (existing.merged_into_tag_id) {
      return { tag: await getTagById(supabase, existing.merged_into_tag_id), wasCreated: false };
    }
    return { tag: toTag(existing), wasCreated: false };
  }

  const { data: created, error: insertError } = await supabase
    .from("tags")
    .insert({ name })
    .select("id, name, created_at")
    .single();

  if (insertError) {
    // A concurrent request could have inserted an orthographic match
    // between our lookup and this insert - name_normalized's unique index
    // is the real backstop (spec section 26 idempotency), this just
    // recovers gracefully from hitting it instead of failing the job.
    if (insertError.code === "23505") {
      return findOrCreateTag(supabase, rawName);
    }
    throw new Error(`findOrCreateTag: insert failed - ${insertError.message}`);
  }

  return { tag: toTag(created), wasCreated: true };
}

/**
 * Admin-triggered merge: folds sourceTagId into targetTagId. This calls
 * the merge_tags() Postgres function — never reimplement this as separate
 * client-side move-then-delete queries; a prompt that already has both
 * tags would violate prompt_tags' primary key mid-merge without the
 * ON CONFLICT handling that lives inside that function.
 */
export async function mergeTags(
  supabase: SupabaseClient,
  sourceTagId: string,
  targetTagId: string,
): Promise<void> {
  const { error } = await supabase.rpc("merge_tags", {
    source_tag_id: sourceTagId,
    target_tag_id: targetTagId,
  });
  if (error) {
    throw new Error(`mergeTags: ${error.message}`);
  }
}

export interface TagUsage {
  id: string;
  name: string;
  promptCount: number;
  createdAt: string;
}

/** Backs the admin tag management screen — every canonical tag and how many prompts use it, for spotting near-duplicates Gemini's instructions missed. */
export async function listTagsWithUsage(supabase: SupabaseClient): Promise<TagUsage[]> {
  const { data, error } = await supabase
    .from("tag_usage")
    .select("id, name, prompt_count, created_at");
  if (error) {
    throw new Error(`listTagsWithUsage: ${error.message}`);
  }
  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    promptCount: row.prompt_count as number,
    createdAt: row.created_at as string,
  }));
}

interface TagRow {
  id: string;
  name: string;
  created_at: string;
  merged_into_tag_id?: string | null;
}

async function lookupByNormalizedName(
  supabase: SupabaseClient,
  candidate: string,
): Promise<TagRow | null> {
  const { data, error } = await supabase
    .rpc("find_tag_by_normalized_name", { candidate })
    .maybeSingle();
  if (error) {
    throw new Error(`findOrCreateTag: lookup failed - ${error.message}`);
  }
  return (data as TagRow | null) ?? null;
}

async function getTagById(supabase: SupabaseClient, id: string): Promise<Tag> {
  const { data, error } = await supabase
    .from("tags")
    .select("id, name, created_at")
    .eq("id", id)
    .single();
  if (error || !data) {
    throw new Error(`getTagById: ${id} not found (${error?.message ?? "no row"})`);
  }
  return toTag(data);
}

function toTag(row: { id: string; name: string; created_at: string }): Tag {
  return { id: row.id, name: row.name, createdAt: row.created_at };
}
