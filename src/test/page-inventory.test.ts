// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed rows in tests */
// Admin > Pages inventory (src/lib/admin/inventory.ts): every page type, sitemap parity with the real sitemap builder,
// no duplicate URLs, search/filters/pagination, management links, the version-keyed cache (D1 statements per request),
// scale, CSV export and access control.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminApi } from "@/lib/admin/api";
import type { JwksProvider } from "@/lib/admin/jwt";
import {
  clearInventoryCache,
  filterInventory,
  INVENTORY_SQL,
  listInventory,
  loadInventory,
  PAGE_SIZE,
} from "@/lib/admin/inventory";
import { sitemapFromDb } from "@/static/sitemap";
import {
  goodClaims,
  goodEnv,
  makeKey,
  signJwt,
  staticJwks,
  type TestKey,
} from "./helpers/access-jwt";
import { createTestDb, type TestDb } from "./helpers/sqlite-d1";

const T = "2026-11-01T00:00:00.000Z";
const SEED = [
  // categories: published, published+noindex, archived (with subcategories)
  `INSERT INTO categories (id,slug,name,subcategories,sort_order,status,indexing) VALUES
     ('c1','ai-writing-tools','AI Writing Tools','["Copywriting","SEO & Blogging"]',1,'published','index'),
     ('c2','ai-seo-tools','AI SEO Tools','["Keyword Research"]',2,'published','noindex'),
     ('c3','old-cat','Old Category','["Gone Sub"]',3,'archived','index')`,
  // tools: indexed, published noindex, needs review, in archived category, draft, archived copy with a redirect,
  // missing official URL, dead URL, review draft waiting
  `INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,url_status,review_status,updated_at) VALUES
     ('t1','writer-one','Writer One','https://w1.example','c1','published','index',0,'ok','reviewed','${T}'),
     ('t2','writer-two','Writer Two','https://w2.example','c1','published','noindex',0,'ok','unreviewed','${T}'),
     ('t3','flagged-tool','Flagged Tool','https://f.example','c1','published','index',1,'ok','unreviewed','${T}'),
     ('t4','orphan-tool','Orphan Tool','https://o.example','c3','published','index',0,'ok','unreviewed','${T}'),
     ('t5','draft-tool','Draft Tool','https://d.example','c1','draft','noindex',0,'ok','unreviewed','${T}'),
     ('t6','writer-one-pro','Writer One Pro','https://w1.example','c1','archived','noindex',0,'ok','unreviewed','${T}'),
     ('t7','no-url-tool','No Url Tool','','c2','published','noindex',0,NULL,'unreviewed','${T}'),
     ('t8','dead-link-tool','Dead Link Tool','https://dead.example','c1','published','index',0,'dead','reviewed','${T}'),
     ('t9','drafted-tool','Drafted Tool','https://dr.example','c1','published','noindex',0,'ok','draft_ready','${T}')`,
  // redirects: a merged copy (its own archived row) and a renamed tool's old slug; one pointing at a hidden tool
  `INSERT INTO tool_redirects (old_slug,tool_id,created_at) VALUES
     ('writer-one-pro','t1','${T}'), ('writer-1','t1','${T}'), ('old-draft-name','t5','${T}')`,
  // content sections
  `INSERT INTO courses (id,slug,kind,title,status,indexing,updated_at,published_at) VALUES
     ('k1','prompt-course','course','Prompt Course','published','index','${T}','${T}'),
     ('k2','ai-book','book','AI Book','published','noindex','${T}','${T}'),
     ('k3','draft-course','course','Draft Course','draft','index','${T}',NULL)`,
  `INSERT INTO tutorials (id,slug,title,status,indexing,updated_at,published_at) VALUES
     ('u1','first-tutorial','First Tutorial','published','index','${T}','${T}')`,
  `INSERT INTO gadgets (id,slug,title,status,indexing,updated_at,published_at) VALUES
     ('g1','smart-glasses','Smart Glasses','published','index','${T}','${T}')`,
  `INSERT INTO blog_posts (id,slug,title,status,canonical_url,updated_at,published_at) VALUES
     ('b1','hello-world','Hello World','published',NULL,'${T}','${T}'),
     ('b2','republished','Republished Post','published','https://elsewhere.example/post','${T}','${T}')`,
  `INSERT INTO news_sources (id,name,feed_url,site_url) VALUES (1,'Lab','https://lab.example/feed','https://lab.example')`,
  `INSERT INTO news_articles (id,slug,source_id,source_name,canonical_url,title_key,original_title,title,summary,card_description,category,status,collected_at,published_at,updated_at) VALUES
     (1,'model-x-released',1,'Lab','https://lab.example/x','model x','Model X','Model X released','Summary.','Card.','model-releases','published','${T}','${T}','${T}'),
     (3,'long-headline',1,'Lab','https://lab.example/z','z','Z','Breakthrough Listen and SETI Institute Deploy Agentic AI at Allen Telescope Array','S.','C.','company-news','published','${T}','${T}','${T}'),
     (2,NULL,1,'Lab','https://lab.example/y','y','Skipped Y',NULL,NULL,NULL,'research','skipped','${T}',NULL,'${T}')`,
  `INSERT INTO site_pages (path,published,draft,published_at,updated_at,updated_by) VALUES
     ('/privacy',NULL,'{"title":"x"}',NULL,'${T}','owner@example.test')`,
];

