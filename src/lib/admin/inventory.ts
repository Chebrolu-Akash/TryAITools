// Admin > Pages: the inventory of every public URL of the site, built from the real data sources with the SAME rules the
// sitemap uses (src/static/sitemap.ts: PUBLIC, CONTENT_SECTIONS, FIXED_PAGES, the news rules), so "in sitemap" here is
// what sitemap.xml lists (src/test/page-inventory.test.ts checks it against sitemapFromDb).
//
// The rows are read in ONE statement (every source becomes rows of the same shape, UNION ALL; no N+1) and kept per
// Worker isolate until a data version changes. Search, filters, sorting and paging then run on those rows, so a list
// request costs one small version read (7 rows) and the browser gets one page of 50. Measured on the preview database:
// a full read ~6,200 rows + 645 for the redirect list, once per data version per isolate; SQL-side filtering/paging read
// 10–15k rows on EVERY request (window count and sort re-read the rows).
import * as z from "zod";
import { NEWS_CATEGORIES } from "@/lib/news/model";
import { MANAGED_PAGES } from "@/lib/pages/model";
import { SITE_URL } from "@/lib/site";
import { MIN_INDEXABLE_SUBCATEGORY_TOOLS, subcategorySlug } from "@/lib/urls";
import { CONTENT_SECTIONS, FIXED_PAGES, LEARN_HUB, PUBLIC } from "@/static/sitemap";
import { HttpError, readSafe, type AdminDb } from "./db";
import { need } from "./repo";

export const INVENTORY_TYPES = [
  "static",
  "section",
  "tool",
  "category",
  "subcategory",
  "course",
  "book",
  "tutorial",
  "gadget",
  "agent",
  "guest_article",
  "blog",
  "news",
  "news_category",
  "redirect",
] as const;
export type InventoryType = (typeof INVENTORY_TYPES)[number];
/** Filter groups shown in Admin (a group may cover several row types). */
export const TYPE_GROUPS: Record<string, InventoryType[]> = {
  static: ["static"],
  section: ["section"],
  tool: ["tool"],
  category: ["category"],
  subcategory: ["subcategory"],
  learning: ["course", "book", "section"],
  tutorial: ["tutorial"],
  gadget: ["gadget"],
  agent: ["agent", "section"],
  news: ["news", "news_category"],
  blog: ["blog"],
  guest_article: ["guest_article"],
  redirect: ["redirect"],
};
/** Extra conditions for groups that share the "section" rows. */
const GROUP_PATH: Record<string, (r: { type: string; path: string }) => boolean> = {
  learning: (r) => r.type !== "section" || r.path.startsWith("/learn"),
  agent: (r) => r.type !== "section" || r.path === "/agents",
};

export const ISSUES = [
  "noindex", // public page marked noindex
  "not_in_sitemap", // public page missing from the sitemap
  "published_not_indexable", // status published but not indexable (noindex, unreachable, or canonical elsewhere)
  "unreachable", // status published but the URL does not answer 200 (category hidden, flagged, …): potentially orphaned
  "has_draft", // an unpublished draft is waiting (Admin > Pages draft, or a tool review draft)
  "url_problem", // tool's official link missing or failing the last URL check
  "broken_redirect", // an old URL that redirects to a page that is not public
] as const;

export const inventoryQuerySchema = z.object({
  q: z.string().max(200).optional(),
  type: z.enum(Object.keys(TYPE_GROUPS) as [string, ...string[]]).optional(),
  status: z.enum(["published", "draft", "archived", "other"]).optional(),
  indexing: z.enum(["index", "noindex"]).optional(),
  sitemap: z.enum(["in", "out"]).optional(),
  issue: z.enum(ISSUES).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
});
export type InventoryQuery = z.output<typeof inventoryQuerySchema>;
export const PAGE_SIZE = 50;
export const EXPORT_LIMIT = 20_000;

