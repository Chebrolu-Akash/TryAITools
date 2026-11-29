# Release readiness audit — 2026-11-29 (updated 2026-11-30)

> **Update 2026-11-30: both blockers are fixed and validated on scratch copies** (`BLOCKER-FIX-REPORT.md`). The
> verdict is now **READY WITH WARNINGS**, subject to your approvals for commit, merge and the production steps. Nothing
> was committed or deployed, and no remote database was touched.

**Original verdict (2026-11-29): NOT READY.** There were two blockers, both in the step that copies the catalogue from preview to production.
Neither is a fault in the product. Both are about getting data to production safely. Once they are fixed, the site
itself is release quality, and the release would be **READY WITH WARNINGS**.

This was an audit only:

- No source code, database rows or configuration were changed.
- Nothing was committed, pushed, merged or deployed.
- Production was never written to.

The only remote calls were read-only:

- HTTP requests to the preview and to production;
- one `wrangler deployments list` for `pixel-perfect`.

All rehearsals ran on local copies of database exports.

## 1. Executive summary

| Area                                         | Result                                                                                                                                                                                                                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Preview (`admin-stage3`, version `75f79c37`) | Healthy. 889 sitemap URLs all return 200 with the right canonical and no stray noindex. 719 more internal link targets all return 200, so there are **0 broken links**. 650 redirects behave as designed. No horizontal overflow at 375px on 8 key pages. No console errors from the site. |
| Tests                                        | **539/539 pass** (45 files) in the shared checkout.                                                                                                                                                                                                                                        |
| Typecheck                                    | 210 errors, against 208 at HEAD. The **2 new errors are in a test file** (`src/test/landing-pages.test.tsx`).                                                                                                                                                                              |
| Lint                                         | The shipping source adds 3 Prettier errors. 534 errors are in audit scripts under `docs/drafts`, which do not ship.                                                                                                                                                                        |
| Build                                        | The build of the deployed preview verifies clean. A **predicted production build** (production copy + migrations + seeds + sync) gives ALL CHECKS PASSED and STATIC OUTPUT VERIFIED: 1,660 pages, 1,434 tools, 837 sitemap URLs.                                                           |
| Migrations 0012–0018                         | Rehearsed on the latest production export (2026-11-25). They apply cleanly, change no existing row in any table, give integrity ok and 0 foreign-key errors, and roll back cleanly.                                                                                                        |
| Cleanup rollbacks                            | Rolling back c10 → d12 → e → merge → cleanup on a copy of preview gives **0 differences** from the pre-cleanup backup in tools, memberships and redirects.                                                                                                                                 |
| Content seeds                                | Seeded on a production copy, Agents (39), Gadgets (78), Courses (35) and Tutorials (37) **match preview exactly**.                                                                                                                                                                         |
| Production                                   | Untouched. Version `09d86f21` (2026-11-24), database at migration 0011, sitemap 898 URLs, old Text Blaze text still live.                                                                                                                                                                  |

## 2. Blockers (both resolved 2026-11-30)

### B1. The production sync script stopped on its own safety check — RESOLVED

The script stopped with `production tool_review_history is not empty`, and its rollback would have run
`DELETE FROM tool_review_history;`.

Fixed in `scripts/db/sync-to-production.mjs`:

- History is incremental by id. Production's rows are never changed or deleted.
- The same id with different content makes the sync stop for a manual decision.
- The rollback deletes only the inserted ids.
- Audit rows are deduplicated against production, and the version bump is written only when data changed, so a second
  run writes 0 statements.

### B2. The sync would have undone 12 edits made directly on production — RESOLVED

The 11 affiliate URLs and the Smart Copy draft are now recorded as production-owned in
`db/sync/production-overrides.json`, with the original production and preview values. The sync always keeps the
production value, and Smart Copy stays draft. Nothing was copied to preview.

Any **new** unrecorded production edit made after the last release sync now stops the sync. The 21 Admin review drafts
are recorded as **held**, so they stay off production until you approve them.

**Validation:** 37/37 checks pass on scratch copies.

- 131 tool updates, all owner-approved; the 12 edits are kept and the 21 drafts held.
- Review history is preserved: 918 rows, 0 inserted.
- A second run writes 0 statements, and the rollback is exact on tools, memberships, redirects, history, audit and meta.
- Tests 539/539; tsc 210 (unchanged); the sync script lints clean; the predicted production build passes (1,660
  pages, 837 sitemap URLs).

## 3. Warnings (none stops the release)

