# Superset Self-Hosting Cost Analysis

Analysis of every external service dependency required to self-host the Superset
monorepo backend, whether each service is paid, and what alternatives exist.

---

## Summary

| Category | Service | Required? | Has Free Tier? | Paid at Scale? | Self-Hostable Alternative? |
|---|---|---|---|---|---|
| Database | Neon PostgreSQL | Yes | Yes (0.5 GiB) | Yes | Any PostgreSQL instance |
| Real-time sync | ElectricSQL | Yes | Yes (limited) | Yes | Self-hosted Electric |
| Job queue | Upstash QStash | Yes | Yes (500 msgs/day) | Yes | BullMQ, Inngest, custom |
| KV / Rate limiting | Upstash Redis | Yes | Yes (10K cmds/day) | Yes | Self-hosted Redis |
| File storage | Vercel Blob | Yes | Yes (included w/ Vercel) | Yes | S3, MinIO, R2 |
| Email | Resend | Yes | Yes (100 emails/day) | Yes | Postmark, SES, self-hosted SMTP |
| Payments | Stripe | Only if billing | No free tier (pay per txn) | Yes | N/A (skip if no billing) |
| Error tracking | Sentry | No (optional) | Yes (5K errors/mo) | Yes | Self-hosted Sentry, GlitchTip |
| Analytics | PostHog | No (optional) | Yes (1M events/mo) | Yes | Self-hosted PostHog |
| Web search | Tavily | No (optional) | Yes (1K searches/mo) | Yes | SerpAPI, Brave Search |
| AI / LLM | Anthropic API | Yes (for chat/Slack agent) | No | Yes (pay per token) | Any OpenAI-compatible API |
| Auth (OAuth) | Google OAuth | Yes | Free | Free | Any OIDC provider |
| Auth (OAuth) | GitHub OAuth | Yes | Free | Free | -- |
| Integration | Linear OAuth app | Yes (for Linear) | Free to register | Free | -- |
| Integration | GitHub App | Yes (for GitHub) | Free to register | Free | -- |
| Integration | Slack App | Yes (for Slack) | Free to register | Free | -- |
| Real-time chat | Durable Streams | Yes (for chat) | Unknown | Unknown | Needs investigation |
| Edge proxy | Cloudflare Workers | No (optional) | Yes (100K req/day) | Yes | API-level proxy included |
| Hosting | Vercel | No | Yes (hobby) | Yes | Any Node.js host |

---

## Detailed Breakdown

### 1. Neon PostgreSQL (DATABASE_URL, DATABASE_URL_UNPOOLED)

**What it does:** Primary relational database for all app data, auth, tasks,
integrations, subscriptions.

**Where used:** `packages/db/src/client.ts` -- uses `@neondatabase/serverless`
driver with Drizzle ORM.

**Pricing:**
- Free tier: 0.5 GiB storage, 1 project, 100 hours of compute/month
- Pro: starts at $19/month

**Self-host alternative:** Any PostgreSQL 15+ instance. Swap the Neon serverless
driver for a standard `pg` or `postgres.js` driver in `packages/db/src/client.ts`.
The Drizzle schema is standard PostgreSQL.

**Verdict:** Free tier sufficient for development/small deployments. Replaceable.

---

### 2. ElectricSQL (ELECTRIC_URL, ELECTRIC_SECRET, ELECTRIC_SOURCE_*)

**What it does:** Real-time data sync between server and clients (desktop, mobile,
web). Provides shape-based streaming so the UI updates without polling.

**Where used:**
- `apps/api/src/app/api/electric/` -- API-level proxy
- `apps/electric-proxy/` -- Cloudflare Workers edge proxy
- Desktop + Mobile collections providers

**Pricing:**
- Electric Cloud: free tier exists, paid plans for production
- Self-hosted: Electric is open source (Apache 2.0) -- can run your own instance

**Self-host alternative:** Run the Electric sync service yourself alongside your
PostgreSQL instance. Requires configuring replication slots.

**Verdict:** Can be fully self-hosted. Free tier for small-scale use.

---