const SITE = SITE_URL.replace(/\/+$/, "");
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const managedKey = new Map<string, string>(MANAGED_PAGES.map((p) => [p.path, p.key]));

// ---------------------------------------------------------------- the sources (each SELECT yields the same columns)
// type, path, title, slug, status, public (answers 200), indexing, in_sitemap, http, updated_at, has_draft, url_issue,
// admin_view, admin_slug, admin_q, sort
const COLS =
  "type, path, title, slug, status, public, indexing, in_sitemap, http, updated_at, has_draft, url_issue, admin_view, admin_slug, admin_q, sort";

const exists = (table: string, where: string) =>
  `EXISTS (SELECT 1 FROM ${table} WHERE status = 'published' AND ${where})`;
const sectionExists: Record<string, string> = Object.fromEntries(
  CONTENT_SECTIONS.map((s) => [s.path, exists(s.table, s.where)]),
);
const learnExists = CONTENT_SECTIONS.filter((s) => s.path.startsWith(`${LEARN_HUB}/`))
  .map((s) => sectionExists[s.path])
  .join(" OR ");

/** Fixed pages, section pages, the AI Agents page and the news category pages. */
function fixedSql(): string {
  const label: Record<string, string> = {
    "/": "Home",
    "/tools": "AI Tools",
    "/categories": "Categories",
    "/about": "About",
    "/privacy": "Privacy Policy",
    "/terms": "Terms of Use",
    "/affiliate-disclosure": "Affiliate Disclosure",
    "/how-we-review": "How We Review",
  };
  const row = (
    type: string,
    path: string,
    title: string,
    sitemap: string,
    noindexWhenOut: boolean,
    adminView: string | null,
    adminSlug: string | null,
    sort: number,
  ) =>
    `(${lit(type)}, ${lit(path)}, ${lit(title)}, NULL, 'live', 1,
            CASE WHEN ${noindexWhenOut ? sitemap : "1"} THEN 'index' ELSE 'noindex' END, CASE WHEN ${sitemap} THEN 1 ELSE 0 END,
            200, (SELECT updated_at FROM site_pages WHERE path = ${lit(path)}),
            COALESCE((SELECT draft IS NOT NULL FROM site_pages WHERE path = ${lit(path)}), 0), NULL,
            ${adminView ? lit(adminView) : "NULL"}, ${adminSlug ? lit(adminSlug) : "NULL"}, NULL, ${sort})`;
  const rows = [
    ...FIXED_PAGES.map((p, i) =>
      row(
        "static",
        p.path,
        label[p.path] ?? p.path,
        "1",
        false,
        managedKey.has(p.path) ? "pages" : null,
        managedKey.get(p.path) ?? null,
        i,
      ),
    ),
    row("section", LEARN_HUB, "AI Learning Hub", `(${learnExists})`, true, null, null, 20),
    ...CONTENT_SECTIONS.map((s, i) =>
      row(
        "section",
        s.path,
        {
          "/learn/courses": "AI Courses",
          "/learn/books": "AI Books",
          "/learn/tutorials": "AI Tutorials",
          "/gadgets": "AI Gadgets",
          "/agents": "AI Agents",
          "/guest-articles": "Guest Articles",
          "/blog": "Blog",
        }[s.path] ?? s.path,
        sectionExists[s.path]!,
        true,
        s.table === "courses"
          ? "courses"
          : s.table === "tutorials"
            ? "tutorials"
            : s.table === "gadgets" || s.table === "agents"
              ? s.table
              : s.table === "guest_articles"
                ? "guest-articles"
                : "blog",
        null,
        21 + i,
      ),
    ),
    row("section", "/news", "AI News", exists("news_articles", "1"), true, "news", null, 30),
    ...NEWS_CATEGORIES.map((c, i) =>
      row(
        "news_category",
        `/news/category/${c.slug}`,
        `AI News: ${c.label}`,
        exists("news_articles", `category = ${lit(c.slug)}`),
        true,
        "news",
        null,
        40 + i,
      ),
    ),
  ];
  // One VALUES list, not a UNION per row: D1 limits the number of terms in a compound SELECT.
  return `SELECT * FROM (VALUES ${rows.join(",\n")})`;
}