/** A D1 shim over the test database that counts statements (D1 requests). */
const counting = (db: TestDb) => {
  const c = { statements: 0 };
  const wrapped: any = {
    ...db,
    prepare: (sql: string) => {
      const s = db.prepare(sql);
      const wrap = (x: any): any => ({
        bind: (...p: unknown[]) => wrap(x.bind(...p)),
        all: async () => (c.statements++, x.all()),
        first: async () => (c.statements++, x.first()),
        run: async () => (c.statements++, x.run()),
      });
      return wrap(s);
    },
  };
  return { db: wrapped, c };
};

describe("page inventory", () => {
  let db: TestDb;
  beforeEach(() => {
    db = createTestDb({ seed: SEED });
    clearInventoryCache();
  });

  it("lists every page type once, and 'in sitemap' is exactly what the sitemap builder lists", async () => {
    const rows = await loadInventory(db);
    const paths = rows.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length); // no duplicate URLs
    const sitemap = (await sitemapFromDb(db)).map((e) => e.path).sort();
    expect(
      rows
        .filter((r) => r.in_sitemap)
        .map((r) => r.path)
        .sort(),
    ).toEqual(sitemap);
    // every sitemap URL is in the inventory, and every type is represented
    for (const p of sitemap) expect(paths, p).toContain(p);
    expect(new Set(rows.map((r) => r.type))).toEqual(
      new Set([
        "static",
        "section",
        "news_category",
        "tool",
        "category",
        "subcategory",
        "course",
        "book",
        "tutorial",
        "gadget",
        "blog",
        "news",
        "redirect",
      ]),
    );
  });

  it("knows each URL's behaviour, indexing and issues", async () => {
    const rows = await loadInventory(db);
    const at = (p: string) => rows.find((r) => r.path === p)!;
    expect(at("/ai-writing-tools/other/writer-one")).toMatchObject({
      http: 200,
      indexing: "index",
      in_sitemap: 1,
    });
    expect(at("/ai-writing-tools/other/writer-two")).toMatchObject({
      http: 200,
      indexing: "noindex",
      in_sitemap: 0,
    });
    expect(at("/ai-writing-tools/other/flagged-tool")).toMatchObject({
      http: 404,
      public: 0,
      status: "published",
    });
    expect(at("/old-cat/other/orphan-tool")).toMatchObject({ http: 404, public: 0 }); // category archived
    expect(at("/ai-writing-tools/other/writer-one-pro")).toMatchObject({
      http: 301,
      status: "archived",
    }); // merged copy: one row
    expect(at("/tools/writer-1")).toMatchObject({ type: "redirect", http: 301, url_issue: null });
    expect(at("/tools/old-draft-name")).toMatchObject({
      type: "redirect",
      url_issue: "broken_redirect",
    });
    expect(at("/ai-seo-tools/other/no-url-tool").url_issue).toBe("missing");
    expect(at("/ai-writing-tools/other/dead-link-tool").url_issue).toBe("dead");
    expect(at("/ai-writing-tools/other/drafted-tool").has_draft).toBe(1);
    expect(at("/privacy")).toMatchObject({
      type: "static",
      has_draft: 1,
      admin_view: "pages",
      admin_slug: "privacy",
    });
    expect(at("/ai-seo-tools")).toMatchObject({ indexing: "noindex", in_sitemap: 0 });
    // a declared subcategory with no tools has no page yet; one with tools has its own URL, indexable from 3 tools
    expect(at("/ai-writing-tools/seo-and-blogging")).toMatchObject({
      type: "subcategory",
      http: 404,
      in_sitemap: 0,
    });
    expect(at("/ai-writing-tools/other")).toMatchObject({
      type: "subcategory",
      http: 200,
      indexing: "index",
      in_sitemap: 1,
    });
    expect(at("/blog/republished")).toMatchObject({ indexing: "canonical", in_sitemap: 0 });
    expect(at("/learn/books/ai-book")).toMatchObject({ indexing: "noindex", in_sitemap: 0 });
    expect(at("/learn/courses/draft-course")).toMatchObject({ http: 404, in_sitemap: 0 });
    expect(at("/agents")).toMatchObject({ indexing: "noindex", in_sitemap: 0 });
    expect(at("/news/category/research")).toMatchObject({ in_sitemap: 0, indexing: "noindex" }); // only a skipped item
    expect(at("/news/category/model-releases").in_sitemap).toBe(1);
    expect(rows.some((r) => r.path === "/news/null")).toBe(false); // items without a page are not listed
  });

  it("links each page to the Admin section that manages it", async () => {
    const rows = await loadInventory(db);
    const at = (p: string) => rows.find((r) => r.path === p)!;
    expect(at("/ai-writing-tools/other/writer-one")).toMatchObject({
      admin_view: "tools",
      admin_slug: "writer-one",
    });
    expect(at("/ai-writing-tools")).toMatchObject({
      admin_view: "categories",
      admin_q: "ai-writing-tools",
    });
    expect(at("/learn/books/ai-book")).toMatchObject({
      admin_view: "courses",
      admin_slug: "ai-book",
    });
    expect(at("/learn/tutorials/first-tutorial")).toMatchObject({ admin_view: "tutorials" });
    expect(at("/gadgets/smart-glasses")).toMatchObject({
      admin_view: "gadgets",
      admin_slug: "smart-glasses",
    });
    expect(at("/blog/hello-world")).toMatchObject({
      admin_view: "blog",
      admin_slug: "hello-world",
    });
    expect(at("/news/model-x-released")).toMatchObject({
      admin_view: "news",
      admin_q: "Model X released",
    });
    // a long headline opens AI News with its first 40 characters (D1 refuses LIKE patterns of 50+ characters)
    const long = at("/news/long-headline");
    expect(long.admin_q!.length).toBeLessThanOrEqual(40);
    expect(long.title.startsWith(long.admin_q!)).toBe(true);
    expect(at("/about")).toMatchObject({ admin_view: "pages", admin_slug: "about" });
    expect(at("/")).toMatchObject({ admin_view: null }); // generated from the catalogue: nothing to edit here
  });

  it("searches title, slug and URL; filters by type, status, indexing, sitemap and issue; pages", async () => {
    const rows = await loadInventory(db);
    const paths = (q: Record<string, unknown>) =>
      filterInventory(rows, q as any).map((r) => r.path);
    expect(paths({ q: "WRITER ONE" })).toContain("/ai-writing-tools/other/writer-one"); // title, case-insensitive
    expect(paths({ q: "smart-glasses" })).toEqual(["/gadgets/smart-glasses"]); // slug
    expect(paths({ q: "/learn/books" })).toEqual(
      expect.arrayContaining(["/learn/books", "/learn/books/ai-book"]),
    ); // URL
    expect(paths({ type: "tool" }).every((p) => /^(\/[a-z0-9-]+){3}$/.test(p))).toBe(true);
    expect(paths({ type: "agent" })).toEqual(["/agents"]);
    expect(paths({ type: "learning" }).every((p) => p.startsWith("/learn"))).toBe(true);
    expect(paths({ type: "news" })).toEqual(
      expect.arrayContaining(["/news/model-x-released", "/news/category/research"]),
    );
    expect(paths({ status: "draft" })).toEqual(
      expect.arrayContaining(["/ai-writing-tools/other/draft-tool", "/learn/courses/draft-course"]),
    );
    expect(paths({ indexing: "noindex" })).toContain("/ai-writing-tools/other/writer-two");
    expect(paths({ sitemap: "in" }).sort()).toEqual(
      (await sitemapFromDb(db)).map((e) => e.path).sort(),
    );
    // declared subcategories without tools have no page (404) until a tool is placed there
    expect(paths({ issue: "unreachable" }).sort()).toEqual([
      "/ai-seo-tools/keyword-research",
      "/ai-writing-tools/copywriting",
      "/ai-writing-tools/other/flagged-tool",
      "/ai-writing-tools/seo-and-blogging",
      "/old-cat/other/orphan-tool",
    ]);
    expect(paths({ issue: "broken_redirect" })).toEqual(["/tools/old-draft-name"]);
    expect(paths({ issue: "has_draft" }).sort()).toEqual([
      "/ai-writing-tools/other/drafted-tool",
      "/privacy",
    ]);
    expect(paths({ issue: "url_problem" }).sort()).toEqual([
      "/ai-seo-tools/other/no-url-tool",
      "/ai-writing-tools/other/dead-link-tool",
    ]);

    const p1 = await listInventory(db, {});
    expect(p1.items).toHaveLength(Math.min(PAGE_SIZE, p1.total));
    expect(p1.total).toBe(rows.length);
    const p2 = await listInventory(db, { page: "2" });
    expect(p2.items.map((r) => r.path)).toEqual(
      rows.slice(PAGE_SIZE, PAGE_SIZE * 2).map((r) => r.path),
    );
    await expect(listInventory(db, { type: "nope" })).rejects.toMatchObject({ status: 400 });
  });

  it("reads D1 once per data version: later searches, filters and pages cost one small version read", async () => {
    const { db: d, c } = counting(db);
    await listInventory(d, {});
    expect(c.statements).toBe(3); // version + inventory + redirect slugs
    c.statements = 0;
    await listInventory(d, { q: "writer" });
    await listInventory(d, { type: "tool", page: "1" });
    await listInventory(d, { issue: "noindex" });
    expect(c.statements).toBe(3); // one version read each
    // an Admin write bumps the catalogue version: the next request reloads, so statuses are never stale
    db.raw.exec("UPDATE tools SET indexing = 'index' WHERE slug = 'writer-two'");
    db.raw.exec(
      "INSERT INTO meta (key, value, updated_at) VALUES ('catalog_version', 'changed', 'x') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
    c.statements = 0;
    const r = await listInventory(d, { q: "writer-two" });
    expect(c.statements).toBe(3);
    expect(r.items[0]).toMatchObject({ indexing: "index", in_sitemap: 1 });
  });

  it("stays one statement per source table with thousands of pages, and answers quickly", async () => {
    const values = Array.from(
      { length: 5_000 },
      (_, i) =>
        `('x${i}','bulk-tool-${i}','Bulk Tool ${i}','https://b${i}.example','c1','published','${i % 3 ? "noindex" : "index"}',0,'${T}')`,
    );
    for (let i = 0; i < values.length; i += 2500)
      db.raw.exec(
        `INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,updated_at) VALUES ${values.slice(i, i + 2500).join(",")}`,
      );
    const { db: d, c } = counting(db);
    const t0 = performance.now();
    const first = await listInventory(d, {});
    const cold = performance.now() - t0;
    const t1 = performance.now();
    const found = await listInventory(d, { q: "bulk tool 1999", type: "tool" });
    const warm = performance.now() - t1;
    expect(first.total).toBeGreaterThan(5_000);
    expect(first.items).toHaveLength(PAGE_SIZE); // the browser never gets the thousands
    expect(found.items.map((r) => r.slug)).toContain("bulk-tool-1999");
    expect(c.statements).toBe(4); // 3 cold + 1 version read; no per-row queries
    expect(cold).toBeLessThan(3000);
    expect(warm).toBeLessThan(200);
  });

  it("the inventory SQL is one statement D1 accepts (no long compound SELECT)", () => {
    // D1 refuses a compound SELECT with many terms: at every parenthesis depth there is at most one UNION ALL
    const unionsAtDepth = new Map<number, number>();
    let depth = 0;
    for (let i = 0; i < INVENTORY_SQL.length; i++) {
      const ch = INVENTORY_SQL[i];
      if (ch === "(") depth++;
      else if (ch === ")") {
        unionsAtDepth.delete(depth); // a closed subquery is its own compound
        depth--;
      } else if (INVENTORY_SQL.startsWith("UNION ALL", i))
        unionsAtDepth.set(depth, (unionsAtDepth.get(depth) ?? 0) + 1);
      expect(Math.max(0, ...unionsAtDepth.values())).toBeLessThanOrEqual(1);
    }
    expect(INVENTORY_SQL).not.toMatch(/LIKE ?/); // no parameters: search and filters run on the cached rows
  });
});

