# Referral codes, offers and campaign banners

Admin > **Referral & Offers** (and the **Referral & Offers** section at the bottom of every tool editor) manages referral
codes, percentage and fixed-amount discounts, bonus credits, any combination of them, and campaign banners (Black Friday,
seasonal, vendor). Published, live offers appear on AI tool pages. Tools without offers are unchanged: their page data and
HTML are the same as before (no `offers` key, no empty section).

Code: `src/lib/offers/` (model, reader, admin, discovery), `src/components/site/ToolOffers.tsx`,
`src/components/admin/OffersView.tsx`. Migration `migrations/0020_offers.sql`, rollback `db/rollback/0020_offers.down.sql`.

## Data (migration 0020, additive)

| Table                           | What                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offers`                        | One row per offer or campaign. `data` = the working copy the Admin edits (Save draft). `published` = the frozen copy the site renders, written only by Publish and cleared by Unpublish / Disable. `live_starts_at` / `live_expires_at` are the published dates (index `idx_offers_public`). Targets (tool ids, category ids, vendor domains, or `all`) live in the JSON: ids, so renaming a tool keeps its offers. |
| `offer_sources`                 | Official promo pages the owner added for discovery. Nothing else is ever fetched.                                                                                                                                                                                                                                                                                                                                   |
| `offer_discoveries`             | One row per distinct finding (fingerprint), with the exact sentence it came from and the draft offer it created.                                                                                                                                                                                                                                                                                                    |
| `site_settings.offer_discovery` | `{"enabled":false}` until the owner switches discovery on.                                                                                                                                                                                                                                                                                                                                                          |

Tools keep their own official/affiliate link (`tools.url`, `rel="sponsored"`); offers never read or write it. An offer has
its own destination URL (also `rel="sponsored nofollow noopener noreferrer"`, `SPONSORED_REL`).

## Statuses

Stored: `draft`, `pending_review` (discovery), `published`, `disabled`. Shown in the Admin: **Scheduled** (published, before
its start), **Active**, **Expired** (published, at/after its expiry) are derived from the published dates and the clock;
nothing time-based is written back, so no cron is needed for scheduling.

## Admin workflow

1. **New offer** (dashboard) or **Add offer** (tool editor; the tool is preselected). Choose Offer card or Campaign banner,
   the benefit types, and fill only what the vendor states. Amounts need an explicit ISO currency (never assumed).
   Placeholder codes (`XXXX`, `PROMOCODE`, `TBD`, …) are refused. Campaign images must be uploaded images (`/media/…`,
   the site CSP allows no other host).
2. **Where it appears**: tools, categories (incl. shared memberships), vendor domains (matched against each tool's
   official URL host and its subdomains), or **All tools** (explicit checkbox + confirmation; cannot be mixed).
3. **Preview** updates live from the form (exactly the public card, empty fields left out). **Save draft** stores the working
   copy only. Nothing is public.
4. **Publish** (confirmation) checks completeness (types and their values, targets, not already expired) and copies the
   saved working copy to the public copy. Edits after publishing show as "Saved edits are not published yet" until
   republished. **Unpublish** → draft, **Disable** → cannot be published until **Enable**, **Approve** (discovered) →
   draft, **Delete** needs typing `delete`. Every write uses the record's `updated_at` (409 on a stale copy) and writes
   an audit row (`audit_events`, entity_type `offer`); the editor shows the history.
5. Dashboard: status tabs with counts (Active, Scheduled, Draft, Pending review, Expired, Disabled, Discovered), search
   (title/code), filters (type or campaign, vendor domain, tool slug), quick actions, "Shown on now" per offer. All in the
   URL (list-state.ts), so Back/refresh keep it.

Display limits per tool page: at most 1 campaign banner and 3 offer cards, highest priority first (then most recently
published); the same code or link is shown once.

## Public pages, static site and scheduling (no per-visitor D1 reads)

The public site is pre-rendered and served by the gate (docs/static-site.md). Offers follow the same model:

- **Build time**: the tool page loader reads the live published offers (`offersForToolPage`, one indexed read plus a
  membership read only if a category target exists) and the page is rendered with them. Offers not yet started are
  **not** in the HTML (codes are never exposed early). The build also writes `offerChangeAt` into `/_static/build.json`:
  per tool slug (`*` = all), the next moment a published offer on it **starts**. Expiry is not scheduled.
- **Gate**: a static tool page whose `offerChangeAt` time has passed is rendered fresh by the app (no D1 read to decide:
  the time is in build.json, which the gate already holds; the gate's own clock decides). So a scheduled offer appears at
  its start without a rebuild and without a cron.
- **Admin changes**: Publish / Unpublish / Disable / Delete write one `offer.page` audit row per affected tool page
  (`*` for site-wide) and bump `catalog_version`; the gate's existing change detection (`changesSince`, same query as for
  deletions, no new query) then renders exactly those tool pages fresh. Saving a draft changes nothing public.
- **Expiry**: an expiring offer never turns a static page into a live render. The card hides itself in the browser once
  its expiry has passed, and the next static build leaves it out of the HTML. Until that build, the expired offer is still
  in the page source (visible to crawlers and to visitors without JavaScript).
- Cost: only the re-rendered tool pages cost the usual live-render reads (~3 rows + offers) per view **until the next
  static build**. A site-wide (`all`) campaign that starts or is (un)published makes every tool page render live until
  rebuilt, so rebuild after changing one (`bun run build:static`, then the approved deploy step).
- SEO: no new pages or URLs, canonicals and titles unchanged; offers are never in metadata or JSON-LD; unpublished or
  not-yet-started offers are never in the HTML. The card is server-rendered (no layout shift).

## Discovery (optional, off by default)

Runs inside the AI News cron Worker (`src/lib/news/cron.ts` → `runOfferDiscovery`) when the owner switched it on, and from
"Run now" in the dashboard. Each enabled source is checked at most once every 20 hours (max 5 per run).

- Only owner-configured `https://` sources; robots.txt honoured for `TryAITools-OffersBot` (falling back to `*`); 401/402/
  403/407/429/451, robots errors, non-HTML: skipped and recorded on the source.