### 3. Upstash QStash (QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY)

**What it does:** Serverless job queue / webhook delivery. Used to queue and verify
background jobs for:
- GitHub initial sync (`apps/api/src/app/api/github/jobs/`)
- Linear initial sync (`apps/api/src/app/api/integrations/linear/jobs/`)
- Slack mention/message processing (`apps/api/src/app/api/integrations/slack/jobs/`)
- Stripe billing notifications (`apps/api/src/app/api/integrations/stripe/jobs/`)

**Where used:** Every `callback/route.ts` for integrations publishes jobs via
`qstash.publishJSON()`. Every `jobs/*/route.ts` verifies signatures via
`@upstash/qstash` Receiver.

**Pricing:**
- Free tier: 500 messages/day, 5 topics
- Pay-as-you-go: $1 per 100K messages

**Self-host alternative:** Replace with BullMQ + Redis, Inngest, Temporal, or
direct HTTP calls. Requires rewriting the publish/verify pattern in each
integration callback and job route. The dev mode already skips QStash signature
verification (`isDev` check), suggesting the codebase is partially prepared for
a non-QStash path.

**Verdict:** Free tier likely sufficient for personal use. Replacement is
non-trivial but well-scoped (8-10 files).

---

### 4. Upstash Redis (KV_REST_API_URL, KV_REST_API_TOKEN, KV_URL)

**What it does:** Key-value store used for:
- Rate limiting (web search: 1000 req/day per user)
- Auth rate limiting (invitation limits)

**Where used:**
- `apps/api/src/app/api/chat/tools/web-search/route.ts`
- `packages/auth/` (rate limiting)

**Pricing:**
- Free tier: 10K commands/day, 256MB storage
- Pro: $10/month+

**Self-host alternative:** Any Redis instance. Swap the `@upstash/redis` HTTP
client for `ioredis` or `redis`. The `@upstash/ratelimit` library would need
replacement (e.g., `rate-limiter-flexible`).

**Verdict:** Free tier sufficient. Easily replaceable with standard Redis.

---

### 5. Vercel Blob (BLOB_READ_WRITE_TOKEN)

**What it does:** File/image storage for chat attachments.

**Where used:** `apps/api/src/app/api/chat/[sessionId]/attachments/route.ts` --
uploads files via `@vercel/blob` `put()`.

**Pricing:**
- Included with Vercel (Hobby: 100MB, Pro: 1GB+)
- Standalone: $5/month for 1GB

**Self-host alternative:** Replace with S3, Cloudflare R2, MinIO, or any S3-
compatible store. Only one file (`attachments/route.ts`) uses the Blob API.

**Verdict:** Cheap. Trivially replaceable.

---

### 6. Resend (RESEND_API_KEY)

**What it does:** Transactional email delivery for:
- Subscription notifications (started, cancelled, payment failed)
- Member billing notifications (seat added/removed)
- Team invitations

**Where used:** `packages/email/` contains React Email templates.

**Pricing:**
- Free tier: 100 emails/day, 1 domain
- Pro: $20/month for 50K emails

**Self-host alternative:** Amazon SES ($0.10/1K emails), Postmark, Mailgun,
or any SMTP server. Would need to swap the Resend SDK for another transport.

**Verdict:** Free tier likely sufficient. Easy to replace.

---

### 7. Stripe (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRO_*_PRICE_ID)

**What it does:** Payment processing for Pro subscriptions. Handles:
- Subscription lifecycle (create, cancel, change plan)
- Seat-based billing (add/remove members)
- Webhook events for payment success/failure

**Where used:**
- `apps/api/src/app/api/integrations/stripe/` -- webhook handlers, Slack notifications
- `packages/email/` -- billing email templates
- `apps/web/`, `apps/admin/` -- billing portal

**Pricing:** 2.9% + $0.30 per transaction. No monthly fee.

**Self-host alternative:** None needed if you are not charging users. If you
are self-hosting for personal/team use, you can skip Stripe entirely. The env
vars are required by the env validation but can be set to dummy values with
`SKIP_ENV_VALIDATION=1`.

