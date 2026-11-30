# Blog automation — integration plan (2026-11-30)

Everything below is implemented and tested in the worktree `C:\Users\chaka\Downloads\TryAITools-blog-auto`
(branch `feature/blog-automation`, based on `ac31c53`). Nothing is merged, committed, pushed or deployed. The shared
checkout (`C:\Users\chaka\Downloads\TryAITools-git`) still holds the AI Agents session's and other sessions'
uncommitted work; it was not modified.

## 1. Migration numbering
- Shared checkout on 2026-11-30: `0001`…`0013`, **no `0014`**, `0015`…`0018` (0013 and 0015–0018 are uncommitted work
  of other sessions; production is at 0011, preview at 0012 + whatever those sessions applied).
- Worktree: `migrations/0019_blog_automation.sql` + `db/rollback/0019_blog_automation.down.sql`.
- Rule: at integration, re-list `migrations/` on the integration branch and use **highest + 1** (today 0019). Never 0014:
  Wrangler applies unapplied migrations by name order, so a new 0014 would run *before* 0015–0018 on any database that
  already has them only if it was skipped there — confusing and avoidable. Renaming = rename both files and the
  `d1_migrations` name in the rollback's last line.
- The migration is additive (nullable/defaulted columns, three new tables, one settings row seeded OFF, one meta row).
  `ALTER TABLE ... ADD COLUMN` with CHECK is supported by D1/SQLite. Applying it changes no existing behaviour by itself.

## 2. Shared files changed and why (worktree diff vs `ac31c53`)
| File | Why |
|---|---|
| `src/lib/admin/api.ts` (+90) | Routes `blog-automation` (status, settings, enable, disable, stop, generate, test, runs) and `blog/<slug>/review`; lazy `import()` of blog-auto; test deps `blogGemini`, `blogFetch` |
| `src/lib/admin/repo.ts` (+81/-7) | Blog writes bump `blog_version` not `content_version`; list filters/columns; `getPost` returns sources/quality/research for automated drafts; edits void an approval and its schedule; publishing an automated draft requires a valid approval; publish/delete update the topic tombstone; category/keyword/intent columns |
| `src/lib/admin/db.ts` (+11) | `blogVersionStep` |
| `src/lib/admin/validation.ts` (+11) | Optional `category`, `main_keyword`, `search_intent` on blog posts |
| `src/lib/admin/inventory.ts` (1 line) | Includes `blog_version` in the version fingerprint |
| `src/static/freshness.ts` (+12) | `blogVersion` / `blogUnchanged`; `/blog*` decided on the blog key, other sections on `content_version` |
| `src/static/gate.ts` (+20) | Reads `blog_version` in the same single meta query; sitemap cache key/conditions |
| `scripts/static/prerender.mjs` (+3) | Writes `blogVersion` to `build.json` |
| `scripts/static/build-gate.mjs` (+14) | Bundles `.output/server/blog-cron.mjs` (separate; not imported by the gate) |
| `scripts/db/local-admin.mjs` (+3) | Passes `BLOG_GEMINI_API_KEY`, `BLOG_MODEL` to the local app |
| `src/lib/content/seo.ts` (+5) | Team bylines → `Organization` (fixes "TryAITools Editorial Team" as `Person`) |
| `src/components/admin/BlogView.tsx` (+123) | Posts/Automation tabs, review filter and badges, review panel, category/keyword/intent fields |
| `src/components/admin/forms.ts` (+12), `list-state.ts` (+2) | Form fields; `tab` list key |
| `.dev.vars.example` (+6) | Names of the blog variables (no values) |
New files: `src/lib/blog-auto/*` (13 files), `src/components/admin/BlogAutomation.tsx`, the migration and rollback,
`wrangler.blog-cron.jsonc`, `scripts/blog-auto/e2e-local.ts`, `src/test/blog-auto*.ts`,
`src/test/helpers/blog-auto-fixtures.ts`, `docs/blog-automation*.md`.

