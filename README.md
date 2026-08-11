# PromptForge (پرامپت‌فورج)

Persian-language AI image-editing prompt bank. Telegram is the content
factory; an Eitaa Mini App is the public showcase. Everything in between —
Gemini processing, admin review, publishing — lives in one Cloudflare
Worker backed by Supabase.

> **Status: Phase 3 of 13 core-complete, plus Amendments 001-002 and the
> start of Phase 11 (real Vitest suite, 23 tests passing).** This README
> documents what is actually built and verified so far, not the full
> target system. See [Roadmap](#roadmap) below for what's next. Nothing
> here claims to be deployed or tested against live
> Cloudflare/Supabase/Telegram/Gemini — only what has been validated
> locally.

## Architecture

```text
Telegram (@myprompt_myprompt)
        |  webhook
        v
Cloudflare Worker "promptforge"  --fetch()-->  Cloudflare Queue "promptforge-queue"
        ^                                              |
        |                                          queue()
        |                                              v
        |                                      Gemini 2.5 Flash
        |                                              |
        |                                              v
        |                              Supabase (Postgres + Storage "prompt-images")
        |                                              |
        +---------------- Admin panel (Persian, RTL) --+
                                    |
                              admin review
                                    |
                                    v
                          PUBLISHED prompts only
                                    |
                                    v
                          Public API  -->  Eitaa Mini App
```

One Worker acts as both queue producer (`fetch`) and consumer (`queue`) —
no second Worker, no second Queue, no second Supabase project.

## Tech stack and why

| Layer | Choice | Why |
|---|---|---|
| Runtime | Cloudflare Workers | Already the existing infrastructure (spec requirement) |
| Language | TypeScript 7 (native/Go compiler), strict mode | Fast type-checking, current as of Aug 2026 |
| HTTP routing | [Hono](https://hono.dev) | Small, purpose-built for Workers; one router for the Telegram webhook, admin API, and public API without a second Worker |
| Validation | Zod | Runtime validation of Telegram payloads, Gemini structured output, and admin edits |
| Database | Supabase Postgres (existing project `ztdtxzilsbxccvpvftcq`) | Already the existing infrastructure |
| Admin auth | Supabase Auth | Already part of the existing Supabase project — no new auth service |
| Testing | Vitest + `@cloudflare/vitest-pool-workers` | Runs tests inside the real `workerd` runtime, not a Node.js shim |

Full reasoning for each non-obvious decision is in
[`docs/decisions.md`](./docs/decisions.md) *(added when the corresponding
phase lands — see Roadmap)*.

## What exists right now

- **Project scaffold**: `package.json`, `tsconfig.json`, `wrangler.jsonc`,
  `.gitignore`, `.env.example`.
- **`wrangler.jsonc`**: reuses the existing `promptforge` Worker and
  `promptforge-queue` Queue exactly as specified (producer binding
  `PROMPT_QUEUE`, no dead-letter queue — that would be a second Queue).
- **`src/index.ts`**: a minimal, honest bootstrap. `fetch()` answers
  `GET /health` and 404s everything else; `queue()` logs and acknowledges
  each message. Real routing and real job processing are not implemented
  yet (see Roadmap) — this file does not pretend otherwise.
- **Database schema** (`supabase/migrations/20260810000000_init_schema.sql`
  + `20260810000001_tag_semantic_standardization.sql`
  + `20260810000002_title_and_tag_range.sql`, see
  [Amendment 001](./docs/amendments/001-tag-semantic-standardization.md)
  and [Amendment 002](./docs/amendments/002-title-preservation-and-tag-count-range.md)):
  the full `prompts` / `tags` / `prompt_tags` / `prompt_images` /
  `processing_jobs` / `admin_audit_log` schema, with:
  - a Postgres trigger requiring **between 1 and 3** standardized tags
    before a prompt reaches `READY_FOR_REVIEW`/`PUBLISHED` (Amendment 002 —
    the original "exactly 3" was revoked by Amendment 001, then Amendment
    002 set the final range once "no fixed number" turned out to still
    need an explicit ceiling);
  - **tag semantic standardization**: a generated `name_normalized` column
    with a unique index blocks orthographic duplicates (spacing, ي/ی,
    ك/ک, diacritics — Layer 1), and an admin-controlled `merge_tags()`
    function folds true synonyms ("افزایش کیفیت" / "کیفیت بالا") into one
    canonical tag, atomically moving every existing association (Layer 2,
    admin-correctable);
  - **title provenance** (`prompts.title_source`: `source` / `generated` /
    `admin_edited`, Amendment 002): a check constraint ensures it's only
    ever set alongside a non-blank title — the actual "never let AI
    overwrite an existing title" rule is an application-layer contract
    (`decideTitleAction()`, below), since the database can't distinguish
    an AI-reprocessing write from an admin edit by itself;
  - a trigger that blocks a **3rd image** on any prompt;
  - a unique constraint on `(source_chat_id, source_message_id)` for
    Telegram-level idempotency;
  - Row Level Security enabled on every table, with explicit `anon`/
    `authenticated` grants restricted to reading `PUBLISHED` content only
    (defense-in-depth — the Worker itself always uses the service-role key
    and never relies on RLS to protect the admin/ingestion paths).

  All three migrations have been applied together to a real local
  PostgreSQL 16 instance and exercised with 30+ behavioral tests (tag
  range 0-4, image cap, idempotency, `updated_at`, RLS isolation,
  orthographic-duplicate rejection, the full tag-merge workflow, and the
  `title_source` constraint) — not just checked for syntax.
- **Tag resolution** (`src/supabase/tags.ts`): `findOrCreateTag` (Layer 1
  lookup + merge-redirect, via the DB's own normalization function so a
  client-side copy can never drift from it), `mergeTags` (admin action),
  `listTagsWithUsage` (backs the future admin tag management screen).
- **Gemini instructions + title decision** (`src/gemini/prompts.ts`): the
  literal tagging instruction text implementing the semantic-reuse rules,
  the title-generation instruction text, and `decideTitleAction()` — the
  pure preserve-vs-generate decision the future Gemini service must call
  before ever writing to `persian_title`. Written and reviewable now,
  composed into the full Gemini call once the client exists (Gemini
  phase).
- **Shared validation** (`src/validation/prompt.ts`): `validateTagCount`
  (1-3) and `isValidTitle`/`isValidEnglishPrompt` — the one place these
  rules are defined, so Gemini processing, the admin API, and the public
  API import the same functions instead of each re-implementing "1 to 3"
  and drifting apart (Amendment 002 section 6).
- **Real test suite, not throwaway scripts** (`tests/`, `vitest.config.ts`):
  23 tests currently passing via `npm test`, running inside the actual
  Workers runtime through `@cloudflare/vitest-pool-workers`'s current
  `cloudflareTest()` plugin API (the older `defineWorkersConfig` wrapper
  was removed in v0.13 for Vitest 4 — this project uses the current one).
  Covers the normalization function (including proving it does *not*
  match true synonyms), the shared validators, and the Gemini
  instruction/decision functions.

## Amendments to the master spec

Tracked in [`docs/amendments/`](./docs/amendments/) as separate, dated
files rather than silently editing the original spec text:

- [001 — Semantic tag standardization](./docs/amendments/001-tag-semantic-standardization.md):
  replaces "exactly 3 tags per prompt" with a standardized, semantically
  non-duplicate tag system with admin-controlled merging.
- [002 — Title preservation + tag count range](./docs/amendments/002-title-preservation-and-tag-count-range.md):
  sets the final tag range (1-3, superseding 001's unbounded interim
  rule) and adds title preservation rules + provenance tracking.

## Explicit decisions made where the spec left an implementation detail open

- **Router**: Hono, for the reasons above.
- **Admin panel serving**: same Worker, via a static-assets binding added
  once the admin frontend actually exists (Admin phase) — not a second
  Worker.
- **Admin auth**: Supabase Auth. The admin SPA authenticates directly with
  Supabase Auth, then sends the resulting JWT to the Worker's
  `/api/admin/*` routes as a Bearer token. The Worker verifies that JWT
  server-side and only then uses the service-role key to perform the
  privileged operation — the service-role key never leaves the Worker.
- **No dead-letter queue**: configuring one would mean creating a second
  Cloudflare Queue, which the spec explicitly forbids. Terminal job
  failures are instead recorded as `FAILED` on `processing_jobs` and the
  queue message is acknowledged (not left to redeliver forever). Manual
  retry from the admin panel covers the rest (spec section 17).
- **No GitHub Actions CI/CD**: the spec's deployment path is Cloudflare
  Workers Builds (dashboard Git integration on push), which already
  handles build+deploy — adding a parallel GitHub Actions workflow would
  be the "unnecessary infrastructure" the spec explicitly warns against.
- **Telegram ingestion mechanism**: the bot must be added as an
  **admin of `@myprompt_myprompt`** for Telegram to deliver `channel_post`
  webhook updates for new posts in that channel. This is a manual action
  only the channel owner can do (tracked in the final report's "remaining
  manual actions" once we reach deployment).
- **`.env.example` vs Wrangler's real local-dev mechanism**: the spec asks
  for `.env.example` (done, above). Cloudflare Workers' actual local-dev
  secret mechanism is a git-ignored `.dev.vars` file, not `.env` — both
  are documented and both are in `.gitignore`.

## Local setup (what's possible today)

```bash
npm install
npm run typecheck        # tsc --noEmit — currently passes
npm run types             # regenerates worker-configuration.d.ts from wrangler.jsonc
npm test                  # vitest run — 23 tests currently passing
```

To apply the database schema to the real Supabase project:

```bash
npx supabase login
npx supabase link --project-ref ztdtxzilsbxccvpvftcq
npx supabase db push
```

Everything past this point (Telegram webhook, Gemini calls, `wrangler
deploy`, live verification) requires phases that haven't been built yet,
plus credentials and network access this repository's automated build
process does not have — see Roadmap.

## Roadmap

Matches spec section 55.

- [x] Phase 1 — Repository scaffold
- [x] Phase 2 — Infrastructure configuration (Wrangler, TypeScript)
- [x] Phase 3 — Database schema + migration
- [ ] Phase 4 — Core Worker (routing, config loading, logging, error handling, validation utilities)
- [ ] Phase 5 — Queue producer/consumer, retry, idempotency
- [ ] Phase 6 — Telegram ingestion (webhook, parsing, ad removal)
- [ ] Phase 7 — Gemini structured processing
- [ ] Phase 8 — Supabase Storage (image handling)
- [ ] Phase 9 — Admin panel (auth, dashboard, prompt management, title review/editing, **tag management/merge screen — Amendment 001-002**) — Persian, RTL
- [ ] Phase 10 — Public API for the Eitaa Mini App
- [~] Phase 11 — Tests (unit, integration, e2e) — **started early**: `vitest.config.ts` set up with the current `@cloudflare/vitest-pool-workers` API, 23 tests passing for the pieces built so far (normalization, shared validation, Gemini instruction/decision functions). Telegram/Queue/Supabase/Admin/e2e test suites still pending those phases.
- [ ] Phase 12 — Deploy (requires the repository owner: GitHub push + Cloudflare Workers Builds)
- [ ] Phase 13 — Production verification (requires the repository owner: live Telegram/Gemini/Supabase checks)

## Environment variables

See `.env.example`. All four are Worker **secrets**, never build-time vars,
never committed, never sent to the frontend.

## License

Not yet decided by the project owner.
