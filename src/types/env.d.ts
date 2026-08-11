// Extends the auto-generated `Env` interface (worker-configuration.d.ts,
// regenerate with `npm run types`) with the four Worker secrets. Wrangler
// cannot see these from wrangler.jsonc because secrets are intentionally
// not declared there — they only exist once set with `wrangler secret put`.
//
// No import/export statements in this file on purpose: that keeps it a
// global script so TypeScript merges it into the same `Env` interface
// declared in worker-configuration.d.ts, instead of shadowing it.

interface Env {
  /** Telegram Bot API token. Set via: wrangler secret put TELEGRAM_BOT_TOKEN */
  readonly TELEGRAM_BOT_TOKEN: string;
  /** Gemini API key. Set via: wrangler secret put GEMINI_API_KEY */
  readonly GEMINI_API_KEY: string;
  /** Supabase project URL. Set via: wrangler secret put SUPABASE_URL */
  readonly SUPABASE_URL: string;
  /**
   * Supabase service-role key. Server-side only — never send this to a
   * browser or admin frontend response. Set via:
   * wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   */
  readonly SUPABASE_SERVICE_ROLE_KEY: string;
}