**Verdict:** Free if not billing. No alternative needed for self-hosting.

---

### 8. Sentry (SENTRY_AUTH_TOKEN, NEXT_PUBLIC_SENTRY_DSN_*)

**What it does:** Error tracking and performance monitoring across all Next.js
apps (API, web, admin, docs, marketing) and the desktop Electron app.

**Where used:** Every `next.config.ts` wraps with `withSentryConfig()`. Every
app has `sentry.server.config.ts` and `sentry.edge.config.ts`.

**Pricing:**
- Free tier: 5K errors/month, 10K transactions
- Team: $26/month

**Self-host alternative:** All Sentry DSN env vars are optional. Set them to
empty and Sentry is disabled (`enabled: !!env.NEXT_PUBLIC_SENTRY_DSN_*`). Or
self-host Sentry (open source) / use GlitchTip.

**Verdict:** Fully optional. Disabled when DSN is unset.

---

### 9. PostHog (NEXT_PUBLIC_POSTHOG_KEY, NEXT_PUBLIC_POSTHOG_HOST)

**What it does:** Product analytics and event tracking across web, admin,
marketing, docs, desktop, and mobile apps.

**Where used:** Every app's `instrumentation-client.ts` initializes PostHog.
Marketing has analytics helpers in `src/lib/analytics/`.

**Pricing:**
- Free tier: 1M events/month, session replay
- Self-hosted: open source (MIT)

**Self-host alternative:** Self-host PostHog, or remove the PostHog
initialization. The desktop app uses `posthog-js` and `posthog-node`.

**Verdict:** Fully optional. Can self-host or omit.

---

### 10. Anthropic API (ANTHROPIC_API_KEY)

**What it does:** Powers the built-in chat UI and the Slack bot agent. Used for:
- Chat completions in the desktop app
- Slack @mention agent (`apps/api/src/app/api/integrations/slack/events/utils/run-agent/`)
- Error message formatting for Slack

**Where used:**
- `@anthropic-ai/sdk` direct usage in Slack agent
- `@ai-sdk/anthropic` in desktop chat via Vercel AI SDK

**Pricing:** Pay per token. No free tier.
- Claude Sonnet: ~$3/M input tokens, ~$15/M output tokens
- Claude Haiku: ~$0.25/M input, ~$1.25/M output

**Self-host alternative:** The desktop app supports OpenRouter, AWS Bedrock,
Google Vertex, and any Anthropic-compatible API as documented in
`apps/docs/content/docs/providers.mdx`. The Slack agent specifically uses the
Anthropic SDK and would need modification for other providers.

**Verdict:** Required for AI features. Cost depends on usage. Terminal agents
(Claude Code, Codex, etc.) use their own API keys, not this one.

---

### 11. Tavily (TAVILY_API_KEY)

**What it does:** Web search for the chat UI's web search tool.

**Where used:** `apps/api/src/app/api/chat/tools/web-search/route.ts`

**Pricing:**
- Free tier: 1,000 searches/month
- Paid: $100/month for 10K searches

**Self-host alternative:** Replace with SerpAPI, Brave Search API, or Exa.
The env var is optional -- web search is disabled when unset.

**Verdict:** Optional. Disabled when key is absent.

---

### 12. Durable Streams (DURABLE_STREAMS_URL, DURABLE_STREAMS_SECRET)

**What it does:** Event streaming infrastructure for the chat feature. Used to
stream chat messages in real-time between the API and desktop client.

**Where used:** `apps/api/src/app/api/chat/lib.ts` -- creates, appends to,
and reads from durable streams. `@durable-streams/client` npm package.

**Pricing:** Unknown. This appears to be an early-stage/niche service. The
`@durable-streams/client` package is used with a remote URL.

**Self-host alternative:** Unclear. The `durable-streams` package is not widely
documented. May need replacement with SSE, WebSockets, or a different event
streaming approach if self-hosting without access to the service.

**Verdict:** Required for chat. Pricing and self-hosting path unclear.

---

### 13. OAuth App Registrations (Free)

