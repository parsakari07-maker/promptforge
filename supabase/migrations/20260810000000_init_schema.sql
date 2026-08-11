-- PromptForge — initial schema
--
-- Covers spec sections 15 (status lifecycle), 23-24 (schema + integrity),
-- 26 (idempotency), 30 (security / RLS as defense-in-depth even though the
-- Worker is the only writer and always uses the service-role key).
--
-- Apply with:
--   supabase link --project-ref ztdtxzilsbxccvpvftcq
--   supabase db push

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. Content lifecycle status (spec section 15)
-- ============================================================================

create type prompt_status as enum (
  'RECEIVED',
  'PROCESSING',
  'AI_PROCESSED',
  'READY_FOR_REVIEW',
  'PUBLISHED',
  'ARCHIVED',
  'FAILED'
);

-- ============================================================================
-- 2. prompts — the core content entity (spec section 23 "Prompt entries")
-- ============================================================================

create table prompts (
  id uuid primary key default gen_random_uuid(),

  persian_title text,
  english_prompt text not null,
  status prompt_status not null default 'RECEIVED',
  category text not null default 'image-editing',

  -- Minimal Telegram provenance (spec section 23 "Users / Telegram
  -- identities" — there is no end-user account concept in this product;
  -- Telegram is a content source, not an auth surface, so we track only
  -- the channel + message identifiers needed for idempotency and audit,
  -- not a full "users" table).
  source_channel text not null default 'myprompt_myprompt',
  source_chat_id bigint,
  source_message_id bigint,

  metadata jsonb not null default '{}'::jsonb,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,

  constraint prompts_english_prompt_not_blank check (char_length(trim(english_prompt)) > 0),
  -- Idempotency (spec section 26): the same Telegram message can never
  -- produce two prompt rows.
  constraint prompts_source_unique unique (source_chat_id, source_message_id)
);

create index idx_prompts_status on prompts (status);
create index idx_prompts_created_at on prompts (created_at desc);
create index idx_prompts_published_at on prompts (published_at desc) where status = 'PUBLISHED';

comment on table prompts is 'Core prompt-bank entries. english_prompt is never translated (spec section 9).';

-- ============================================================================
-- 3. tags — normalized Persian tag dictionary (spec section 11)
-- ============================================================================

create table tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now(),

  constraint tags_name_not_blank check (char_length(trim(name)) > 0)
);

create table prompt_tags (
  prompt_id uuid not null references prompts (id) on delete cascade,
  tag_id uuid not null references tags (id) on delete restrict,
  primary key (prompt_id, tag_id)
);

create index idx_prompt_tags_tag_id on prompt_tags (tag_id);

-- ============================================================================
-- 4. prompt_images — 1-2 images per prompt, stored in the prompt-images
--    bucket; only the path is stored here (spec section 12).
-- ============================================================================

create table prompt_images (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid not null references prompts (id) on delete cascade,
  storage_path text not null,
  position smallint not null default 0,
  width int,
  height int,
  mime_type text,
  created_at timestamptz not null default now(),

  constraint prompt_images_position_check check (position >= 0)
);

create index idx_prompt_images_prompt_id on prompt_images (prompt_id);

-- ============================================================================
-- 5. processing_jobs — queue-job-level tracking (spec sections 23, 27).
--    Distinct from prompts.status: a job can retry several times before the
--    underlying prompt ever reaches AI_PROCESSED or FAILED.
-- ============================================================================