| #   | Warning                               | Detail / action                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | Typecheck +2                          | `src/test/landing-pages.test.tsx` lines 46 and 64: the test fixtures lack the new `CourseCard` / `TutorialCard` fields. The test runs and passes, so this is a typing problem only. The other 208 errors predate this work (42 in `repo.ts`, the same count as HEAD).                                                                                                                                                                                                        |
| W2  | Lint                                  | HEAD has 150 errors. In shipping files, the changes add 3 Prettier errors: `src/lib/security-headers.ts` (2) and `scripts/db/check-generated-config.mjs` (1). Another 534 errors are in `docs/drafts/**` scripts (audit evidence), which ESLint does not ignore. Either run Prettier on the 2 files or add `docs/` to the ESLint ignores before committing.                                                                                                                  |
| W3  | Test run in my clean worktree         | 25 of 45 files did not start. The cause is exact: `Cannot find module './xhr-sync-worker.js'`. That worktree's copy of `node_modules/jsdom/lib/jsdom/living/xhr/` is missing the file; the shared checkout has it. So the run says nothing about the code. The shared checkout runs **539/539**. The `admin-indexing-ui.test.tsx` failure I saw once earlier did **not** happen today. I have no evidence of its cause, so I am not calling it intermittent; watch it in CI. |
| W4  | A test needs an untracked file        | `src/test/pricing-plans.test.tsx` reads `db/pricing/screenshot-plans.json`, which is untracked research data from another session. Commit that file with the code, or the test fails on a clean checkout.                                                                                                                                                                                                                                                                    |
| W5  | 0015 cannot be re-run                 | 0015 rebuilds the `gadgets` table. Executed a second time outside D1's migration tracking, it succeeds and silently **drops the 0018 columns** (rehearsed). Apply it only with `wrangler d1 migrations apply`, never with `d1 execute --file`. The other five fail safely on a re-run.                                                                                                                                                                                       |
| W6  | The 0014 gap                          | 0014 is reserved for blog automation. Wrangler applies any unapplied file, so a later 0014 would still run, but after 0018. Number the blog migration **0019** instead.                                                                                                                                                                                                                                                                                                      |
| W7  | Down-migrations destroy data          | 0012, 0013, 0015, 0016, 0017 and 0018 down-files drop the new tables or columns. 0012 and 0013 are also marked "PREVIEW only". After launch, restore from the pre-release export or Time Travel instead.                                                                                                                                                                                                                                                                     |
| W8  | No rollback file for `safe-fixes.sql` | The 6 URL fixes have no dedicated rollback. The old URLs are in its guards: adaptiveu.io, alfresco.com, onenote.com, prepai.in, rechargepayments.com, seopowersuite.com. On production, the sync rollback covers them.                                                                                                                                                                                                                                                       |
| W9  | Production content tables are empty   | Production has 0 gadgets, 0 courses and 0 tutorials, and no `agents` table. The seeds must run before the static build, or the new sections build empty.                                                                                                                                                                                                                                                                                                                     |
| W10 | Uncommitted CTA restyle               | `src/routes/tools.$slug.tsx` and `src/styles.css` in the shared checkout hold the coordinator's newer CTA restyle. It is **not** in preview. Exclude it, or approve and preview it separately.                                                                                                                                                                                                                                                                               |
| W11 | AI News on production                 | The production news cron has no `GEMINI_API_KEY`, so there are no summaries (already accepted). Article-page fetching is preview-only, and `check-generated-config` enforces that. Production has 22 published news items against 65 on preview, which accounts for the sitemap difference (837 vs 889).                                                                                                                                                                     |
| W12 | SEO polish                            | 32 titles are over 65 characters (31 news, plus `/agents` at 70); 14 descriptions are over 160. 10 hub pages (5 fixed pages, `/learn`, its 3 sub-hubs, `/gadgets`) have no JSON-LD. There are no duplicate titles and no images without alt text.                                                                                                                                                                                                                            |
| W13 | Admin not checked live                | Cloudflare Access sign-in is yours, so I checked only that `/admin` and `/api/admin/*` redirect to Access (302), on preview and production. Admin behaviour rests on the unit tests and on the preview audit trail: agent create → publish → archive → restore → delete, and page draft → publish → revert. The `/terms` row left on preview is empty and never synced.                                                                                                      |
| W14 | Shared D1 read limit                  | Exports, the sync rehearsal and crawls all count against the account-wide free-tier limit, which caused the 2026-11-23 outage. Run the release just after 00:00 UTC, with one export per database.                                                                                                                                                                                                                                                                           |
| W15 | Workers Builds                        | A push to `main` auto-deploys a non-static build. Disable Workers Builds, or confirm they run `build:static`, before any push.                                                                                                                                                                                                                                                                                                                                               |
| W16 | `--since-audit-id`                    | I used 9670 for the rehearsal: the last preview audit id before the previous sync, 2026-11-24 15:11 UTC. Confirm it exactly at release time. A wrong value duplicates or drops change-log rows, but no catalogue data.                                                                                                                                                                                                                                                       |

