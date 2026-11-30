# Blog automation (drafts for review)

Automated research and drafting of TryAITools blog articles. **It never publishes on its own**: every article is saved as
a draft that the owner reviews, edits, approves, rejects, schedules or deletes. **Automation is OFF by default**, and
there is no "fully automatic" mode (`AUTO_PUBLISH_ALLOWED = false` in code, not a setting).

Status (2026-11-30): implemented and tested in the worktree `feature/blog-automation` only. Not merged, not deployed.
Integration plan: [blog-automation-integration.md](blog-automation-integration.md).

## Architecture
| Part | File |
|---|---|
| Migration / rollback (number provisional) | `migrations/0019_blog_automation.sql`, `db/rollback/0019_blog_automation.down.sql` |
| Settings (validated; OFF by default; approval only) | `src/lib/blog-auto/settings.ts` |
| Schedule in the owner's time zone | `src/lib/blog-auto/schedule.ts` |
| Topic candidates, duplicate / cannibalisation checks | `src/lib/blog-auto/topics.ts` |
| Research (robots.txt, https, caps) | `src/lib/blog-auto/research.ts` |
| Gemini client (free tier, Flash-Lite + Flash, streaming, fallback, quota stop) | `src/lib/blog-auto/gemini.ts` |
| Prompts, JSON schemas, Markdown assembly | `src/lib/blog-auto/write.ts` |
| Inputs for the gates (public pages, link checks, related posts/news) | `src/lib/blog-auto/context.ts` |
| The 13 quality gates | `src/lib/blog-auto/checks.ts` |
| A run: guard, lock, stages, resume, log, save, regenerate | `src/lib/blog-auto/run.ts` |
| Owner review: re-check, approve, reject, schedule, rename, scheduled publishing | `src/lib/blog-auto/review.ts`, `fingerprint.ts` |
| Admin operations (status, settings, enable/disable/stop, runs) | `src/lib/blog-auto/admin.ts` |
| Cron Worker entry (bundled as `.output/server/blog-cron.mjs`) | `src/lib/blog-auto/cron.ts`, `scripts/static/build-gate.mjs` |
| Cron Worker config (preview; not deployed) | `wrangler.blog-cron.jsonc` |
| Admin API routes | `src/lib/admin/api.ts` (`blog-automation/*`, `blog/<slug>/review`) |
| Admin screens | `src/components/admin/BlogAutomation.tsx`, `BlogView.tsx` (Automation tab, review panel, SEO fields) |
| Blog freshness key (`meta.blog_version`) | `src/static/freshness.ts`, `gate.ts`, `scripts/static/prerender.mjs`, `src/lib/admin/db.ts` |
| Editorial Team as `Organization` in structured data | `src/lib/content/seo.ts` |
| Tests | `src/test/blog-auto.test.ts`, `blog-auto-integration.test.ts`, `helpers/blog-auto-fixtures.ts` |
| Local end-to-end harness | `scripts/blog-auto/e2e-local.ts` |

**Separate from AI News**: own cron Worker (`tryaitools-blog-cron-preview`), bundle, schedule, secret
(`BLOG_GEMINI_API_KEY` from its own Google project), settings row, tables and lock. It only *reads* AI News (topic ideas,
duplicate checks) and reuses pure helpers (`news/dedupe.ts`, `news/robots.ts`, `tools/review-draft.ts` `pageText` /
`grounded`, `admin/similarity.ts`). It never writes `news_*`, `news_version` or the news Workers. The Admin API loads it
lazily (`import()`), so it is not in the chunk every other request loads.

### Data (migration 0019)
- `blog_posts` + `category`, `origin` (`manual`/`auto`), `review_state` (`pending_review`, `needs_research`, `approved`,
  `rejected`), `main_keyword`, `search_intent`, `topic_key`, `research` (topic, candidate, excluded candidates, claims
  with quotes, FAQs, editor review), `quality` (13 gates, score, content fingerprint), `run_id`, `scheduled_for`.
- `blog_sources`: the pages a draft was written from, with the text its claims were checked against (Admin only).
- `blog_topics`: every topic ever generated / rejected / deleted / published (no foreign key: outlives a deleted post).
- `blog_runs`: one row per run; `slot_key` UNIQUE; status, stage, attempts, Gemini calls/tokens, per-stage state, log.
- `site_settings` row `blog_automation` (seeded OFF); `meta` row `blog_version`.

Categories: News & Trends, Tool Comparisons, Guides & Tutorials, Use Cases, New Tools & Updates.
Author: always "TryAITools Editorial Team" (structured data: `Organization`).

## A run
Stages: **topic → research → write → check → gates → save**. Each stage stores its result on the run row.
- **Cron** (every 30 minutes): one stage per invocation, so each gets its own Workers Free 10 ms CPU and 50
  subrequests; research fetches at most 3 pages per invocation. A draft takes about 5–6 ticks (~2.5–3 hours).
