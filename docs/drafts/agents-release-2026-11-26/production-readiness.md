# AI Agents directory: production-readiness report (2026-11-26)

Status: **ready for a production release once the owner approves each step below.** Nothing is committed, pushed or
deployed to production, and no production database has been touched. Preview (`admin-stage3`, deployment `d0942b3b`)
runs the Agents feature, approved by the owner. It does not include the mobile active-filter indicator, which was
built afterwards and so far tested only on the local server.

## What ships
- `/agents` directory: search, filters, sorts, collections, deep links, and an active-filter indicator on mobile and
  tablet. `/agents/<slug>` detail pages. Admin › AI Agents to create, edit, publish, archive, restore and delete.
- 28 published agents and 11 hidden drafts, from `db/content/agents.json`. Every fact comes from an official page,
  with its sources and the date it was checked.
- SEO:
  - `/agents` is indexable, in the sitemap, and has CollectionPage + ItemList + BreadcrumbList structured data.
  - Agent pages are `noindex, follow` and stay out of the sitemap until an editor writes an overview of at least 300
    characters and allows indexing.
  - Agent pages carry SoftwareApplication data with recorded facts only: no ratings, and an Offer only when a free
    plan exists.
- Static architecture unchanged. `/agents*` now follows `meta.content_version`, like the other content sections.