// Public URLs follow src/lib/urls.ts. SQLite cannot derive a subcategory slug, so the name travels between two SUB
// marks and loadInventory replaces it with subcategorySlug(name).
const SUB = "char(1)";
const TOOL_SQL = `SELECT 'tool', '/' || c.slug || '/' || ${SUB} || COALESCE(t.subcategory, '') || ${SUB} || '/' || t.slug, t.name, t.slug, t.status,
    CASE WHEN ${PUBLIC} THEN 1 ELSE 0 END, t.indexing,
    CASE WHEN ${PUBLIC} AND t.indexing = 'index' THEN 1 ELSE 0 END,
    CASE WHEN ${PUBLIC} THEN 200 END,
    t.updated_at, CASE WHEN t.review_status = 'draft_ready' THEN 1 ELSE 0 END,
    CASE WHEN t.url IS NULL OR trim(t.url) = '' THEN 'missing' WHEN t.url_status IN ('dead', 'error') THEN t.url_status END,
    'tools', t.slug, NULL, 100
  FROM tools t JOIN categories c ON c.id = t.category_id`;

const CATEGORY_SQL = `SELECT 'category', '/' || c.slug, c.name, c.slug, c.status,
    CASE WHEN c.status = 'published' THEN 1 ELSE 0 END, c.indexing,
    CASE WHEN c.status = 'published' AND c.indexing <> 'noindex' THEN 1 ELSE 0 END,
    CASE WHEN c.status = 'published' THEN 200 ELSE 404 END, c.updated_at, 0, NULL, 'categories', NULL, c.slug, 90
  FROM categories c`;

// A subcategory page (/<category>/<subcategory>) exists while it lists public tools (its own, or shared listings), and
// is indexable from MIN_INDEXABLE_SUBCATEGORY_TOOLS of them (thin pages stay noindex, follow).
const SUB_TOOLS = `((SELECT count(*) FROM tools t WHERE t.category_id = c.id AND COALESCE(t.subcategory, '') = s.value AND ${PUBLIC})
  + (SELECT count(*) FROM tool_categories m JOIN tools t ON t.id = m.tool_id JOIN categories hc ON hc.id = t.category_id
      WHERE m.category_id = c.id AND COALESCE(m.subcategory, '') = s.value AND t.status = 'published' AND t.needs_review = 0
        AND hc.status = 'published'))`;
const MIN = MIN_INDEXABLE_SUBCATEGORY_TOOLS;
const SUBCATEGORY_SQL = `SELECT 'subcategory', '/' || x.slug || '/' || ${SUB} || x.sub || ${SUB}, x.sub || ' (' || x.name || ')',
    x.slug, x.status, CASE WHEN x.status = 'published' AND x.n > 0 THEN 1 ELSE 0 END,
    CASE WHEN x.n >= ${MIN} THEN 'index' ELSE 'noindex' END,
    CASE WHEN x.status = 'published' AND x.indexing <> 'noindex' AND x.n >= ${MIN} THEN 1 ELSE 0 END,
    CASE WHEN x.status = 'published' AND x.n > 0 THEN 200 ELSE 404 END, x.updated_at, 0, NULL, 'categories', NULL, x.slug, 95
  FROM (SELECT c.slug, c.name, c.status, c.indexing, c.updated_at, s.value AS sub, ${SUB_TOOLS} AS n
          FROM categories c JOIN (
            -- declared names (empty ones show as 404) and every placement in use, as the sitemap counts them
            SELECT c2.id AS cid, s2.value AS value FROM categories c2, json_each(c2.subcategories) s2
            UNION SELECT t2.category_id, COALESCE(t2.subcategory, '') FROM tools t2
            UNION SELECT m2.category_id, COALESCE(m2.subcategory, '') FROM tool_categories m2) s ON s.cid = c.id) x`;

