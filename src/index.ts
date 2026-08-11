import type { TelegramIngestJobMessage } from "./queue/types";

/**
 * PromptForge Worker entry point.
 *
 * This is the Phase 1-3 bootstrap: it exists so the project is a valid,
 * deployable Worker (wrangler.jsonc `main` points here) and so `queue()`
 * has a real, non-fake handler that correctly acknowledges messages.
 *
 * NOT implemented yet (see README → Roadmap for the phase they land in):
 *   - Telegram webhook route + signature/secret validation
 *   - Admin API routes (auth, dashboard, prompt management)
 *   - Public API routes (published-content only, for the Eitaa Mini App)
 *   - Real queue() processing (Gemini call, Supabase writes, retries)
 *
 * Until then, this fetch() only answers a health check, and queue() only
 * logs and acknowledges — it does not pretend to process anything.
 */
export default {
  async fetch(request: Request, _env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return new Response("ok", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return new Response("Not found", { status: 404 });
  },

  async queue(batch: MessageBatch<TelegramIngestJobMessage>, _env: Env): Promise<void> {
    for (const message of batch.messages) {
      console.log(`[queue] received job ${message.body.jobId} (bootstrap: not yet processed)`);
      // Bootstrap only: ack so nothing loops forever before real processing
      // logic exists. Real handling (Gemini, Supabase, retries) replaces
      // this in the Queue implementation phase.
      message.ack();
    }
  },
} satisfies ExportedHandler<Env, TelegramIngestJobMessage>;