- **Admin "Generate now" / "Run test" / "Regenerate"**: all stages in the request; if the request is cut off, the
  cron continues the run from its last stage.

1. **Guard**: emergency stop → nothing. Scheduled runs need automation ON and a due slot (default Mon/Wed/Fri 10:00
   Asia/Kolkata). Not while another run is active, after a Gemini quota error the same Pacific-time day, past 20 Gemini
   calls in a day, past the limits (1 per day, 3 per week; manual and test runs: 5 each per day).
2. **Lock**: `INSERT OR IGNORE` with the slot key, only if no run is active. A planned pause (`queued`, no error) is
   continued without counting an attempt; a crash (no heartbeat for 20 min) or an error is retried, at most 3 attempts.
3. **Topic**: candidates from AI News (stories several publishers covered, 14 days), recently reviewed tools,
   comparisons within a category, the owner's queue. Excluded: anything close to any blog post (any status),
   `blog_topics`, earlier runs that produced a draft or were skipped as duplicates (180 days; test and failed runs do not
   count), AI News titles (30 days), tool pages, category pages; candidates an earlier run already chose. Similarity needs
   at least 2 significant words on both sides (otherwise only an exact match counts). One Gemini call picks one topic or
   "none" → **skipped** (no filler).
4. **Research**: up to 6 pages (robots.txt for our agent and `Google-Extended`, https, 8 s, 200 KB, ≥ 120 words, no
   images). Needs ≥ 3 sources, ≥ 2 publishers for news, and for a single-tool or single-story topic a page from the
   subject's own site. Otherwise **skipped** before any writing call.
5. **Write**: one Gemini call (JSON); every factual sentence listed as a claim with a verbatim quote; internal links only
   from a supplied list of real pages; code assembles the Markdown and the Sources list; unique slug; canonical = own URL.
6. **Check**: one Gemini "editor" call; reachability of every source and external link.
7. **Gates**: the 13 gates (pure CPU; compares only with related posts/news and the 5 most recent posts' headings).
8. **Save**: draft with `pending_review` (all 13 pass) or `needs_research` (reasons stored), sources, topic tombstone,
   `blog_version`, audit row (`automation@blog`). The quality result carries a SHA-256 fingerprint of the judged text.

## Quality gates (all 13 mandatory)
| Gate | Fails when |
|---|---|
| Topic originality / duplicate | duplicate topic; > 25 % of its 3-word sequences match a related post, > 20 % related news; editor originality < 4 |
| Factual verification | no claims; an evidence quote not (near-)verbatim in its source (a "…"-stitched quote only if every fragment is, in order); a figure in a claim not in its source; a claim not stated in the article (its words or a close paraphrase: 70 % of its key words and all its figures in one sentence); a comparison title naming a product no source covers; any editor accuracy concern |
| Sources present and accessible | < 3 sources (sources no claim uses are dropped before the checks); a source unreachable now |
| No unsupported statistics or claims | a number, %, amount or year in the text appears in no source; a quotation is in no source |
| Appropriate length | body 1,100–2,000 words (writer asked for 1,200–1,600; one revision if under 1,150); intro 60–180; conclusion 50–200; excerpt 120–300 characters |
| Structure and headings | H1 in body; 4–12 H2; H3 before any H2; empty section; duplicate H2; FAQ not 3–6 |
| Useful introduction and conclusion | intro lacks the keyword; editor intro or conclusion < 4 |
| Working links | < 3 internal links; an internal link not a public page; an external link not https, unsafe or broken |
| SEO metadata | SEO title not 30–60, meta not 120–160, bad or used slug, canonical not self, missing keyword/intent/title, keyword > 2.5 %, keyword not in title, no H2 on the keyword |
| No excessive repetition | repeated sentence; a 4-word phrase > 5 times; > 2 paragraphs with the same opening; same heading template as a recent post |
| No plagiarism / copying | > 8 % of its 8-word sequences in one source; a verbatim run > 20 words |
| Human-readable and useful | reading grade > 12 (> 13 for tool comparisons; headings and list items count as their own sentences); editor usefulness < 4 or readability < 3 |
| Category | not one of the 5; editor says it does not fit |
The editor review can fail a draft but never make a failed code check pass.

## Owner review (Admin → Blog)
- **Posts** tab: filters for Pending review / Needs research / Approved / Scheduled / Rejected / Automated / By hand.
- **Automation** tab: state (OFF / ON – approval required / STOPPED), **Emergency stop** (reason), Enable / Disable,
  Generate now, Run test (saves no draft), next and last run, active run, counts, failures (7 days), quota state,
  settings (days, half-hour times, time zone, max per day/week, topic queue; mode fixed to approval), runs with logs.
- **Draft review panel** (automated drafts): gates with reasons, score, sources with their claims and quotes,
  Re-run checks, Approve, Approve & publish, Schedule / Unschedule, Change slug (never-published drafts), Regenerate,
  Reject (reason). Category, main keyword and search intent are editable in the SEO section.
- Rules enforced on the server: an automated draft can be **published only when approved**, and an approval is valid
  only while the text equals the text that passed all 13 gates (fingerprint). Any edit voids the approval and a pending
  schedule; Re-run checks, then approve again. Scheduled publishing is done by the cron tick, only for approved drafts.
  Reject and Delete keep the topic blocked. Every action is audited, behind Access + owner allow-list + CSRF +
  optimistic `updated_at`.

## Gemini free-tier protection
Key `BLOG_GEMINI_API_KEY` from the blog's own Google AI Studio project **without billing** ("TryAITools Blog Automation",
verified 2026-11-30). Models (free tier, AI Studio 2026-11-30):
- topic pick: `BLOG_MODEL` = Gemini 3.5 Flash-Lite (15 RPM, 250K TPM, 500 RPD);
- writer, revision and editor: `BLOG_WRITE_MODEL` = Gemini 3.8 Flash (5 RPM, 250K TPM, 20 RPD), with
  `BLOG_WRITE_FALLBACK_MODEL` = Gemini 3.6 Flash (same limits) for the one retry when the writer answers 5xx (overloaded).