const CONTENT_TYPE: Record<string, InventoryType> = {
  "/learn/courses": "course",
  "/learn/books": "book",
  "/learn/tutorials": "tutorial",
  "/gadgets": "gadget",
  "/agents": "agent",
  "/guest-articles": "guest_article",
  "/blog": "blog",
};
const ADMIN_VIEW: Record<string, string> = {
  courses: "courses",
  tutorials: "tutorials",
  gadgets: "gadgets",
  agents: "agents",
  guest_articles: "guest-articles",
  blog_posts: "blog",
};
function contentSql(s: (typeof CONTENT_SECTIONS)[number]): string {
  const canonical = ["guest_articles", "blog_posts"].includes(s.table) ? "canonical_url" : "NULL";
  const selfCanonical = `(${canonical} IS NULL OR ${canonical} = '' OR ${canonical} = ${lit(`${SITE}${s.path}/`)} || slug)`;
  const indexed = s.indexing ? "indexing = 'index'" : "1";
  return `SELECT ${lit(CONTENT_TYPE[s.path]!)}, ${lit(`${s.path}/`)} || slug, title, slug, status,
      CASE WHEN status = 'published' THEN 1 ELSE 0 END,
      CASE WHEN NOT ${selfCanonical} THEN 'canonical' WHEN ${indexed} THEN 'index' ELSE 'noindex' END,
      CASE WHEN status = 'published' AND ${indexed} AND ${selfCanonical} THEN 1 ELSE 0 END,
      CASE WHEN status = 'published' THEN 200 ELSE 404 END, updated_at, 0, NULL,
      ${lit(ADMIN_VIEW[s.table]!)}, slug, NULL, 110
    FROM ${s.table} WHERE ${s.where}`;
}

// The AI News admin is opened with a search for the headline's first 40 characters: D1 refuses LIKE patterns of 50+
// characters, so the full headline would make that search fail.
const NEWS_SQL = `SELECT 'news', '/news/' || slug, COALESCE(title, original_title, slug), slug, status,
    CASE WHEN status = 'published' THEN 1 ELSE 0 END, 'index', CASE WHEN status = 'published' THEN 1 ELSE 0 END,
    CASE WHEN status = 'published' THEN 200 ELSE 404 END, updated_at, 0, NULL, 'news', NULL, substr(COALESCE(title, original_title), 1, 40), 120
  FROM news_articles WHERE slug IS NOT NULL AND slug <> ''`;

// Old tool URLs (renames, merged duplicates) whose slug is not also a tool row (those show as the tool row with http 301).
const REDIRECT_SQL = `SELECT 'redirect', '/tools/' || x.old_slug, '→ ' || t.name, x.old_slug, 'redirect',
    0, 'n/a', 0, 301, x.created_at, 0,
    CASE WHEN NOT (${PUBLIC}) THEN 'broken_redirect' END, 'tools', t.slug, NULL, 130
  FROM tool_redirects x JOIN tools t ON t.id = x.tool_id JOIN categories c ON c.id = t.category_id
  WHERE NOT EXISTS (SELECT 1 FROM tools o WHERE o.slug = x.old_slug)`;

/**
 * UNION ALL of the sources as a balanced tree of two-term unions: D1 refuses a compound SELECT with many terms
 * ("too many terms in compound SELECT"), and each nested subquery counts on its own.
 */
export function unionTree(parts: string[]): string {
  if (parts.length === 1) return parts[0]!;
  const mid = Math.ceil(parts.length / 2);
  return `SELECT * FROM (${unionTree(parts.slice(0, mid))}) UNION ALL SELECT * FROM (${unionTree(parts.slice(mid))})`;
}