## 3. Admin UI / API
| Endpoint | Action |
|---|---|
| `GET blog-automation` | status: state, settings, next/last/active run, counts, failures 7 days, quota block |
| `PUT blog-automation/settings` | days, times (HH:00/HH:30), time zone, max per day (1–2) / week (1–7), topic queue; mode fixed to `approval`; cannot switch automation on |
| `POST blog-automation/enable` · `disable` · `stop {reason}` | on (clears a stop) · scheduled runs off · emergency stop (also cancels queued runs) |
| `POST blog-automation/generate` · `test` | one manual run (draft) · full run that saves no draft |
| `GET blog-automation/runs`, `runs/<uuid>` | run list; run detail with log and stage state |
| `POST blog/<slug>/review` | `recheck`, `approve`, `reject {reason}`, `schedule {scheduled_for}`, `unschedule`, `rename {slug}`, `regenerate` |
| existing `POST blog/<slug>/action publish` | refused for automated drafts unless approved and unchanged since the checks |
| existing `PUT blog/<slug>` / `DELETE blog/<slug>` | edit (voids approval) / delete (topic stays blocked) |
All go through the existing Access JWT + owner allow-list + CSRF header + same-site Origin checks; every write is
audited; review actions use optimistic `updated_at`. Screens: see docs/blog-automation.md § Owner review.

## 4. Freshness, sitemap, prerender, SEO
- Blog writes (Admin and automation) bump `meta.blog_version`; `/blog` and `/blog/<slug>` are static while it equals the
  build's `blogVersion`, live-rendered after a change until the next build. Learning Hub, Gadgets, AI Agents and Guest
  Articles stay static (tested).
- A build made before this change has no `blogVersion` → the blog is rendered live until the next build (safe default).
  First release: build **after** applying the migration (the migration seeds `blog_version = 'initial'`).
- Sitemap: unchanged rules — only published, self-canonical posts; drafts never appear. The gate's sitemap cache key now
  includes the blog version.
- Structured data: BlogPosting + BreadcrumbList (existing) with the Editorial Team as `Organization`.
- Static build against the 2026-11-26 preview snapshot: **ALL CHECKS PASSED** (1,627 pages; `build.json.blogVersion`
  present).

## 5. Cron Worker
- `tryaitools-blog-cron-preview` (`wrangler.blog-cron.jsonc`): `main = .output/server/blog-cron.mjs`, only the preview D1
  as `DB`, no public URL, `*/30 * * * *`, `BLOG_MODEL` var; secret `BLOG_GEMINI_API_KEY` set by the owner.
- Bundle built by `scripts/static/build-gate.mjs`: 125 KB (news cron 85 KB). The gate (28.8 KB) and the app's router chunk
  contain no blog-automation code (checked in the built files).
- Each tick: publish due *approved* scheduled drafts (unless stopped), then one stage of at most one run.
- Production later: a second config `wrangler.blog-cron.production.jsonc` (to be written in the production plan).

## 6. Local end-to-end testing
1. `node node_modules/vitest/vitest.mjs run` — unit, integration and API tests (mocked Gemini and web; real SQLite with
   all migrations).
2. `bun scripts/blog-auto/e2e-local.ts --snapshot <preview export> --out <dir> --runs 5` — real catalogue/news data in
   memory, real public source pages, **mock** Gemini. Done (results in the report).
3. Same with `--real-gemini` once the owner has put `BLOG_GEMINI_API_KEY` in the environment: 5 real drafts for the
   manual quality review (~15 Gemini calls, < 4 % of the free daily quota).
4. Local Admin (`bun scripts/db/local-admin.mjs start`) on the static build to click through the Automation tab and the
   review panel (needs the migration on the local database; not done yet).

## 7. Free-tier constraints
| Limit | Use | How it is respected |
|---|---|---|
| Gemini 3.5 Flash-Lite free: 15 RPM, 250K TPM, 500 RPD (own project) | ~3 calls/draft, ~3 drafts/week; ≤ 20/day cap | ≥ 5 s spacing, per-run cap 6, stop at first 429, own project |
| Workers Free CPU: 10 ms per invocation | measured (Bun, this PC): gates 5–11 ms warm (first call up to 14 ms); text extraction 0.5–2.2 ms per 200 KB page | cron does one stage per invocation; research ≤ 3 pages per invocation; gates compare only related posts/news. **Must still be confirmed on Cloudflare** (`wrangler tail`: outcome `exceededCpu`). Fallbacks below |
| Workers Free: 50 subrequests | ≤ 28 fetches budgeted per invocation (redirect hops counted) | stage pauses when the budget would be exceeded |
| D1 Free: 5 M reads / 100 K writes per day (account-wide) | idle tick ~3 rows (48/day); a run ~3–4 K reads, ~20 writes | negligible; no full-catalogue scans except one public-tools read per topic stage |
| Cron Triggers: 5 per account | 2 used | +1 for preview |
CPU fallbacks if the gates stage exceeds 10 ms on Cloudflare: (a) split the gates into two stages (copying / originality
first, the rest second); (b) cap source text used by the copying check; (c) Workers Paid ($5/month, 30 s CPU) — owner
decision. A stage cut off for CPU is retried 3 times and then the run fails visibly (no silent loop).

