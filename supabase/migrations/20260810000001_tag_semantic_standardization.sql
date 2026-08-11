-- PromptForge — Amendment 001: semantic tag standardization
-- See docs/amendments/001-tag-semantic-standardization.md for the full
-- rationale. Additive on top of 20260810000000_init_schema.sql — that
-- migration is treated as already applied and is not edited.

-- ============================================================================
-- 1. Drop the "exactly 3 tags" rule -> minimum 1 tag.
--    create or replace keeps the existing trigger (trg_prompts_tag_count)
--    wired to this function; only the function body changes.
-- ============================================================================

create or replace function check_prompt_tag_count()
returns trigger
language plpgsql
as $$
declare
  tag_count int;
begin
  if new.status in ('READY_FOR_REVIEW', 'PUBLISHED') then
    select count(*) into tag_count from prompt_tags where prompt_id = new.id;
    if tag_count < 1 then
      raise exception 'prompt % must have at least 1 tag before status %, found %',
        new.id, new.status, tag_count
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

comment on function check_prompt_tag_count() is
  'Amendment 001: at least 1 standardized tag required, not exactly 3. Tag count is emergent, not a fixed target.';

-- ============================================================================
-- 2. Layer 1 — deterministic orthographic normalization.
--    Mirrors src/utils/persian-text.ts exactly. Catches spelling/encoding
--    variants only (whitespace, ي/ی, ك/ک, diacritics, ZWNJ) — NOT synonyms.
-- ============================================================================

create or replace function normalize_tag_name(input text)
returns text
language sql
immutable
as $$
  select lower(trim(
    regexp_replace(
      translate(
        regexp_replace(
          regexp_replace(normalize(input, NFC), '[\u064B-\u0652\u0670]', '', 'g'),
          '\u0640', '', 'g'
        ),
        'يىك', 'ییک'
      ),
      '[\s\u200B\u200C\u200D\uFEFF]+', ' ', 'g'
    )
  ));
$$;

comment on function normalize_tag_name(text) is
  'Layer 1 (orthographic) only. Does not detect synonyms - see Amendment 001.';

alter table tags add column name_normalized text generated always as (normalize_tag_name(name)) stored;

create unique index idx_tags_name_normalized_unique on tags (name_normalized);

-- The only supported way to look up a candidate tag name: matching happens
-- entirely inside Postgres, through the one canonical normalize_tag_name()
-- function. src/utils/persian-text.ts mirrors the same logic for
-- client-side use (e.g. de-duplicating a list of Gemini's suggested tags
-- before even querying), but the DB round-trip here is the source of
-- truth for "does this tag already exist" - a client-side JS copy of the
-- normalization could in principle drift from the SQL version over time,
-- and this function makes sure that drift can never cause a false miss.
create or replace function find_tag_by_normalized_name(candidate text)
returns tags
language sql
stable
as $$
  select t.*
  from tags t
  where t.name_normalized = normalize_tag_name(candidate)
  limit 1;
$$;

-- ============================================================================
-- 3. Layer 2 support — tag merging, admin-controlled.
-- ============================================================================

alter table tags add column merged_into_tag_id uuid references tags (id) on delete set null;

create index idx_tags_merged_into on tags (merged_into_tag_id) where merged_into_tag_id is not null;

-- A merge target must itself be canonical (not already merged into
-- something else) - keeps redirect resolution single-hop, no chains.
create or replace function check_merge_target_is_canonical()
returns trigger
language plpgsql
as $$
declare
  target_is_merged boolean;
begin
  if new.merged_into_tag_id is not null then
    if new.merged_into_tag_id = new.id then
      raise exception 'tag % cannot be merged into itself', new.id using errcode = '23514';
    end if;

    select (merged_into_tag_id is not null) into target_is_merged
    from tags where id = new.merged_into_tag_id;

    if target_is_merged then
      raise exception
        'tag % cannot be merged into %, which is itself already merged into another tag - merge into the canonical tag instead',
        new.id, new.merged_into_tag_id
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_tags_merge_target_canonical
before insert or update of merged_into_tag_id on tags
for each row
execute function check_merge_target_is_canonical();

-- A merged (non-canonical) tag can never receive a *new* prompt
-- association - new work always resolves to the canonical tag.
create or replace function check_prompt_tag_not_merged()
returns trigger
language plpgsql
as $$
declare
  is_merged boolean;
begin
  select (merged_into_tag_id is not null) into is_merged
  from tags where id = new.tag_id;

  if is_merged then
    raise exception
      'tag % has been merged into another tag and can no longer be assigned directly - use its canonical replacement',
      new.tag_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger trg_prompt_tags_not_merged
before insert on prompt_tags
for each row
execute function check_prompt_tag_not_merged();

-- Atomic merge: moves every existing prompt_tags association from source
-- to target (deduplicating if a prompt already has both), then marks
-- source as merged. Setting merged_into_tag_id alone does NOT retroactively
-- move existing associations - this function is the only supported way to
-- merge tags for that reason.
create or replace function merge_tags(source_tag_id uuid, target_tag_id uuid)
returns void
language plpgsql
as $$
begin
  if source_tag_id = target_tag_id then
    raise exception 'cannot merge a tag into itself' using errcode = '23514';
  end if;

  -- Re-point associations to the target, skipping any prompt that already
  -- has the target tag (avoids a primary key conflict on prompt_tags).
  insert into prompt_tags (prompt_id, tag_id)
  select pt.prompt_id, target_tag_id
  from prompt_tags pt
  where pt.tag_id = source_tag_id
  on conflict (prompt_id, tag_id) do nothing;

  delete from prompt_tags where tag_id = source_tag_id;

  update tags set merged_into_tag_id = target_tag_id where id = source_tag_id;
end;
$$;

comment on function merge_tags(uuid, uuid) is
  'The only supported way to merge two tags - moves prompt_tags associations atomically, then marks source non-canonical.';

-- ============================================================================
-- 4. Admin tag management view — canonical tags with usage counts, so
--    near-duplicates that slipped past Gemini's instructions are easy to
--    spot and merge (spec Amendment 001: "قابل کنترل و قابل اصلاح از طریق
--    سیستم مدیریت").
-- ============================================================================

create view tag_usage as
select
  t.id,
  t.name,
  count(pt.prompt_id) as prompt_count,
  t.created_at
from tags t
left join prompt_tags pt on pt.tag_id = t.id
where t.merged_into_tag_id is null
group by t.id, t.name, t.created_at
order by prompt_count desc, t.name;

comment on view tag_usage is
  'Canonical (non-merged) tags with prompt counts, for the admin tag management screen.';

-- tag_usage reads through prompts/prompt_tags/tags, all already RLS-enabled
-- with anon/authenticated limited to PUBLISHED-linked rows; the admin
-- Worker route queries this with the service-role key, same as everything
-- else in the admin API.