## 4. Git state

- Branch `feature/website-updates`, HEAD `ac31c53`, with nothing staged.
- Changed files: 46 modified, 1 deleted (`src/routes/agents.tsx`), and about 3,600 untracked, most of them research data.
- There is one stash (`stash@{0}`, a route-tree backup from Stage 2) and worktrees from other sessions. None were touched.
- **The preview was built from the clean worktree `scratchpad/wt-agents`.** Its files equal the shared checkout's, apart
  from line endings, except for:
  - `src/routes/tools.$slug.tsx` and `src/styles.css`: the CTA restyle (W10);
  - `scripts/db/local-admin.mjs`: a local dev seed hook, not shipped.
- Files belonging to other sessions:
  - AI News redesign and article fallback: `NewsViews.tsx`, `src/lib/news/{ingest,article}.ts`, the news tests,
    `wrangler.news-cron.jsonc` (preview cron only), `docs/ai-news.md`. These are on preview.
  - Blog automation: lives in its own worktree `TryAITools-blog-auto`, with no files here.
  - Metadata and pricing research: `db/metadata*`, `db/pricing/*`. Exclude it, except W4.
- The full per-file attribution is in `RELEASE-READINESS.csv`: path, git status, feature, whether it is in the preview
  build, and a recommendation. Untracked folders are grouped.

### Changes approved and ready for production

| Change                                                                                                              | Code                  | Database (production)                                                                        |
| ------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------- |
| Admin Pages editor                                                                                                  | committed (`f080b08`) | 0012                                                                                         |
| AI Agents directory                                                                                                 | uncommitted           | 0013 + `agents-seed.mjs` (39 rows, 28 published)                                             |
| AI Gadgets                                                                                                          | uncommitted           | 0015, 0018 + `content-seed.mjs` (78 rows, 69 published) + `public/gadget-images` (120 files) |
| Learning Hub details and media                                                                                      | uncommitted           | 0016, 0017 + `content-seed.mjs` (35 courses/books, 37 tutorials)                             |
| UX redesign (landing pages v2, directory sidebar, category strip, All Tools)                                        | uncommitted           | none                                                                                         |
| AI News redesign and carousel                                                                                       | uncommitted           | none (article fetch stays preview-only)                                                      |
| AI Tools audit: 6 URL fixes, cleanup decisions 1/3/4/5, 5 merges, 54 Class E, 12 Class D→E, 10 Class C descriptions | —                     | through the sync: 131 tool updates, plus 5 redirects added and 3 re-pointed, 2/3 memberships |
| 21 of your own Admin review drafts on preview (`tool.review_draft`)                                                 | —                     | **held**, not synced (`production-overrides.json`); release only after a separate approval   |

### Changes that must stay out

- The tool-page CTA restyle (W10), unless you approve it separately.
- The 21 Admin review drafts (held in `db/sync/production-overrides.json`).
- `NEWS_ARTICLE_FETCH` on production: the production cron file has no such setting, and the config check enforces that.
- `db/metadata*`, `db/pricing/*` (except W4), `.claude/`, backups, and `docs/drafts/**` as code.
- Blog automation (separate worktree, not integrated).
- Pending decisions, not started: ClickUp and Copilot duplicates, the 40 original Class C listings, 4 Class D listings,
  Useberry (F), LinkedIn Learning placement, unknown prices (287), review drafts (238), affiliates.

## 5. Verification details

**Preview catalogue:**

- 2,235 tools: 1,435 published (781 indexed, 654 noindex), 142 draft, 658 archived;
- 15 public categories; 650 redirects; 65 published news items;
- 39 agents (28 published), 78 gadgets (69 published), 35 courses/books (32 published), 37 tutorials (35 published).

**Predicted production after the release** (rehearsed: production export + migrations + seeds + sync):

- tools: 1,434 published (781 indexed), 143 draft (Smart Copy stays draft), 658 archived;
- 650 redirects; content sections equal to preview;
- integrity ok, 0 foreign-key errors.

**Sitemap** (`scripts/seo/sitemap-audit.mjs --check` against the live preview):

- eligible 781 tools = 781 listed, 15 categories, fixed pages, Learn ×4, `/gadgets`, `/agents`, news;
- 889 checked, 0 failures; 20 excluded samples are all noindex or 404; problems [].