/** Every inventory row, unsorted (one statement; the measured cheapest form). */
export const INVENTORY_SQL = `WITH inv(${COLS}) AS (\n${unionTree([
  fixedSql(),
  TOOL_SQL,
  CATEGORY_SQL,
  SUBCATEGORY_SQL,
  ...CONTENT_SECTIONS.map(contentSql),
  NEWS_SQL,
  REDIRECT_SQL,
])}\n) SELECT * FROM inv`;
/** Old slugs that answer 301: a hidden tool row whose slug is one of these redirects instead of answering 404. */
const REDIRECT_SLUGS_SQL = "SELECT old_slug FROM tool_redirects";

export type InventoryRow = {
  type: InventoryType;
  path: string;
  title: string;
  slug: string | null;
  status: string;
  public: number;
  indexing: string;
  in_sitemap: number;
  http: number;
  updated_at: string | null;
  has_draft: number;
  url_issue: string | null;
  admin_view: string | null;
  admin_slug: string | null;
  admin_q: string | null;
  sort: number;
};

/** The whole inventory from D1, sorted for display (two statements, no N+1). */
export async function loadInventory(db: AdminDb): Promise<InventoryRow[]> {
  const [{ results }, { results: redirects }] = await Promise.all([
    db.prepare(INVENTORY_SQL).all<InventoryRow>(),
    db.prepare(REDIRECT_SLUGS_SQL).all<{ old_slug: string }>(),
  ]);
  const old = new Set(redirects.map((r) => r.old_slug));
  for (const r of results)
    // eslint-disable-next-line no-control-regex -- the SUB marks are char(1) by design (see TOOL_SQL)
    r.path = r.path.replace(/\u0001([^\u0001]*)\u0001/, (_, name: string) => subcategorySlug(name));
  for (const r of results)
    if (r.http == null) r.http = r.type === "tool" && r.slug && old.has(r.slug) ? 301 : 404;
  return results.sort(
    (a, b) =>
      a.sort - b.sort ||
      a.title.toLowerCase().localeCompare(b.title.toLowerCase()) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  );
}

// ---------------------------------------------------------------- filters (on the cached rows; no D1)
const ISSUE_TEST: Record<(typeof ISSUES)[number], (r: InventoryRow) => boolean> = {
  noindex: (r) => r.public === 1 && r.indexing === "noindex",
  not_in_sitemap: (r) => r.public === 1 && r.in_sitemap === 0,
  published_not_indexable: (r) => r.status === "published" && r.in_sitemap === 0,
  unreachable: (r) => r.status === "published" && r.public === 0,
  has_draft: (r) => r.has_draft === 1,
  url_problem: (r) => !!r.url_issue && r.url_issue !== "broken_redirect",
  broken_redirect: (r) => r.url_issue === "broken_redirect",
};
const PUBLISHED = new Set(["published", "live"]);
const KNOWN = new Set(["published", "draft", "archived", "live"]);

export function filterInventory(rows: InventoryRow[], query: InventoryQuery): InventoryRow[] {
  const types = query.type ? new Set(TYPE_GROUPS[query.type]) : null;
  const pathTest = query.type ? GROUP_PATH[query.type] : undefined;
  const q = query.q?.trim().toLowerCase();
  const issue = query.issue ? ISSUE_TEST[query.issue] : null;
  return rows.filter(
    (r) =>
      (!types || types.has(r.type)) &&
      (!pathTest || pathTest(r)) &&
      (!q ||
        r.title.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q) ||
        (r.slug ?? "").toLowerCase().includes(q) ||
        r.type.includes(q)) &&
      (!query.status ||
        (query.status === "published"
          ? PUBLISHED.has(r.status)
          : query.status === "other"
            ? !KNOWN.has(r.status)
            : r.status === query.status)) &&
      (!query.indexing || r.indexing === query.indexing) &&
      (!query.sitemap || r.in_sitemap === (query.sitemap === "in" ? 1 : 0)) &&
      (!issue || issue(r)),
  );
}