- Redirects are followed by hand (at most 3): robots.txt of every destination is checked before it is requested; a
  redirect to `http://` or an unsafe URL, or a 4th redirect, skips the source.
- Deterministic extraction (no AI): a code after "code", "N% off", "EUR 10 off"/"€10 off", "500 credits". A "$" amount is
  never turned into a currency (which dollar is unknown), so such an amount is not recorded.
- Each new finding creates a **Pending Review** offer (`origin = discovered`, source URL and discovery time stored) targeted
  at the source's tool; the same sentence again only updates `last_seen_at` / `seen_count`. The finding is claimed by one
  `INSERT … ON CONFLICT(fingerprint) DO NOTHING` before any draft is made, so overlapping runs (cron and Run now) never
  create two drafts for it. Nothing is ever published by
  discovery. `OFFERS_DISCOVERY_ENABLED = "0"` on the cron Worker pauses it without touching news.

## Limitations

- Vendor targeting matches the tool's official URL host; a tool whose URL is an affiliate-network redirect on another
  domain needs a tool or category target instead.
- Dashboard "Shown on now" and vendor/category reach read the public tool list (~1 row per tool) per request.
- Discovery does not re-verify a published offer against its source; set an expiry date on offers you cannot keep
  checking (expired offers never show).
- Category pages, search results and listings do not show offers (tool detail pages only).

## Release (each step needs the owner's explicit approval)

1. Preview: `bun scripts/db/preview-d1.mjs backup` → apply `migrations/0020_offers.sql` to `tryaitools-preview`
   (`node node_modules/wrangler/bin/wrangler.js d1 migrations apply PREVIEW_DB --remote --config wrangler.preview-migrations.jsonc`)
   → `STATIC_TARGET=preview bun run build:static` → `node scripts/static/verify-static-output.mjs` →
   `CI=1 node node_modules/wrangler/bin/wrangler.js preview --name admin-stage3`. Check Admin > Referral & Offers, publish a
   test offer on one tool, see it on that tool page only, unpublish, delete it.
2. Production: documented backup, rehearsal of 0020 + rollback on a copy, apply 0020, static build from production,
   verify, deploy (Workers Builds on `main` must stay disabled).
3. Rollback: deploy the previous Worker version, then run `db/rollback/0020_offers.down.sql` (after a backup) and rebuild.