**Redirects** (all 650, live):

- 631 go 301 to the right `/tools/<target>`, and the target returns 200;
- 19 point at draft listings and return 404, as designed;
- 0 unexpected.

**Spot checks:**

- Each returns what it should: `/tools/figma-ai` → 301 `/tools/figma`; `/tools/audiogen-meta` → 404 (draft);
  `/agents/does-not-exist` → 404; `/api/search` → 200.
- Every hub returns 200: `/agents`, `/gadgets`, `/learn` and its 3 sub-hubs, `/news`, `/categories`, `/tools`, `/blog`,
  `/guest-articles`.

**Mobile (375px):**

- `/`, `/tools`, `/tools/octopus-deploy`, `/agents`, `/gadgets`, `/learn` and `/news`: page width equals the viewport
  (no overflow), one H1 each;
- `/gadgets` has 0 broken images.

**Console:**

- No errors from the site.
- The only entries came from my own test method and were not site faults: a framing attempt blocked by the CSP, and a
  404 for `/categories/writing`, a URL I guessed.

**Migration rehearsal** on `backup-tryaitools-production-20261125T123136Z-seo-baseline.sql` (at 0011):

- 0012–0018 applied: integrity ok, 0 foreign-key errors, and only `d1_migrations` changed among existing data;
- rolled back in reverse: data identical, and the schema identical except the quoting of the rebuilt `gadgets` table
  name (cosmetic);
- applied again after the rollback: ok.

**Deployed artifact** (`wt-agents/.output`, version `75f79c37`):

- `verify-static-output` STATIC OUTPUT VERIFIED;
- `check-generated-config` ALL CHECKS PASSED (the production database is `tryaitools-production`, no API key in the
  config, article fetch off in production).

## 6. Recommended deployment order (each step needs your approval)

1. ~~Fix B1 and B2~~: done 2026-11-30 (`BLOCKER-FIX-REPORT.md`). Include `scripts/db/sync-to-production.mjs` and
   `db/sync/production-overrides.json` in the commit.
2. **Commit** the approved files on `feature/website-updates`, following the CSV:
   - **include** the code and migrations, the content JSON, the seeds, `public/gadget-images`,
     `db/pricing/screenshot-plans.json` (W4), and the regenerated `routeTree.gen.ts`;
   - **exclude** the CTA restyle, the research data and `.claude/`;
   - run Prettier on the 2 files from W2.
3. Run the tests, the typecheck baseline and a `build:static` rehearsal from the committed tree.
4. Merge to `main` with **Workers Builds disabled** or confirmed static (W15). Do not deploy from the push.
5. Run the production database steps after 00:00 UTC (§7).
6. Build static from a **fresh post-apply production export**, upload the version, and deploy it to `pixel-perfect`.
7. Verify (§7, step 9), and leave the full sitemap crawl for once afterwards.

## 7. Exact production steps (for the approved release window; run wrangler with Node)