// ---------------------------------------------------------------- cache (per isolate, keyed by the data versions)
// Every Admin write to the sources bumps catalog_version (tools, categories, redirects), content_version (content
// sections) or news_version (news); site_pages writes are seen through their updated_at. A 5-minute limit bounds anything
// changed outside the Admin (a script that skips the version bump, a URL check).
const MAX_AGE_MS = 5 * 60_000;
let cache: { key: string; at: number; rows: InventoryRow[] } | null = null;
async function versionKey(db: AdminDb): Promise<string> {
  const r = await db
    .prepare(
      `SELECT (SELECT group_concat(value, '|') FROM (SELECT value FROM meta WHERE key IN ('catalog_version', 'content_version', 'news_version', 'blog_version') ORDER BY key)) AS v,
              (SELECT COALESCE(max(updated_at), '') || ':' || count(*) FROM site_pages) AS p`,
    )
    .first<{ v: string | null; p: string | null }>();
  return `${r?.v ?? ""}#${r?.p ?? ""}`;
}
async function rowsFor(db: AdminDb, now = Date.now()): Promise<InventoryRow[]> {
  const key = await versionKey(db);
  if (cache && cache.key === key && now - cache.at < MAX_AGE_MS) return cache.rows;
  const rows = await loadInventory(db);
  cache = { key, at: now, rows };
  return rows;
}
/** Test hook. */
export const clearInventoryCache = () => void (cache = null);

const parse = (raw: Record<string, string>) => {
  const parsed = inventoryQuerySchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, "invalid_query", "Invalid inventory filter.");
  return parsed.data;
};
const out = ({ sort: _s, ...r }: InventoryRow) => r;

export async function listInventory(db: AdminDb | null, raw: Record<string, string>) {
  const query = parse(raw);
  const all = await readSafe(() => rowsFor(need(db)));
  const rows = filterInventory(all, query);
  const page = query.page ?? 1;
  return {
    items: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(out),
    total: rows.length,
    page,
    pageSize: PAGE_SIZE,
  };
}

type TypeTotals = {
  type: string;
  n: number;
  in_sitemap: number;
  public: number;
  noindex: number;
  drafts: number;
};
/** Totals by type for the whole site (from the same cached rows). */
export async function inventorySummary(db: AdminDb | null) {
  const all = await readSafe(() => rowsFor(need(db)));
  const by = new Map<string, TypeTotals>();
  for (const r of all) {
    const t = by.get(r.type) ?? {
      type: r.type,
      n: 0,
      in_sitemap: 0,
      public: 0,
      noindex: 0,
      drafts: 0,
    };
    t.n++;
    t.in_sitemap += r.in_sitemap;
    t.public += r.public;
    t.noindex += ISSUE_TEST.noindex(r) ? 1 : 0;
    t.drafts += r.has_draft;
    by.set(r.type, t);
  }
  return { total: all.length, types: [...by.values()] };
}

/** All matching rows as CSV (Admin "Export"): the sitemap inventory for a spreadsheet. */
export async function exportInventory(db: AdminDb | null, raw: Record<string, string>) {
  const query = parse(raw);
  const all = await readSafe(() => rowsFor(need(db)));
  const rows = filterInventory(all, query).slice(0, EXPORT_LIMIT);
  const head = [
    "url",
    "type",
    "title",
    "status",
    "http",
    "indexing",
    "in_sitemap",
    "updated_at",
    "has_draft",
    "issue",
  ];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    // CSV-injection safe: a cell starting with = + - @ is prefixed with '
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [head.join(",")];
  for (const r of rows)
    lines.push(
      [
        `${SITE}${r.path}`,
        r.type,
        r.title,
        r.status,
        r.http,
        r.indexing,
        r.in_sitemap ? "yes" : "no",
        r.updated_at,
        r.has_draft ? "yes" : "no",
        r.url_issue,
      ]
        .map(esc)
        .join(","),
    );
  return lines.join("\n") + "\n";
}
