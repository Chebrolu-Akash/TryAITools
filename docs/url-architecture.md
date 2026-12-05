# URL architecture: categories, subcategories and tools

Status: implemented on branch `feature/seo-url-architecture` (worktree `Downloads/TryAITools-seo-urls`), cut from
production `main` 1e10a5a. **Not committed, pushed or deployed.** Results and counts: [url-migration-report.md](url-migration-report.md).

## 1. Before (production 1e10a5a, Worker 62f5912b)

| Page | URL | Canonical | In sitemap |
|---|---|---|---|
| Category | `/categories/<category-slug>` | itself | yes (15) |
| Subcategory | `/categories/<category-slug>?sub=<Display Name>` (client-side filter of the category page) | the category | no |
| Tool | `/tools/<tool-slug>` | itself | when `indexing = 'index'` (784 of 1,437) |
| Old tool slug | `/tools/<old-slug>` | 301 → `/tools/<slug>` (table `tool_redirects`, 631 rows) | no |

Problems:
* The tool URL says nothing about where the tool sits; the visible breadcrumb (AI Tools › Writing › Writing Assistants ›
  ChatGPT) and the JSON-LD breadcrumb (Home › Writing › ChatGPT) disagree with each other and with the URL.
* Subcategories have no page of their own (query string, canonicalised away), so they cannot rank and are not linked
  crawlably (the chips are buttons).
* `/categories/` is a generic prefix with no meaning.

Data model (unchanged by this work):
* `categories.slug`: stored, unique, cannot be changed in the Admin.
* `categories.subcategories`: JSON array of display names. A name that still has tools cannot be removed (and so cannot be
  renamed) in the Admin (`src/lib/admin/repo.ts`).
* `tools.slug`: stored, unique, cannot be changed in the Admin; retired slugs live in `tool_redirects`.
* `tools.category_id` + `tools.subcategory`: the tool's **primary** placement. `tool_categories` adds secondary
  listings ("also on this category page") without creating another tool page.

## 2. After

| Page | URL | Canonical | Sitemap |
|---|---|---|---|
| Category | `/<category-slug>` e.g. `/ai-writing-tools` | itself | yes, unless the category is `noindex` |
| Subcategory | `/<category-slug>/<subcategory-slug>` e.g. `/ai-writing-tools/writing-assistants` | itself | yes when ≥ 3 public tools (else `noindex, follow`) |
| Tool | `/<category-slug>/<subcategory-slug>/<tool-slug>` e.g. `/ai-writing-tools/writing-assistants/chatgpt` | itself | when `indexing = 'index'` (unchanged rule) |

* **Category slug** = the stored `categories.slug` (unchanged, so no category keyword is lost).
* **Subcategory slug** = derived from the stored name: lowercase, accents removed, `&` → `and`, other runs of
  non-alphanumerics → `-`, and a leading `ai-` dropped because every category path already says "ai"
  (`AI Writing Assistants` → `writing-assistants`, `AI Grammar & Editing Tools` → `grammar-and-editing-tools`).
  Stable because the Admin cannot rename or remove a subcategory that has tools; a rename of an empty one changes nothing
  public. Uniqueness inside a category is enforced (Admin save and build). An empty subcategory name maps to `other`.
* **Tool slug** = the stored `tools.slug`. The path uses the tool's **primary** category and subcategory only. A tool
  listed on other categories (`tool_categories`) still has exactly one page; every listing links to that one URL.
* Breadcrumb (visible and JSON-LD, identical): Home › AI Tools › {Category} › {Subcategory} › {Tool}, every ancestor a
  link to its canonical page.
* Reserved first segments (cannot be category slugs): every existing top-level route (`tools`, `categories`, `news`,
  `blog`, `learn`, `agents`, `gadgets`, `guest-articles`, `courses`, `about`, `privacy`, `terms`, `affiliate-disclosure`,
  `how-we-review`, `admin`, `api`, `media`, `sitemaps`, `sitemap.xml`, `assets`, `_static`, `_serverFn`). Checked by the
  Admin category validation and by the build.

### Redirects (all 301, one hop, query string kept except `sub`)
| Old | New |
|---|---|
| `/tools/<slug>` | the tool's canonical path |
| `/tools/<old-slug>` (in `tool_redirects`) | the **current** canonical path directly (no `/tools/<slug>` hop) |
| `/<category>/<any-sub>/<slug>` or `/<other-category>/…/<slug>` (wrong placement, e.g. after the Admin moves a tool) | the canonical path |
| `/categories/<slug>` | `/<slug>` |
| `/categories/<slug>?sub=<Name>` | `/<slug>/<subcategory-slug>` when `<Name>` is a subcategory there, else `/<slug>` (the old URL showed the whole category) |
| `/categories/<unknown>`, `/tools/<unknown>` | 404 (never the home page) |
Case variants and `*.html` stay 404 as before; `/x/` → `/x` as before.

### Query parameters
`?q=` and `?pricing=` remain client-side filters on category and subcategory pages: same page, clean canonical, not in
the sitemap (unchanged policy). `/tools?…` search is unchanged.

## 3. Where it is implemented
* `src/lib/urls.ts`: the only place URLs are built (`categoryPath`, `subcategoryPath`, `toolPath`, `subcategorySlug`,
  `RESERVED_SEGMENTS`). Every link, canonical, breadcrumb, JSON-LD item, sitemap entry and redirect uses it.
* Routes: `$category.index.tsx`, `$category.$sub.index.tsx`, `$category.$sub.$tool.tsx` (pages);
  `tools.$slug.tsx`, `categories.$slug.tsx` (301 only).
* Data: `PublicTool.home` (primary placement on secondary listings) so a card on a secondary category links to the one
  canonical tool URL.
* Static build: pages written at the new paths; `/_static/paths.json` (tool slug and old slug → canonical path,
  category → subcategory map) lets the gate answer every legacy URL with one 301 without React or D1 scans.
* Gate: classifies the new paths; legacy paths 301 from `paths.json` while the catalogue equals the build, and through
  the app (live D1) after a change.
* Sitemap: categories, indexable subcategories and indexable tools at their new paths; entries carry their kind so the
  gate's between-build updates do not depend on URL prefixes.

## 4. Risks and mitigations
* **Temporary ranking fluctuation** while Google processes ~800 indexed URL changes. Mitigation: one-hop 301s for every
  old URL, canonicals and sitemap switched in the same deploy, no URL lost. URL changes alone do not guarantee better
  rankings.
* **Tool moved to another category** later: its URL changes; the old hierarchical URL and `/tools/<slug>` 301 to the
  new one automatically (resolved by tool slug, which never changes).
* **Thin subcategory pages**: < 3 tools → `noindex, follow` (still reachable, still linked).
* **Taxonomy quality**: URLs follow the stored primary placement (e.g. GitHub Copilot is under AI Chatbots & Assistants
  › Coding Assistants). Review placements in the Admin before release if a different primary category is wanted.
