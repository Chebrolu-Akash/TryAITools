# URL migration report: hierarchical catalogue URLs

Date: 2026-12-05. Branch `feature/seo-url-architecture` (worktree `Downloads/TryAITools-seo-urls`), cut from production
`main` 1e10a5a (Worker 62f5912b). **Nothing is committed, pushed or deployed. No database or Cloudflare setting was
changed.** The design and rules are in [url-architecture.md](url-architecture.md).

URL changes alone do not guarantee better rankings. They make the site structure clearer to people and crawlers. Expect
a temporary fluctuation while Google processes the redirects.

## 1. What changes

| Page        | Before                                                                                             | After                                                 |
| ----------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Category    | `/categories/ai-writing-tools`                                                                     | `/ai-writing-tools`                                   |
| Subcategory | `/categories/ai-writing-tools?sub=AI Writing Assistants` (a filter, canonicalised to the category) | `/ai-writing-tools/writing-assistants` (its own page) |
| Tool        | `/tools/chatgpt`                                                                                   | `/ai-writing-tools/writing-assistants/chatgpt`        |

More examples (production data):

| Old                     | New                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `/tools/claude`         | `/ai-writing-tools/writing-assistants/claude`                                                 |
| `/tools/midjourney`     | `/ai-image-tools/image-generation-tools/midjourney`                                           |
| `/tools/canva`          | `/ai-image-tools/image-editing-tools/canva`                                                   |
| `/tools/grammarly`      | `/ai-writing-tools/writing-assistants/grammarly`                                              |
| `/tools/github-copilot` | `/ai-coding-developer-tools/coding-assistants/github-copilot` (after the placement moves, §8) |

Breadcrumb (visible and JSON-LD, identical): **Home › AI Tools › Writing Tools › Writing Assistants › ChatGPT**, every
step a link to its canonical page.

## 2. Counts (production data: the build deployed as Worker 62f5912b)

Full old → new map: [drafts/url-migration-2026-12-05/url-map.csv](drafts/url-migration-2026-12-05/url-map.csv)
(2,219 rows; summary in `summary.json` next to it).

|                                               | Count                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| Category URLs changed                         | 15 (all indexable before)                                                            |
| Tool URLs changed                             | 1,437 public tools, of which 784 are indexable (in the sitemap)                      |
| New subcategory pages                         | 136 (from primary placements): 127 indexable (≥ 3 tools), 9 `noindex, follow` (thin) |
| Retired-slug redirects (`tool_redirects`)     | 631, now pointing **straight** at the new path                                       |
| Unmapped old URLs                             | 0                                                                                    |
| Conflicting / duplicate new URLs              | 0                                                                                    |
| Subcategory slug collisions                   | 0                                                                                    |
| Category slugs clashing with a reserved route | 0                                                                                    |
| Redirect chains / loops                       | 0 (every old URL is one 301 to a final 200)                                          |
| Longest tool path                             | 85 characters                                                                        |

Thin subcategories (noindex, follow until they reach 3 tools): `/ai-video-tools/social-video-tools` (2),
`/ai-audio-voice-tools/podcast-tools` (2), `/ai-audio-voice-tools/audio-summarization-tools` (1),
`/ai-chatbots-assistants/productivity-assistants` (2), `/ai-coding-developer-tools/coding-tools` (2),
`/ai-chatbots-assistants/writing-assistants` (1), `/ai-seo-tools/content-optimization-tools` (1),
`/ai-e-commerce-tools/customer-support-tools` (2), `/ai-social-media-tools/social-media-content-creation-tools` (1).
Secondary listings (`tool_categories`) also count toward a subcategory page. They are not in the deployed build files,
so the final numbers come from the release snapshot.

## 3. Redirects (all 301, one hop, query string kept)

| Old                                                                                                     | New                                                                  |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `/tools/<slug>`                                                                                         | the tool's canonical path                                            |
| `/tools/<retired-slug>`                                                                                 | the current canonical path directly (no hop through `/tools/<slug>`) |
| `/<category>/<wrong-sub>/<slug>`, `/<other-category>/…/<slug>`                                          | the canonical path (e.g. after the Admin moves a tool)               |
| `/categories/<slug>`                                                                                    | `/<slug>`                                                            |
| `/categories/<slug>?sub=<Name>&q=…`                                                                     | `/<slug>/<subcategory-slug>?q=…` (unknown `sub` → `/<slug>`)         |
| `/x/`                                                                                                   | `/x` (unchanged rule)                                                |
| `/tools/<unknown>`, `/categories/<unknown>`, `/<unknown>`, `/<cat>/<unknown>`, `/<cat>/<sub>/<unknown>` | **404**, never the home page                                         |