## Verification so far
| Check | Result |
|---|---|
| Unit tests (shared checkout) | 474/474 pass |
| Unit tests (clean worktree at ac31c53 + Agents files) | 460 pass; 2 suites fail for environment reasons only (another session's untracked `db/pricing/screenshot-plans.json`; Windows line endings in the worktree checkout of `ci-build.mjs`) |
| ESLint, Prettier on changed files | clean |
| Static build from a fresh preview export | 1,655 pages, 928 sitemap URLs, ALL CHECKS PASSED, STATIC OUTPUT VERIFIED |
| Preview sitemap crawl | 928/928 URLs return 200, none noindex |
| Preview agent pages | 28 return 200, noindex, self-canonical, valid JSON-LD, one H1, unique titles; 11 drafts return 404 |
| Preview Admin lifecycle | create, publish blocked (422), http source rejected (422), stale edit (409), publish, archive (404), restore, delete |
| Layout | 320, 375, 768, 1280 px: no horizontal overflow |
| Mobile active-filter indicator (local) | badge count, chips, removing a chip updates results, URL and badge; category removal also drops the subcategory; focus returns to Filters; hidden at lg and above |

## Release order (production; each [approval] step needs the owner)
Production is at migration **0011**. 0012 (Admin Pages) is already committed by the coordinator, and the blog session
has reserved 0014.
1. **[approval]** Commit the Agents files listed below on `feature/website-updates`. Keep the coordinator's
   uncommitted tool-page CTA restyle out unless the owner decides otherwise. Regenerate `src/routeTree.gen.ts`
   with a build and include it.
2. **[approval]** Back up production: `wrangler d1 export` of `tryaitools-production` (run wrangler with Node).
3. **[approval]** Apply **0012, then 0013** to production. Apply 0013 before any code that reads `agents` is
   deployed: the Admin Pages inventory and Admin › AI Agents return errors while the table is missing (the public
   pages, sitemap and pre-render treat it as empty).
4. **[approval]** Apply the seed:
   - `bun scripts/db/agents-seed.mjs --out <file>`, then `wrangler d1 execute <prod> --remote --file <file>`.
   - It inserts 39 rows (28 published), never overwrites existing slugs, and bumps `content_version`.
5. **[approval]** Static build from a **fresh production export taken after step 4** (`build:static`), then
   `verify:static`. Building before the seed would bake an empty `/agents` page.
6. **[approval]** Deploy the static build. Push to `main` only with Workers Builds disabled, or with builds set to the
   static pipeline (see memory: a non-static build burned 3.5M D1 reads).
7. Verify production:
   - sitemap crawl: expected 927 + `/agents` (plus whatever 0012 adds);
   - `/agents` and a sample of agent pages return 200;
   - drafts return 404;
   - `/admin` and `/api/admin` sit behind Access;
   - D1 rows read per page stay at about 1.

Rollback:
- Code: redeploy the previous version (`09d86f21` is production now).
- Data: `db/rollback/0013_agents.down.sql` (drops the agents table), or restore the step-2 backup.

D1 budget: the export + backup + build come to roughly 35k rows read, well under the shared 5M/day. Avoid full
crawls of preview and production on the same day.

## Files (Agents feature)
- New:
  - `migrations/0013_agents.sql`, `db/rollback/0013_agents.down.sql`
  - `db/content/agents.json`, `scripts/db/agents-seed.mjs`
  - `src/lib/content/agents.ts`, `src/components/site/AgentsViews.tsx`
  - `src/routes/agents.index.tsx`, `src/routes/agents.$slug.tsx`
  - `src/test/agents.test.ts`
- Deleted: `src/routes/agents.tsx`.
- Edited:
  - content: `src/lib/content/{model,reader,api}.ts`
  - admin library: `src/lib/admin/{validation,sections,api,db,repo,media,inventory}.ts`
  - admin UI: `src/components/admin/{SectionsView,AdminApp,PagesInventory}.tsx`, `src/routes/admin.tsx`
  - static: `src/static/{sitemap,freshness}.ts`, `scripts/static/prerender.mjs`
  - local tooling: `scripts/db/local-admin.mjs`
  - tests: `src/test/upgrade.test.tsx`
  - generated: `src/routeTree.gen.ts`

Not part of this release: `src/styles.css` and `src/routes/tools.$slug.tsx` (the coordinator's uncommitted work),
`docs/drafts/**`, `db/metadata*`, `db/pricing/*`, `backup-*.sql`, `.claude/`.

## Known limitations (accepted or open)
- **Make AI Agents** (published): the paid plan prices never render (checked in static HTML and in a real browser),
  so the entry says to see the official pricing page. Verify by hand or unpublish.
- **Region-specific pages:**
  - Zendesk's pricing page is the India locale, showing US$.
  - Codex shows prices only in local currency, so the entry states which plans include it, without prices.
- **Not indexed yet:** all agent pages stay noindex until editors write overviews. The page `/agents` itself is the
  only one indexed.
- **Shared category/collection behaviour:** featured cards also appear at the top of the full directory in its
  default view (intentional). The category is named "Agent builder platforms" and the collection "Build agents
  without code".
- **Unused CSS:** `.agents-float` and `.agents-pulse` in `src/styles.css` are no longer used. They are left alone
  because of the coordinator's uncommitted edits in that file.
- **Preview freshness:** Admin tests on preview bumped `content_version`, so preview content pages render live until
  the next preview build.

---

# Manual review checklist: the 11 draft agents

For every draft, before publishing:
- [ ] The official site loads and describes the product as currently available, not discontinued, archived or merged.
- [ ] Summary, capabilities and platforms match the official pages (paraphrased, no marketing claims).
- [ ] Pricing model, price text and free-plan flag match the official pricing page (note currency or locale).
- [ ] Open-source flag and licence match the repository's LICENSE file.
- [ ] No-code is set only if the official pages describe a visual or no-code builder.
- [ ] Limitations are ones the vendor states.
- [ ] `sources` lists every page used (https), and `verified_at` is the date checked.
- [ ] Category, subcategory and agent type fit the directory definitions.
- [ ] After publishing: the page returns 200, appears in `/agents`, and stays noindex until an overview is written.

| Draft | Recommendation | What to verify |
|---|---|---|
| Cursor | Publish after checking | The pricing and features pages showed unexpected ownership/branding and plan names (Plus $8, Premium $30). Confirm the current company, plans and prices in a browser. |
| Jules (Google) | Publish after checking | Plan quotas are listed but no prices; confirm whether the base plan is free and set the pricing model. |
| Perplexity Comet | Publish after checking | The pricing / "Is Comet free?" answer was not readable; confirm pricing and that the agent features are available. |
| Gumloop | Publish after checking | The site returned a machine-readable summary and the pricing page had no plans. Verify the product description and pricing. |
| Claude Agent SDK | Publish after checking | Confirm the repository licences (Python/TypeScript) and set the pricing model (likely "open-source" if the repos are open source; API usage billed separately). |
| Manus | Publish after checking | The pages render client-side, so nothing could be read. Verify the description, platforms and pricing in a browser. |
| Genspark | Research from scratch | The site returned 403; there is no verified data, only the name. |
| **ChatGPT agent** | **Do not publish** | OpenAI's help center says it is no longer available (successor: ChatGPT Work / Workspace agents). Research the successor as a new entry instead. |
| **Microsoft AutoGen** | **Do not publish** | Repository archived 2026-11-20; Microsoft advises against production use. Its successor, Microsoft Agent Framework, is already listed. |
| **Flowise** | **Do not publish** | The vendor says it is being sunset; the repository has been archived since 2026-08-13. |
| **Windsurf** | **Do not publish as is** | windsurf.com redirects to devin.ai pages. Establish whether it still exists as its own product before listing, or leave it out. |
