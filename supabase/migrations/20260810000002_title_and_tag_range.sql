-- PromptForge — Amendment 002: title preservation + tag count range (1-3)
-- See docs/amendments/002-title-preservation-and-tag-count-range.md.
-- Additive on top of 20260810000000 and 20260810000001 - those are treated
-- as already applied and are not edited.

-- ============================================================================
-- 1. Tag count: 1-3, not "at least 1 with no cap" (Amendment 001's interim
--    behavior in the absence of a stated maximum at the time).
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
    if tag_count < 1 or tag_count > 3 then
      raise exception 'prompt % must have between 1 and 3 tags before status %, found %',
        new.id, new.status, tag_count
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

comment on function check_prompt_tag_count() is
  'Amendment 002: 1-3 standardized tags required, not exactly 3 and not unbounded.';

-- ============================================================================
-- 2. Title provenance — supports "preserve existing title, never let AI
--    silently overwrite it" and the original spec's (section 33) required
--    distinction between AI-generated metadata and admin-edited content.
-- ============================================================================

alter table prompts add column title_source text
  check (title_source in ('source', 'generated', 'admin_edited'));

alter table prompts add constraint prompts_title_source_requires_title
  check (title_source is null or (persian_title is not null and char_length(trim(persian_title)) > 0));

comment on column prompts.title_source is
  'source = preserved from Telegram as-is; generated = Gemini produced it because none existed; admin_edited = an administrator set/changed it. Null = no title yet. The application layer (not a trigger) is responsible for never overwriting an existing title with a "generated" write - see decideTitleAction() in src/gemini/prompts.ts.';