## 8. Security review
- **Source fetching / SSRF**: only `https`, default port, hostname (no IP literals v4/v6, no `localhost`/`.local`/
  `.internal`/`.lan`/…, no credentials); redirects followed by hand, every hop re-validated, max 3 hops; 8 s timeout;
  200 KB cap; HTML only; robots.txt (our agent + `Google-Extended`). Research URLs come only from the database
  (approved tool review sources, published AI News canonical URLs) or the owner's topic queue (zod: https URLs). Tests
  cover private targets, redirect to 169.254.169.254, loops, non-https.
- **Prompt injection**: source text is wrapped in `<data>` with "data, never instructions"; the model's output is never
  executed; internal links limited to a supplied allow-list and checked against public pages; every factual claim must
  quote its source verbatim (checked in code); the owner approves every article.
- **Content sanitisation**: articles are Markdown rendered by `src/lib/markdown.ts` (no raw HTML, links only
  http(s)/mailto/same-site, escaped by React). Titles/excerpts are plain text. Source text is Admin-only.
- **Approval workflow**: server-side; publish of an automated draft requires `approved` + fingerprint match; edits void
  approval and schedules; scheduled publishing only for approved drafts; `AUTO_PUBLISH_ALLOWED = false` constant.
- **Secrets**: `BLOG_GEMINI_API_KEY` only as a Worker secret / local `.dev.vars`; never logged (one status line per
  tick); `.dev.vars.example` has names only.
- **Admin API**: same Access/owner/CSRF/Origin path as every Admin route (tested: 401/403, nothing written on refusal).
- **Quota abuse**: Generate now / Run test capped at 5 each per day; daily Gemini cap 20; emergency stop.

## 9. Rollback
- **Code**: the feature is self-contained; reverting the integration commit restores previous behaviour. The cron
  Worker can be stopped independently (Admin stop, `BLOG_CRON_ENABLED="0"`, remove trigger, or delete the Worker).
- **Database**: `db/rollback/0019_blog_automation.down.sql` drops `blog_sources`, `blog_topics`, `blog_runs`, the index and
  the 10 columns, the settings row and `blog_version` (posts are kept; tested). Order: deploy code without the feature
  **first**, then run the rollback (the code reads the columns), after a database export.
- **Static site**: a rollback build without `blogVersion` renders the blog live until the next build (safe).

## 10. Merge plan and conflicts with the AI Agents work
Dry-run 3-way merge (worktree vs the shared checkout's current uncommitted files, line endings normalised):
| File | Result |
|---|---|
| `src/lib/admin/api.ts`, `repo.ts`, `db.ts`, `inventory.ts`, `src/static/freshness.ts`, `scripts/static/prerender.mjs`, `build-gate.mjs`, `scripts/db/local-admin.mjs` | clean |
| `src/lib/admin/validation.ts` | 1 trivial conflict: two new import lines at the top (keep both) |
Not touched by other sessions: `gate.ts`, `seo.ts`, `BlogView.tsx`, `forms.ts`, `list-state.ts`, `.dev.vars.example`.
Semantic checks after merging: `freshness.ts` gains `agents` in `CONTENT_PATHS` from the Agents work — the blog branch
in `decide()` is unaffected; re-run the full suite, the static build and the gate tests.

Steps (only after the Agents work is committed and the owner approves):
1. On the integration branch (latest commit including the Agents work): re-check the migration number (§1).
2. Merge `feature/blog-automation` (or cherry-pick its commit), resolve the import conflict in `validation.ts`.
3. Run: full vitest, tsc (no new errors vs that branch's baseline), eslint on changed files, `bun run build`,
   `build-gate.mjs`, static build against a fresh preview snapshot, the local E2E (mock), local Admin click-through.
4. Owner adds `BLOG_GEMINI_API_KEY` to `.dev.vars`; run the E2E with `--real-gemini` for 5 real drafts; owner review.
5. Report; then a separate approval for preview (backup, migration, deploy app + cron Worker, secret).

## Release order (preview, later, each step approved)
1. `bun scripts/db/preview-d1.mjs backup`. 2. Apply the migration to `tryaitools-preview`. 3. Static build from a snapshot
taken after step 2; deploy `admin-stage3`. 4. Build + deploy `tryaitools-blog-cron-preview`; owner sets the secret.
5. Automation stays OFF; Generate now ×5; review; then Enable (approval required). Production: separate plan.
