// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON responses in tests */
// Admin > Pages: the API (auth, drafts, publish, overwrite protection, validation, revert), the public reader, the
// built-in defaults matching the routes, the gate rule for editable pages, and the admin list-state merge rule.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handleAdminApi } from "@/lib/admin/api";
import type { JwksProvider } from "@/lib/admin/jwt";
import { PAGE_DEFAULTS } from "@/lib/pages/defaults";
import { fillTokens, MANAGED_PAGES, pageFieldsSchema } from "@/lib/pages/model";
import { readPublishedPage } from "@/lib/pages/reader";
import { parseMarkdown } from "@/lib/markdown";
import { mergeListParams } from "@/components/admin/list-state";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownView } from "@/components/admin/MarkdownView";
import {
  goodClaims,
  goodEnv,
  makeKey,
  signJwt,
  staticJwks,
  type TestKey,
} from "./helpers/access-jwt";
import { createTestDb, type TestDb } from "./helpers/sqlite-d1";

const NOW = 1_800_000_000;
const ORIGIN = "https://admin.test";
afterEach(() => vi.restoreAllMocks());

describe("Admin > Pages API", () => {
  let key!: TestKey;
  beforeAll(async () => {
    key = await makeKey("k1");
  });
  let db: TestDb;
  let tick = 0;
  let jwks!: JwksProvider;
  let token = "";
  beforeEach(async () => {
    db = createTestDb();
    tick = 0;
    jwks = staticJwks(key);
    token = await signJwt(key, goodClaims(NOW));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const call = async (
    method: string,
    path: string,
    o: { body?: unknown; token?: string | null; csrf?: boolean; origin?: string } = {},
  ) => {
    const headers: Record<string, string> = {};
    const t = o.token === undefined ? token : o.token;
    if (t) headers["cf-access-jwt-assertion"] = t;
    if (method !== "GET" && o.csrf !== false)
      Object.assign(headers, {
        "x-requested-with": "tryaitools-admin",
        origin: o.origin ?? ORIGIN,
        "content-type": "application/json",
      });
    const res = await handleAdminApi(
      new Request(`${ORIGIN}/api/admin/${path}`, {
        method,
        headers,
        ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
      }),
      {
        env: async () => goodEnv,
        db: async () => db,
        now: () => `2026-12-01T10:00:${String(++tick).padStart(2, "0")}.000Z`,
        auth: { jwks, nowSeconds: NOW },
      },
    );
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const fields = (o: Record<string, string> = {}) => ({ ...PAGE_DEFAULTS["/privacy"], ...o });
  const contentVersion = () =>
    db.raw.prepare("SELECT value FROM meta WHERE key = 'content_version'").get()?.value ?? null;

  it("requires Access and the CSRF header like every admin endpoint", async () => {
    expect((await call("GET", "pages", { token: null })).status).toBe(401);
    expect(
      (
        await call("POST", "pages/privacy/draft", {
          body: { updated_at: null, fields: fields() },
          csrf: false,
        })
      ).status,
    ).toBe(403);
    expect(db.raw.prepare("SELECT count(*) n FROM site_pages").get().n).toBe(0);
  });

  it("every write needs the owner allow-list, the CSRF header and a same-site Origin", async () => {
    const stranger = await signJwt(key, goodClaims(NOW, { email: "someone@else.test" }));
    const writes: [string, unknown][] = [
      ["pages/privacy/draft", { updated_at: null, fields: fields() }],
      ["pages/privacy/publish", { updated_at: null, fields: fields() }],
      ["pages/privacy/discard", { updated_at: "x" }],
      ["pages/privacy/revert", { updated_at: "x" }],
    ];
    for (const [path, body] of writes) {
      expect((await call("POST", path, { body, token: null })).status, path).toBe(401);
      expect((await call("POST", path, { body, token: stranger })).status, path).toBe(403);
      expect((await call("POST", path, { body, csrf: false })).status, path).toBe(403);
      expect(
        (await call("POST", path, { body, origin: "https://evil.example" })).status,
        path,
      ).toBe(403);
    }
    expect((await call("GET", "pages", { token: stranger })).status).toBe(403);
    expect(db.raw.prepare("SELECT count(*) n FROM site_pages").get().n).toBe(0);
    expect(
      db.raw.prepare("SELECT count(*) n FROM audit_events WHERE entity_type = 'page'").get().n,
    ).toBe(0);
  });

  it("the page inventory opens the five editable pages in the Pages editor; generated pages are not editable", async () => {
    const r = await call("GET", "pages/inventory?type=static");
    expect(r.status).toBe(200);
    const items = r.json.items as any[];
    expect(items.filter((i) => i.admin_view === "pages").map((i) => i.admin_slug)).toEqual(
      expect.arrayContaining(MANAGED_PAGES.map((p) => p.key)),
    );
    // Home, AI Tools and Categories are listed but have no editor of their own
    expect(
      items.filter((i) => ["/", "/tools", "/categories"].includes(i.path)).map((i) => i.admin_view),
    ).toEqual([null, null, null]);
    expect((await call("GET", "pages/home")).status).toBe(404); // generated pages cannot be edited
    expect((await call("GET", "pages/contact")).status).toBe(404); // no new URLs
  });

  it("draft → publish → edit draft → discard → revert, with overwrite protection and the live version", async () => {
    const get = async () => (await call("GET", "pages/privacy")).json.page;
    let p = await get();
    expect(p.status).toBe("built_in");
    expect(p.builtin.title).toBe("Privacy Policy");
    expect(p.updated_at).toBeNull();
    const v0 = contentVersion();

    // a draft is saved but not live, and does not touch the content version
    let r = await call("POST", "pages/privacy/draft", {
      body: { updated_at: null, fields: fields({ title: "Privacy (draft)" }) },
    });
    expect(r.status).toBe(200);
    expect(r.json.page.status).toBe("draft");
    expect(await readPublishedPage(db, "/privacy")).toBeNull();
    expect(contentVersion()).toBe(v0);

    // a second editor still holding the old (empty) version cannot overwrite it
    r = await call("POST", "pages/privacy/draft", { body: { updated_at: null, fields: fields() } });
    expect(r.status).toBe(409);

    // publish with the current version: live, content version bumped, audited
    p = await get();
    r = await call("POST", "pages/privacy/publish", {
      body: { updated_at: p.updated_at, fields: fields({ title: "Privacy notice" }) },
    });
    expect(r.status).toBe(200);
    expect(r.json.page.status).toBe("published");
    expect(r.json.page.draft).toBeNull();
    const live = await readPublishedPage(db, "/privacy");
    expect(live?.title).toBe("Privacy notice");
    expect(live?.publishedAt).toBeTruthy();
    // the site is static: publishing never bumps the content version (that would make the content sections render live)
    expect(contentVersion()).toBe(v0);
    expect(
      db.raw
        .prepare(
          "SELECT count(*) n FROM audit_events WHERE action = 'page.publish' AND entity_id = '/privacy'",
        )
        .get().n,
    ).toBe(1);

    // a stale publish is refused and changes nothing
    r = await call("POST", "pages/privacy/publish", {
      body: { updated_at: p.updated_at, fields: fields({ title: "Overwrite" }) },
    });
    expect(r.status).toBe(409);
    expect((await readPublishedPage(db, "/privacy"))?.title).toBe("Privacy notice");
    expect(contentVersion()).toBe(v0); // a refused write changes nothing at all

    // a new draft leaves the live page alone; discarding it keeps the published version
    p = await get();
    r = await call("POST", "pages/privacy/draft", {
      body: { updated_at: p.updated_at, fields: fields({ title: "Next version" }) },
    });
    expect(r.json.page.status).toBe("published_with_draft");
    expect((await readPublishedPage(db, "/privacy"))?.title).toBe("Privacy notice");
    r = await call("POST", "pages/privacy/discard", {
      body: { updated_at: r.json.page.updated_at },
    });
    expect(r.json.page.status).toBe("published");

    // revert: back to the built-in page
    const v1 = contentVersion();
    r = await call("POST", "pages/privacy/revert", {
      body: { updated_at: r.json.page.updated_at },
    });
    expect(r.status).toBe(200);
    expect(r.json.page.status).toBe("built_in");
    expect(await readPublishedPage(db, "/privacy")).toBeNull();
    expect(contentVersion()).toBe(v1);
    expect(contentVersion()).toBe(v0); // no write in this whole flow (including the refused ones) touched it

    // one audit row per successful write, none for the refused ones
    const audit = db.raw
      .prepare(
        "SELECT action, actor_email FROM audit_events WHERE entity_type = 'page' AND entity_id = '/privacy' ORDER BY id",
      )
      .all();
    expect(audit.map((a: any) => a.action)).toEqual([
      "page.draft",
      "page.publish",
      "page.draft",
      "page.discard_draft",
      "page.revert",
    ]);
    expect(new Set(audit.map((a: any) => a.actor_email))).toEqual(new Set(["owner@example.test"]));
  });

  it("validates required fields, lengths and the canonical URL on the server", async () => {
    const bad = async (o: Record<string, string>) =>
      call("POST", "pages/terms/publish", { body: { updated_at: null, fields: fields(o) } });
    let r = await bad({ title: "  " });
    expect(r.status).toBe(422);
    expect(r.json.error.fields).toHaveProperty("fields.title");
    r = await bad({ seo_description: "Too short" });
    expect(r.status).toBe(422);
    r = await bad({ body: "" });
    expect(r.status).toBe(422);
    r = await bad({ canonical: "https://evil.example.com/terms" });
    expect(r.status).toBe(422);
    r = await bad({ canonical: "https://tryaitools.io/terms" });
    expect(r.status).toBe(200);
    expect(db.raw.prepare("SELECT count(*) n FROM site_pages").get().n).toBe(1);
  });

  it("the public reader shows the built-in page when the table is missing (database without migration 0012)", async () => {
    db.raw.exec("DROP TABLE site_pages");
    expect(await readPublishedPage(db, "/about")).toBeNull();
    expect(await readPublishedPage(db, "/not-a-page")).toBeNull();
    const r = await call("POST", "pages/about/draft", {
      body: { updated_at: null, fields: PAGE_DEFAULTS["/about"] },
    });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe("pages_not_migrated");
  });
});

describe("built-in defaults and the gate", () => {
  it("each default passes validation and matches its route's built-in title and SEO tags", () => {
    for (const p of MANAGED_PAGES) {
      const d = PAGE_DEFAULTS[p.path];
      expect(pageFieldsSchema.safeParse(d).success, p.path).toBe(true);
      const route = readFileSync(resolve(process.cwd(), `src/routes${p.path}.tsx`), "utf8").replace(
        /\s+/g,
        " ",
      );
      expect(route, p.path).toContain(JSON.stringify(d.seo_title));
      expect(route, p.path).toContain(JSON.stringify(d.seo_description));
      expect(route, p.path).toContain(d.title.replace(/'/g, "&apos;"));
      // same section structure: every <h2> of the built-in page is a level-2 heading in the editable text
      const h2 = parseMarkdown(d.body).filter((b) => b.t === "h" && b.level === 2).length;
      expect(h2, p.path).toBe((route.match(/<h2>/g) ?? []).length);
    }
  });

  it("each route's built-in text is exactly its editable default (no drift between the two copies)", () => {
    // Both sides become plain text the same way: tags -> space, entities decoded, whitespace collapsed.
    const plain = (html: string) =>
      html
        .replace(/<[^>]+>/g, " ")
        .replace(/&(apos|#x27|#39);/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
    for (const p of MANAGED_PAGES) {
      const d = PAGE_DEFAULTS[p.path];
      const src = readFileSync(resolve(process.cwd(), `src/routes${p.path}.tsx`), "utf8");
      // the built-in body: LegalPage's children, or the About article
      const open = p.layout === "about" ? src.indexOf("<article") : src.indexOf("<LegalPage");
      const start = src.indexOf(">", open) + 1;
      const end = src.indexOf(p.layout === "about" ? "</article>" : "</LegalPage>", start);
      const jsx = src
        .slice(start, end)
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, "") // JSX comments
        .replace(/\{\s*"([^"]*)"\s*\}/g, (_m, s: string) => s) // {"text"} and {" "}
        .replace(/\{categories\.length\}/g, "{{categories}}");
      // no JSX expression left that this comparison does not understand (the {{categories}} token is expected)
      expect(jsx.replace(/\{\{categories\}\}/g, ""), p.path).not.toMatch(/[{}]/);
      const md = renderToStaticMarkup(
        createElement(MarkdownView, { source: d.body, editorial: true }),
      );
      expect(plain(md), p.path).toBe(plain(jsx));
      // the intro too
      const intro =
        p.layout === "about"
          ? /<p className="mt-5[^>]*>([\s\S]*?)<\/p>/.exec(src)![1]!
          : /intro="([^"]*)"/.exec(src)![1]!;
      expect(d.intro, p.path).toBe(plain(intro));
    }
  });

  it("the managed pages, migration 0012's CHECK list and the pre-rendered fixed pages agree", () => {
    const sql = readFileSync(resolve(process.cwd(), "migrations/0012_site_pages.sql"), "utf8");
    const check = /path IN (([^)]*))/
      .exec(sql)![1]!
      .match(/'[^']+'/g)!
      .map((s) => s.slice(1, -1));
    expect(check).toEqual(MANAGED_PAGES.map((p) => p.path));
    const prerender = readFileSync(resolve(process.cwd(), "scripts/static/prerender.mjs"), "utf8");
    for (const p of MANAGED_PAGES) expect(prerender, p.path).toContain(`"${p.path}"`);
  });

  it("page bodies cannot inject HTML or script URLs", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownView, {
        source: [
          "<script>alert(1)</script>",
          '<img src=x onerror="alert(1)">',
          "[click](javascript:alert(1)) [data](data:text/html,hi) [ok](/about)",
          "# <b>bold?</b>",
        ].join(String.fromCharCode(10, 10)), // blank line between blocks
        editorial: true,
      }),
    );
    expect(html).not.toMatch(/<script|<img|<b>|href="(javascript|data):/i); // tags stay escaped text; unsafe links are dropped
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="/about"');
  });

  it("fills the live counts into {{tools}} and {{categories}}", () => {
    expect(
      fillTokens("{{tools}} tools in {{ categories }} categories", { tools: 1536, categories: 15 }),
    ).toBe("1,536 tools in 15 categories");
  });
});

describe("admin list state", () => {
  it("a filter change resets the page, an explicit page is kept, empty values are removed", () => {
    expect(mergeListParams({ q: "seo", page: "3" }, { status: "published" })).toEqual({
      q: "seo",
      status: "published",
    });
    expect(mergeListParams({ q: "seo" }, { page: "2" })).toEqual({ q: "seo", page: "2" });
    expect(mergeListParams({ q: "seo", status: "draft" }, { q: "" })).toEqual({ status: "draft" });
    // other URL keys (view, slug) pass through untouched
    expect(mergeListParams({ view: "tools", q: "a" } as any, { q: "ab" })).toEqual({
      view: "tools",
      q: "ab",
    });
  });
});