```bash
W="node node_modules/wrangler/bin/wrangler.js"; TS=$(date -u +%Y%m%dT%H%M%SZ)
# 1. Health, Time Travel bookmark, one backup (verify locally: integrity_check ok, foreign_key_check empty)
$W d1 execute tryaitools-production --remote -c wrangler.production-migrations.jsonc --json --command "SELECT name FROM d1_migrations ORDER BY id"   # expect last = 0011
$W d1 time-travel info tryaitools-production
$W d1 export tryaitools-production --remote -c wrangler.production-migrations.jsonc --output backup-tryaitools-production-$TS-before-release.sql
# 2. One preview export (read only) as the sync source
$W d1 export tryaitools-preview --remote -c wrangler.preview-migrations.jsonc --output backup-tryaitools-preview-$TS-release-source.sql
# 3. Rehearse everything locally on the step-1 export: migrations + seeds + (fixed) sync  -> must print REHEARSAL OK
#    bun scripts/db/sync-to-production.mjs --prod <step-1 export> --preview <step-2 export> --since-audit-id <confirm, W16> --out rel/sync
#    (reads db/sync/production-overrides.json). Expected: about 131 tool updates, owned 12, held 21, 0 history rows,
#    2/3 memberships, 5 + 3 redirects. It stops if production was edited since the last release sync and the edit is
#    not recorded: record it as "owned" (or "held") and run again.
# 4. Schema (tracked: never run migration files with `d1 execute --file`, see W5)
$W d1 migrations apply tryaitools-production --remote -c wrangler.production-migrations.jsonc   # 0012, 0013, 0015, 0016, 0017, 0018
# 5. Content
bun scripts/db/agents-seed.mjs --out rel/agents-seed.sql && $W d1 execute tryaitools-production --remote -c wrangler.production-migrations.jsonc --file rel/agents-seed.sql --yes
bun scripts/db/content-seed.mjs --out rel/content-seed.sql && $W d1 execute tryaitools-production --remote -c wrangler.production-migrations.jsonc --file rel/content-seed.sql --yes
# 6. Catalogue (generated and rehearsed in step 3)
$W d1 execute tryaitools-production --remote -c wrangler.production-migrations.jsonc --file rel/sync/sync.sql --yes
# 7. Fresh post-apply export, compare tools/memberships/redirects with the rehearsal, then build and verify
$W d1 export tryaitools-production --remote -c wrangler.production-migrations.jsonc --output backup-tryaitools-production-$TS-after-release.sql
bun scripts/static/build-site.mjs --snapshot backup-tryaitools-production-$TS-after-release.sql && node scripts/static/verify-static-output.mjs
# 8. Upload and deploy
$W versions upload --message "Release <commit>: Agents, Gadgets, Learning Hub, UX redesign, AI Tools cleanup"
$W versions deploy <new-version>@100% --name pixel-perfect --yes
# 9. Verify (light, about 1 D1 row per page view): home, /tools, the 10 Class C tool pages, 3 categories, /agents + 2 agents,
#    /gadgets + 2 gadgets (images), /learn + sub-hubs, /news, /api/search, /sitemap.xml (expect about 837 URLs plus news),
#    figma-ai -> figma (301), 3 Class E slugs -> 404, the 12 production edits unchanged, /admin -> Access.
```

The exact `wrangler -c` flag for `d1 export` should be confirmed against the 2026-11-24 runbook at release time.

## 8. Recovery plan

| Layer      | How                                                                                                         | Notes                                                                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker     | `$W versions deploy 09d86f21-da48-403c-b979-11d7d471dc78@100% --name pixel-perfect --yes`                   | Current production version (2026-11-24). It keeps working with 0012–0018 applied, because all of them are additive for the old code. Re-check this for the 0015 table rebuild before relying on it. |
| Catalogue  | `$W d1 execute … --file rel/sync/sync-rollback.sql --yes`                                                   | The rehearsal proves it restores tools, memberships, redirects, audit rows and meta exactly. The fixed script's rollback deletes only the history ids it inserted (none in this release).           |
| Content    | `DELETE FROM agents/gadgets/courses/tutorials WHERE created_at >= '<release start>'` or restore the backup  | Production tables were empty before the release, so removal is clean.                                                                                                                               |
| Schema     | Down-files in reverse order: 0018 → 0017 → 0016 → 0015 → 0013 → 0012, **after** the Worker rollback         | They destroy the new data (W7); prefer the next row.                                                                                                                                                |
| Everything | `$W d1 time-travel restore tryaitools-production --bookmark=<step-1 bookmark>`, or import the step-1 backup | Fastest full undo. Anything production wrote after the bookmark (news cron runs) is lost.                                                                                                           |

Order for a full rollback: Worker → catalogue → content → schema, or Worker → Time Travel.

**Preview rollback chain** (if you want preview itself undone): run `c10-rollback.sql` → `d12-rollback.sql` →
`e-rollback.sql` → `merge-rollback.sql` → `rollback.sql`, then reverse the 6 safe fixes by hand (W8), then rebuild.
Rehearsed on a copy: exact. Every file is guarded, so it only reverts rows still in the cleanup's state.

## 9. Evidence (scratchpad, local only)

`C:\Users\chaka\AppData\Local\Temp\claude\de95556eed162131\f6d62119-a169-4415-91e1-62926cf6dfa2\scratchpad\rr\`:

- `mig-rehearse.ts`: the migration up/down rehearsal;
- `build-snapshots.ts` and `content-diff.ts`: the production copy plus seeds, compared with preview;
- `sync2.mjs`: a scratch copy of the sync with the B1 fix; the repo file is unchanged;
- `mkbase.ts`: the B2 protection;
- `attribute.ts` and `rel/sync-attribution.csv`: the source of every sync change;
- `chain.ts`: the rollback chain;
- `crawl.ts`, `crawl-preview.json` and `sitemap-audit-preview.txt`: SEO and links;
- `redir.ts`: the redirects;
- `build-prod.txt`: the predicted production build;
- `main-test.txt`, `main-tsc.txt`, `head-tsc.txt`, `main-lint.json` and `head-lint.json`: tests, typecheck and lint.