While the catalogue equals the build, the gate answers from `/_static/paths.json` with no React render and no D1 scan.
After an Admin change, the app answers from live D1 with the same rules.

## 4. Canonicals, sitemap, internal links, structured data

- **Canonicals:** every category, subcategory and tool page is self-canonical at its new absolute URL
  (`https://tryaitools.io/...`). Thin subcategory pages keep a self-canonical with `noindex, follow`. Old URLs are
  301s with no page of their own.
- **Sitemap:** categories at `/<slug>`, indexable subcategory pages (new), indexable tools at their new paths. Never an
  old URL, a noindex page or a query URL. Between builds the gate recounts subcategory pages, so one that drops below
  3 tools leaves the sitemap at once and one that reaches 3 joins it. The randomized gate test caught the gap here,
  and it is fixed.
- **Internal links:** every link is built by `src/lib/urls.ts`: tool cards, top picks, logo loops, featured tools,
  search suggestions, category browser, subcategory chips (now real links), navigation, footer, breadcrumbs,
  related/alternative tools, blog automation links and prompts. The static build **fails** on any legacy `/tools/x`
  or `/categories/x` link, or on a catalogue link that is not a page of the build. The local crawl found 0 legacy links.
- **Structured data:** tool pages carry a 5-level `BreadcrumbList` (Home › AI Tools › Category › Subcategory › Tool),
  identical to the visible breadcrumb and to the URL. `SoftwareApplication.url` is the canonical. Category and
  subcategory pages carry `BreadcrumbList` + `CollectionPage`/`ItemList` with canonical tool URLs. There are no ratings
  or reviews, and no prices beyond a recorded free plan (`"0"`).
- **Admin:** a new category slug cannot be a reserved route (`news`, `admin`, `tools`, …). Two subcategory names that
  would share one URL are refused on create and update. The Pages inventory lists subcategory pages at their real URLs
  (declared but empty ones show as 404/unreachable).

## 5. Test and check results (all local)

| Check                                 | Result                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit/integration tests (`vitest run`) | **704 tests: 703 passed, 1 flaky.** `admin-indexing-ui` (no URL code) times out only under the full parallel run; it passes 3/3 alone. `pricing-plans.test.tsx` fails to load on the production baseline too (pre-existing).                                                                                                  |
| New tests                             | `src/test/url-architecture.test.ts`: slugs, collisions, reserved slugs, Admin validation, path uniqueness over the shipped catalogue, canonical + breadcrumb + JSON-LD agreement, old-URL resolution. Gate tests rewritten for the new paths, legacy 301s, unknown → 404, wrong placement, trailing slash, no-paths fallback. |
| Typecheck                             | 210 errors = production baseline (none new)                                                                                                                                                                                                                                                                                   |
| ESLint (changed files)                | 0 errors (4 pre-existing-style fast-refresh warnings)                                                                                                                                                                                                                                                                         |
| Prettier (changed files)              | clean                                                                                                                                                                                                                                                                                                                         |
| App build (`bun run build`)           | passed                                                                                                                                                                                                                                                                                                                        |
| Static build from a local snapshot    | passed all checks: 2,572 pages, 137 subcategory pages, every page validated (one canonical, JSON-LD, no legacy links)                                                                                                                                                                                                         |

**Crawl of the local build** (served through the real gate with Miniflare, local data: 2,226 tools):

- 2,507 pages crawled from the sitemap and every internal link: **all 200**, each with exactly one self-canonical. No
  noindex page is in the sitemap, and every breadcrumb ends at the page's canonical. 0 legacy internal links.
- 309 old URLs (`/tools/x`, `/categories/x`, `?sub=`, query strings, unknowns): **309/309 correct**. Each is one 301
  to a 200, or a 404 for unknowns.
- After forcing a catalogue change (live app path): the same redirects and 404s, wrong placement → 301, tool page
  canonical and 5-level breadcrumb correct.
- Desktop (1440px) and mobile (375px): the tool breadcrumb shows the full trail and wraps on mobile. Category and
  subcategory pages show it from `lg` up; below `lg` it is hidden by the existing design, while the JSON-LD is always
  present.

## 6. Risks and open points

1. **Ranking fluctuation:** about 800 indexed URLs change at once. Mitigations: one-hop 301s for every old URL,
   canonicals and sitemap switched in the same deploy, and no URL lost.
2. **Placement quality:** URLs follow the stored primary placement. A later move changes the URL again (it still
   redirects automatically), so the 5 move groups from the placement review
   ([placement-review.csv](drafts/url-migration-2026-12-05/placement-review.csv)) are prepared as SQL to apply
   **before** the release build. See §8.
