/**
 * Content lifecycle status (spec section 15).
 * Mirrors the Postgres enum `prompt_status` in
 * supabase/migrations/20260810000000_init_schema.sql — keep both in sync.
 */
export const PROMPT_STATUSES = [
  "RECEIVED",
  "PROCESSING",
  "AI_PROCESSED",
  "READY_FOR_REVIEW",
  "PUBLISHED",
  "ARCHIVED",
  "FAILED",
] as const;

export type PromptStatus = (typeof PROMPT_STATUSES)[number];

/** Persian labels for status values shown in the admin UI (spec section 45). Internal identifiers stay English. */
export const PROMPT_STATUS_LABELS_FA: Record<PromptStatus, string> = {
  RECEIVED: "دریافت‌شده",
  PROCESSING: "در حال پردازش",
  AI_PROCESSED: "پردازش هوش مصنوعی انجام شد",
  READY_FOR_REVIEW: "آماده بررسی",
  PUBLISHED: "منتشرشده",
  ARCHIVED: "بایگانی‌شده",
  FAILED: "خطا",
};

export interface Prompt {
  id: string;
  persianTitle: string | null;
  titleSource: TitleSource | null;
  englishPrompt: string;
  status: PromptStatus;
  category: string;
  sourceChannel: string;
  sourceChatId: number | null;
  sourceMessageId: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
}

export interface Tag {
  id: string;
  name: string;
  createdAt: string;
}

export interface PromptImage {
  id: string;
  promptId: string;
  storagePath: string;
  position: number;
  width: number | null;
  height: number | null;
  mimeType: string | null;
  createdAt: string;
}

/** A prompt with its tags and images attached — the shape returned to the admin panel and the public API. */
export interface PromptWithRelations extends Prompt {
  tags: Tag[];
  images: PromptImage[];
}

/**
 * Amendment 002 (docs/amendments/002-title-preservation-and-tag-count-range.md)
 * sets the final range: 1-3 tags per prompt. Amendment 001 had removed the
 * fixed "exactly 3" rule but left no stated maximum; this is the
 * authoritative range going forward. See src/validation/prompt.ts for the
 * shared validator every layer (Gemini processing, admin API, public API)
 * should import instead of re-checking this independently.
 */
export const MIN_TAG_COUNT = 1;
export const MAX_TAG_COUNT = 3;

/**
 * Where a prompt's title came from (Amendment 002). Drives the
 * "AI-generated metadata vs. admin-edited content" distinction the
 * original spec (section 33) requires in the admin UI, and is how
 * decideTitleAction() (src/gemini/prompts.ts) knows never to overwrite a
 * title that already exists.
 */
export const TITLE_SOURCES = ["source", "generated", "admin_edited"] as const;
export type TitleSource = (typeof TITLE_SOURCES)[number];

/** The maximum number of images a prompt may have (spec section 12). */
export const MAX_IMAGE_COUNT = 2;