Only `gemini-<version>-flash` / `-flash-lite` names are accepted (no Pro, preview, TTS or image models). Spacing ≥ 5 s
(Flash-Lite) / ≥ 13 s (Flash) between calls; ≤ 6 calls per run (normally 4); ≤ 30 per Pacific day. Flash answers are
**streamed** (server-sent events): up to 8 min in total, abandoned after 90 s without data; Flash-Lite answers are
fetched whole (60 s). 429 → run fails as `quota`, nothing new until the Pacific day ends (never a fallback on quota).
400/401/403/404 → `config`. Our own call cap → `limit`. 5xx → one retry on the fallback model, then the next tick; a
timeout is not retried at once. No paid fallback. Inputs are public pages only; free-tier content may be used by Google.
Observed 2026-11-30: Flash models were often overloaded (503) or slow; the cron's 30-minute retries are designed for this.

## Failure handling
| Situation | Result |
|---|---|
| No new topic / model says none / picked a duplicate | `skipped` (logged) |
| Too few usable sources, or none from the subject's own site | `skipped` before the writing call |
| A mandatory gate fails | draft saved as `needs_research` with every reason |
| Gemini quota (429) | `failed: quota`; nothing new until midnight Pacific; the topic is not used up |
| Key or model problem | `failed: config` |
| Transient error | `queued`, retried by the next tick from the same stage; `failed` after 3 attempts |
| Worker cut off (CPU/time) mid-stage | heartbeat expires after 20 min → resumed (counts as an attempt) |
| Same topic or slug saved concurrently | UNIQUE constraint → `skipped`, nothing saved |
| Emergency stop | queued runs cancelled at once; a running run cancelled at its next stage |

## Configuration
| Name | Kind | Where | Notes |
|---|---|---|---|
| `DB` | D1 binding | cron Worker, app | preview: `tryaitools-preview` |
| `BLOG_GEMINI_API_KEY` | **secret** | cron Worker; app (for Generate now) | own free-tier project; never in code, logs or chat |
| `BLOG_MODEL` | var | cron Worker, app | `gemini-3.5-flash-lite` (topic pick) |
| `BLOG_WRITE_MODEL` | var | cron Worker, app | `gemini-3.8-flash` (writer and editor) |
| `BLOG_WRITE_FALLBACK_MODEL` | var | cron Worker, app | `gemini-3.6-flash` (retry when the writer is overloaded) |
| `BLOG_CRON_ENABLED` | var | cron Worker | `"0"` pauses |
| Cron Trigger | config | `wrangler.blog-cron.jsonc` | `*/30 * * * *` (UTC; local slots computed in code) |
Cron Triggers on the account (2026-11-26): 2 of the Free plan's 5 in use; this Worker makes 3.

## Local testing
```
node node_modules/vitest/vitest.mjs run src/test/blog-auto.test.ts src/test/blog-auto-integration.test.ts
bun scripts/blog-auto/e2e-local.ts --snapshot <preview-export.sql> --out <dir> --runs 5             # mock Gemini
bun scripts/blog-auto/e2e-local.ts --snapshot <preview-export.sql> --out <dir> --runs 5 --real-gemini # needs BLOG_GEMINI_API_KEY in the environment
```
The harness loads the snapshot into memory (never a remote database), applies 0019, fetches the real public sources and
writes one Markdown file per draft with its gate results, plus `summary.json` (statuses, CPU timings).

## Enable / disable
Admin → Blog → Automation: Enable (clears a stop; approval stays required), Disable (scheduled runs off; Generate now
still works), Emergency stop (everything blocked). Without the Admin: `BLOG_CRON_ENABLED = "0"` on the cron Worker, or
remove its trigger.

## Deployment (later; each step only with the owner's approval)
See [blog-automation-integration.md](blog-automation-integration.md) § "Release order".