3. **Production snapshot needed at release:** these numbers come from the deployed build's files, not a fresh
   export. An earlier `wrangler d1 export --remote` was refused by the session's permission check. The release build
   (`bun run build:static` with `STATIC_TARGET=production`) takes its own read-only export, and its checks fail the
   build on any collision, reserved slug or duplicate path. The declared subcategory lists (not in the build files)
   must also be collision-free, or the Admin refuses to save that category until it is fixed.
4. **D1 reads:** between builds, the sitemap adds one grouped count of public tools per subcategory (only after a
   catalogue change, cached per version). Page and redirect handling add no scans.
5. **Search Console:** sitemap URLs change completely; the old sitemap URL stays the same (`/sitemap.xml`).

## 7. Release steps (only with your approval)

1. Review placements (point 2) and this branch's diff.
2. Commit on `feature/seo-url-architecture`. Re-check that Workers Builds "Disable builds" is ON, then merge to `main`.
3. Production static build from a fresh read-only snapshot (`build:static`), then deploy the gate Worker (Node, not Bun).
4. Verify live: sample old URLs → one 301; new pages 200 with canonical/breadcrumb; `/sitemap.xml`; 404s; mobile.
5. Search Console: resubmit `https://tryaitools.io/sitemap.xml`. URL-inspect a few new URLs (a category, a subcategory,
   a tool) and request indexing. Watch _Pages → Page with redirect_ (old URLs, expected to rise) and _Not found (404)_
   (should not rise). Compare impressions per new URL over 4–8 weeks, and keep the 301s permanently.

## 8. Placement moves (prepared, not applied)

`scripts/db/placement-moves.mjs` reads a D1 snapshot read-only and writes `placement-moves-<day>.sql` plus an exact
`.rollback.sql`. It moves 33 tools:

| Tools                                                                                                                                                      | From                                   | To                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------- |
| GitHub Copilot, Gemini Code Assist, CodeWhisperer, Tabnine, Replit Ghostwriter, Codeium, Cody, Phind, Continue, CodiumAI, CodeGPT, JetBrains AI (12)       | Chatbots › Coding Assistants           | Coding & Developer › Coding Assistants                   |
| Udemy Business, LinkedIn Learning, Degreed, Docebo, Cornerstone, EdCast, 360Learning, Skillsoft, TalentLMS, LearnUpon, Absorb LMS, Edmodo, OpenSesame (13) | HR › Learning Tools                    | Education › Corporate Learning Tools                     |
| CoachHub, BetterUp                                                                                                                                         | HR › Learning Tools                    | HR › Employee Engagement Tools                           |
| SocialBee, ContentStudio / Predis.ai, Lately                                                                                                               | Writing › Social Media Writing Tools   | Social Media › Management Tools / Content Creation Tools |
| Rytr                                                                                                                                                       | Business › Customer Relationship Tools | Writing › Writing Assistants                             |
| Peppertype.ai                                                                                                                                              | Chatbots › Writing Assistants          | Writing › Writing Assistants                             |

Each move writes an `audit_events` row. Every statement is guarded by the row's current value, so a tool that moved
since the snapshot is left alone and a second run changes nothing. A secondary listing in the tool's new category is
removed (it would list the tool twice). New target names are added to the declared subcategory lists, and source names
the moves leave empty are dropped (Chatbots › Coding Assistants, Chatbots › Writing Assistants, HR › Learning Tools).
The catalogue version is bumped.

**Status (2026-12-05 UTC):** generated from a fresh read-only production export as
`db/sync/placement-moves-2026-12-05.sql` (+ `.rollback.sql` for production). On a local copy of production: 33 moves,
33 audit rows, re-run no change, rollback exact. **Applied on the preview database** (94 changes, verified). Preview
backup export taken first; preview's own rollback is `placement-moves-2026-12-05.preview-rollback.sql`.
**Not applied on production.**

Effect on subcategory pages (production copy, public tools incl. shared listings): new _Coding & Developer › Coding
Assistants_ (12) and _Education › Corporate Learning Tools_ (13) pages; _Coding & Developer › Coding Tools_ 13 → 4,
_Education › Course Creation_ 18 → 12 (still indexable). 25 moved tools already had a shared listing in their new
category; it is removed, since they now live there. _Chatbots › Coding Assistants_ keeps 2 (shared listings of Cursor and
Snyk Code) and _HR › Learning Tools_ keeps 1 (Coursera): both become thin pages (`noindex, follow`), not lost URLs.

Order at release: apply the same forward file on production (the generator's guards skip any row edited since the
export), then run the static build (step 3 above). If production changes before then, regenerate from a new export.

Rollback: redeploy Worker 62f5912b (production today). Old URLs work again at once. New URLs would 404 until
re-released, so roll back only for a serious fault.
