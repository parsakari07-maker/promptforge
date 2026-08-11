/**
 * Message body placed on `promptforge-queue` by the fetch() producer and
 * read back by the queue() consumer. Kept intentionally small — the queue
 * message is a pointer to work, not the payload itself; the consumer loads
 * the actual Telegram message content by re-fetching it (or from what was
 * already persisted to `processing_jobs`) rather than carrying large
 * payloads through the queue.
 */
export interface TelegramIngestJobMessage {
  /** processing_jobs.id — created by fetch() before enqueueing. */
  jobId: string;
  /** Telegram's own update_id, used for idempotency/dedup. */
  telegramUpdateId: number;
  sourceChatId: number;
  sourceMessageId: number;
  enqueuedAt: string;
}

/** Job-level status, distinct from the content-level PromptStatus (spec section 23 "processing jobs"). */
export const PROCESSING_JOB_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
] as const;

export type ProcessingJobStatus = (typeof PROCESSING_JOB_STATUSES)[number];

/** Whether a failure is worth retrying (spec section 27). */
export const ERROR_CATEGORIES = [
  "TRANSIENT",
  "PERMANENT",
  "VALIDATION",
  "AUTH",
  "UNKNOWN",
] as const;

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

/** Error categories that are safe to retry automatically. TRANSIENT only — everything else needs a human or a code fix. */
export const RETRYABLE_ERROR_CATEGORIES: ReadonlySet<ErrorCategory> = new Set(["TRANSIENT"]);