describe("inventory API: access control and CSV export", () => {
  let key!: TestKey;
  beforeAll(async () => {
    key = await makeKey("k1");
  });
  afterEach(() => vi.restoreAllMocks());
  const NOW = 1_800_000_000;
  const call = async (path: string, token: string | null, db: TestDb) => {
    const headers: Record<string, string> = {};
    if (token) headers["cf-access-jwt-assertion"] = token;
    const res = await handleAdminApi(
      new Request(`https://admin.test/api/admin/${path}`, { headers }),
      {
        env: async () => goodEnv,
        db: async () => db,
        auth: { jwks: staticJwks(key) as JwksProvider, nowSeconds: NOW },
      },
    );
    return { status: res.status, type: res.headers.get("content-type"), text: await res.text() };
  };

  it("needs Access and the owner allow-list for the list, the totals and the export", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = createTestDb({ seed: SEED });
    clearInventoryCache();
    const owner = await signJwt(key, goodClaims(NOW));
    const stranger = await signJwt(key, goodClaims(NOW, { email: "someone@else.test" }));
    for (const p of [
      "pages",
      "pages/inventory",
      "pages/inventory-summary",
      "pages/inventory.csv",
    ]) {
      expect((await call(p, null, db)).status, p).toBe(401);
      expect((await call(p, stranger, db)).status, p).toBe(403);
      expect((await call(p, owner, db)).status, p).toBe(200);
    }
    const list = JSON.parse((await call("pages/inventory?type=tool&q=writer", owner, db)).text);
    expect(list.items.map((r: any) => r.slug)).toEqual(
      expect.arrayContaining(["writer-one", "writer-two"]),
    );
    expect((await call("pages/inventory?status=bogus", owner, db)).status).toBe(400);
  });

  it("exports CSV that is safe to open in a spreadsheet", async () => {
    const db = createTestDb({
      seed: [...SEED, `UPDATE tools SET name = '=HYPERLINK("x")' WHERE slug = 'writer-two'`],
    });
    clearInventoryCache();
    const owner = await signJwt(key, goodClaims(NOW));
    const r = await call("pages/inventory.csv?sitemap=in", owner, db);
    expect(r.type).toContain("text/csv");
    const lines = r.text.trim().split("\n");
    expect(lines[0]).toBe(
      "url,type,title,status,http,indexing,in_sitemap,updated_at,has_draft,issue",
    );
    expect(lines.length - 1).toBe((await sitemapFromDb(db)).length);
    const all = (await call("pages/inventory.csv", owner, db)).text;
    expect(all).toContain(`"'=HYPERLINK(""x"")"`); // formula neutralised and quoted
  });
});