These are configuration-only -- no source code, no cost:

| App | Where to register | Env vars needed |
|---|---|---|
| Google OAuth | console.cloud.google.com | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET |
| GitHub OAuth | github.com/settings/developers | GH_CLIENT_ID, GH_CLIENT_SECRET |
| GitHub App | github.com/settings/apps | GH_APP_ID, GH_APP_PRIVATE_KEY, GH_WEBHOOK_SECRET |
| Linear OAuth | linear.app/settings/api | LINEAR_CLIENT_ID, LINEAR_CLIENT_SECRET, LINEAR_WEBHOOK_SECRET |
| Slack App | api.slack.com/apps | SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, SLACK_SIGNING_SECRET |

All are free to register. The GitHub App install URL is hardcoded to
`github.com/apps/superset-app` in `apps/api/src/app/api/github/install/route.ts:49`
and must be changed to your own app's slug.

---

### 14. Cloudflare Workers (electric-proxy)

**What it does:** Edge proxy for ElectricSQL streams, handling JWT verification
and row-level security filtering.

**Where used:** `apps/electric-proxy/` -- Cloudflare Workers app with
`wrangler.jsonc`.

**Pricing:**
- Free tier: 100K requests/day
- Paid: $5/month + $0.50/M requests

**Self-host alternative:** The API already includes an equivalent proxy at
`apps/api/src/app/api/electric/[...path]/route.ts`. The Workers version is
an optimization, not a requirement.

**Verdict:** Optional. The API-level proxy works without it.

---

### 15. Hosting Platform (Vercel)

The Next.js apps (`apps/web`, `apps/api`, `apps/admin`, `apps/marketing`,
`apps/docs`) use Vercel-specific features (`@t3-oss/env-nextjs/presets-zod`
Vercel preset, `automaticVercelMonitors`, Vercel Blob).

**Self-host alternative:** Deploy on any Node.js host (Railway, Fly.io,
self-hosted). Remove Vercel-specific presets. Use standalone Next.js output.

**Verdict:** Not locked in. Requires minor config changes for non-Vercel hosts.

---

## Cost Estimate for Minimal Self-Hosting

For a personal or small-team deployment using free tiers where possible:

| Service | Monthly Cost |
|---|---|
| PostgreSQL (Neon free / self-hosted) | $0 |
| ElectricSQL (self-hosted or free tier) | $0 |
| Upstash QStash (free tier) | $0 |
| Upstash Redis (free tier) | $0 |
| Vercel Blob (or S3/R2) | $0-5 |
| Resend (free tier) | $0 |
| Anthropic API (chat + Slack agent) | $5-50+ (usage-dependent) |
| Sentry (skip or free tier) | $0 |
| PostHog (skip or free tier) | $0 |
| Tavily (skip or free tier) | $0 |
| Durable Streams | Unknown |
| Hosting (Railway/Fly/self-hosted) | $0-20 |
| OAuth apps (GitHub, Linear, Slack, Google) | $0 |
| **Total** | **$5-75+/month** |

The dominant cost is Anthropic API usage for the AI chat features. Everything
else can run on free tiers for small-scale deployments.

---

## Code Changes Required for Self-Hosting

1. **GitHub App slug** -- change hardcoded `superset-app` in
   `apps/api/src/app/api/github/install/route.ts:49`
2. **ElectricSQL proxy URL** -- change defaults in
   `apps/desktop/electron.vite.config.ts:174-179` and
   `apps/desktop/src/renderer/env.renderer.ts:21-24`
3. **Vercel Blob** -- replace `@vercel/blob` with S3-compatible SDK in
   `apps/api/src/app/api/chat/[sessionId]/attachments/route.ts`
4. **QStash** (optional) -- replace with BullMQ/Redis in integration callbacks
   and job routes
5. **Upstash Redis** -- replace with standard Redis client
6. **Durable Streams** -- investigate self-hosting or replacement
7. **Remove Vercel presets** -- strip `@t3-oss/env-nextjs/presets-zod` Vercel
   preset from env configs if not deploying on Vercel