create table processing_jobs (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid references prompts (id) on delete set null,

  source_chat_id bigint,
  source_message_id bigint,
  telegram_update_id bigint,

  status text not null default 'PENDING'
    check (status in ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
  retry_count int not null default 0,
  max_retries int not null default 5,
  error_category text
    check (error_category in ('TRANSIENT', 'PERMANENT', 'VALIDATION', 'AUTH', 'UNKNOWN')),
  error_message text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Idempotency at the Telegram-update level (spec section 26).
  constraint processing_jobs_update_unique unique (telegram_update_id)
);

create index idx_processing_jobs_status on processing_jobs (status);
create index idx_processing_jobs_prompt_id on processing_jobs (prompt_id);

-- ============================================================================
-- 6. admin_audit_log — administrative actions (spec sections 17, 23)
-- ============================================================================

create table admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references auth.users (id) on delete set null,
  action text not null,
  prompt_id uuid references prompts (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_admin_audit_log_prompt_id on admin_audit_log (prompt_id);
create index idx_admin_audit_log_created_at on admin_audit_log (created_at desc);

-- ============================================================================
-- 7. Triggers
-- ============================================================================

create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_prompts_updated_at
before update on prompts
for each row
execute function set_updated_at();

create trigger trg_processing_jobs_updated_at
before update on processing_jobs
for each row
execute function set_updated_at();

-- Enforce exactly REQUIRED_TAG_COUNT (3) tags before a prompt can enter
-- READY_FOR_REVIEW or PUBLISHED (spec sections 11, 48, 49). This is a
-- defense-in-depth backstop — the application layer validates this too,
-- but the database is the last line of defense against corrupted content.
create or replace function check_prompt_tag_count()
returns trigger
language plpgsql
as $$
declare
  tag_count int;
begin
  if new.status in ('READY_FOR_REVIEW', 'PUBLISHED') then
    select count(*) into tag_count from prompt_tags where prompt_id = new.id;
    if tag_count <> 3 then
      raise exception 'prompt % must have exactly 3 tags before status %, found %',
        new.id, new.status, tag_count
        using errcode = '23514'; -- check_violation
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_prompts_tag_count
before insert or update of status on prompts
for each row
execute function check_prompt_tag_count();

-- Enforce max 2 images per prompt (spec section 12).
create or replace function check_prompt_image_count()
returns trigger
language plpgsql
as $$
declare
  image_count int;
begin
  select count(*) into image_count from prompt_images where prompt_id = new.prompt_id;
  if image_count >= 2 then
    raise exception 'prompt % already has the maximum of 2 images', new.prompt_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger trg_prompt_images_max_two
before insert on prompt_images
for each row
execute function check_prompt_image_count();

-- ============================================================================
-- 8. Row Level Security
-- ============================================================================
-- The Worker always talks to Supabase with the service-role key, which
-- bypasses RLS entirely — so RLS is not what protects the admin/ingestion
-- paths. It exists as defense-in-depth: if the public anon key is ever used
-- directly against Supabase (now or by a future client), it can only ever
-- read PUBLISHED content, never write anything, and never see unpublished
-- rows, processing_jobs, or admin_audit_log (spec section 21, 30, 60).

alter table prompts enable row level security;
alter table tags enable row level security;
alter table prompt_tags enable row level security;
alter table prompt_images enable row level security;
alter table processing_jobs enable row level security;
alter table admin_audit_log enable row level security;

create policy "public can read published prompts"
on prompts for select
to anon, authenticated
using (status = 'PUBLISHED');

create policy "public can read tags of published prompts"
on prompt_tags for select
to anon, authenticated
using (
  exists (
    select 1 from prompts p
    where p.id = prompt_tags.prompt_id and p.status = 'PUBLISHED'
  )
);

create policy "public can read tag names attached to published prompts"
on tags for select
to anon, authenticated
using (
  exists (
    select 1 from prompt_tags pt
    join prompts p on p.id = pt.prompt_id
    where pt.tag_id = tags.id and p.status = 'PUBLISHED'
  )
);

create policy "public can read images of published prompts"
on prompt_images for select
to anon, authenticated
using (
  exists (
    select 1 from prompts p
    where p.id = prompt_images.prompt_id and p.status = 'PUBLISHED'
  )
);

-- processing_jobs and admin_audit_log intentionally have RLS enabled with
-- NO policies for anon/authenticated: this means nobody but the
-- service-role key (which bypasses RLS) can read or write them at all.

-- Table grants. Supabase projects normally extend baseline SELECT on public
-- schema tables to anon/authenticated via default privileges set up at
-- provisioning time, and RLS is the intended fine-grained gate on top of
-- that. This migration does not rely on that implicit platform behavior —
-- it grants explicitly, so the access model is fully readable from this
-- file alone and does not silently break if project-level defaults ever
-- change. service_role is never listed below because it bypasses RLS and
-- already has full access as the Postgres role Supabase grants it.

grant usage on schema public to anon, authenticated;

grant select on prompts, tags, prompt_tags, prompt_images to anon, authenticated;

-- No grants at all (not even select) on processing_jobs or admin_audit_log
-- for anon/authenticated: belt-and-suspenders on top of RLS having no
-- policies for those roles on those two tables.
