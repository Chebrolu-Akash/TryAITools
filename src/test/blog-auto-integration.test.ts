// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON responses and rows in tests */
// Blog automation wired into the Admin: API security, the owner's review workflow end to end (generate, approve,
// edit, re-check, schedule, scheduled publish, reject, delete, regenerate, rename), the separate blog freshness key,
// structured data for the Editorial Team, and the migration's rollback. Gemini and the web are mocked.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminApi } from "@/lib/admin/api";
import type { JwksProvider } from "@/lib/admin/jwt";
import { createGemini } from "@/lib/blog-auto/gemini";
import { publishDue } from "@/lib/blog-auto/review";
import { detailHead } from "@/lib/content/seo";
import { classify, decide, type Freshness } from "@/static/freshness";
import {
  goodClaims,
  goodEnv,
  makeKey,
  signJwt,
  staticJwks,
  type TestKey,
} from "./helpers/access-jwt";
import { mockWeb, one, rows, seed, type Mock } from "./helpers/blog-auto-fixtures";
import { createTestDb, type TestDb } from "./helpers/sqlite-d1";

const NOW_S = 1_800_000_000;
const ORIGIN = "https://admin.test";

describe("blog automation in the Admin", () => {
  let key!: TestKey;
  beforeAll(async () => {
    key = await makeKey("k1");
  });
  let db: TestDb;
  let jwks!: JwksProvider;
  let token = "";
  let web: Mock;
  let clock = "2026-12-02T05:00:00.000Z";
  beforeEach(async () => {
    db = seed();
    jwks = staticJwks(key);
    token = await signJwt(key, goodClaims(NOW_S));
    web = mockWeb();
    clock = "2026-12-02T05:00:00.000Z";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  let tick = 0;
  const call = async (
    method: string,
    path: string,
    o: { body?: unknown; token?: string | null; csrf?: boolean } = {},
  ) => {
    const headers: Record<string, string> = {};
    const t = o.token === undefined ? token : o.token;
    if (t) headers["cf-access-jwt-assertion"] = t;
    if (method !== "GET" && o.csrf !== false)
      Object.assign(headers, {
        "x-requested-with": "tryaitools-admin",
        origin: ORIGIN,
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
        // A unique, increasing timestamp per request (the real clock is not used).
        now: () => clock.replace(/\.\d{3}Z$/, `.${String(++tick % 1000).padStart(3, "0")}Z`),
        auth: { jwks, nowSeconds: NOW_S },
        blogGemini: async () =>
          createGemini({ apiKey: "test", fetch: web.fetch, sleep: async () => {} }),
        blogFetch: web.fetch,
      },
    );
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const version = (k: string) => one(db, `SELECT value FROM meta WHERE key = '${k}'`)?.value;
  const generate = async () => {
    const r = await call("POST", "blog-automation/generate", { body: {} });
    expect(r.status).toBe(200);
    expect(r.json.report.status).toBe("draft_created");
    return one(db, "SELECT slug FROM blog_posts WHERE origin = 'auto'").slug as string;
  };
  const get = async (slug: string) => (await call("GET", `blog/${slug}`)).json.post;

  it("requires Access, the owner allow-list and the CSRF header; nothing changes on refusal", async () => {
    expect((await call("GET", "blog-automation", { token: null })).status).toBe(401);
    const stranger = await signJwt(key, goodClaims(NOW_S, { email: "someone@else.test" }));
    for (const [m, p, body] of [
      ["GET", "blog-automation", undefined],
      ["POST", "blog-automation/enable", {}],
      ["POST", "blog-automation/stop", { reason: "x" }],
      ["POST", "blog-automation/generate", {}],
      ["PUT", "blog-automation/settings", { days: [1] }],
    ] as const) {
      expect((await call(m, p, { token: stranger, ...(body ? { body } : {}) })).status).toBe(403);
      if (m !== "GET") expect((await call(m, p, { body, csrf: false })).status).toBe(403);
    }
    expect(
      JSON.parse(one(db, "SELECT value FROM site_settings WHERE key = 'blog_automation'").value),
    ).toEqual({ enabled: false });
    expect(one(db, "SELECT count(*) AS n FROM audit_events").n).toBe(0);
    expect(one(db, "SELECT count(*) AS n FROM blog_runs").n).toBe(0);
    expect(web.calls).toHaveLength(0);
  });

  it("status, settings, enable, disable and the emergency stop work through the API", async () => {
    expect((await call("GET", "blog-automation")).json).toMatchObject({
      state: "off",
      next_run: null,
    });
    expect(
      (
        await call("PUT", "blog-automation/settings", {
          body: { days: [1, 3, 5], times: ["10:00"], mode: "auto" },
        })
      ).status,
    ).toBe(422);
    expect((await call("POST", "blog-automation/enable", { body: {} })).status).toBe(200);
    expect((await call("GET", "blog-automation")).json.state).toBe("on");
    expect(
      (await call("POST", "blog-automation/stop", { body: { reason: "testing" } })).status,
    ).toBe(200);
    const blocked = await call("POST", "blog-automation/generate", { body: {} });
    expect(blocked.status).toBe(409);
    expect(blocked.json.report.reason).toMatch(/emergency stop/);
    expect((await call("GET", "blog-automation/runs")).json.runs).toEqual([]);
  });

  it("review workflow: an automated draft is published only after approval of exactly its current text", async () => {
    const slug = await generate();
    const content0 = version("content_version");
    let post = await get(slug);
    expect(post).toMatchObject({ origin: "auto", status: "draft", review_state: "pending_review" });
    expect(post.sources).toHaveLength(3);
    expect(post.quality.passed).toBe(true);

    // Publishing before approval is refused.
    const early = await call("POST", `blog/${slug}/action`, {
      body: { action: "publish", updated_at: post.updated_at },
    });
    expect(early.status).toBe(409);
    expect(early.json.error.message).toMatch(/approve/i);

    // Approve.
    post = (
      await call("POST", `blog/${slug}/review`, {
        body: { action: "approve", updated_at: post.updated_at },
      })
    ).json.post;
    expect(post.review_state).toBe("approved");

    // An edit voids the approval; approval needs the checks to run again on the new text.
    const edited = await call("PUT", `blog/${slug}`, {
      body: {
        updated_at: post.updated_at,
        title: post.title,
        excerpt: post.excerpt,
        body_md: `${post.body_md}\n\nA short editorial note on picking one tool first and reviewing it after a month.`,
        author_name: post.author_name,
        tags: post.tags,
        seo_title: post.seo_title,
        seo_description: post.seo_description,
        canonical_url: post.canonical_url,
        cover_image_id: null,
        cover_alt: null,
        category: post.category,
        main_keyword: post.main_keyword,
        search_intent: post.search_intent,
      },
    });
    expect(edited.status).toBe(200);
    post = edited.json.post;
    expect(post.review_state).toBe("pending_review");
    const stale = await call("POST", `blog/${slug}/review`, {
      body: { action: "approve", updated_at: post.updated_at },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.error.message).toMatch(/changed since the quality checks/);
    const rechecked = await call("POST", `blog/${slug}/review`, {
      body: { action: "recheck", updated_at: post.updated_at },
    });
    expect(rechecked.status).toBe(200);
    expect(rechecked.json.quality.passed).toBe(true);
    post = rechecked.json.post;
    post = (
      await call("POST", `blog/${slug}/review`, {
        body: { action: "approve", updated_at: post.updated_at },
      })
    ).json.post;

    // Schedule, then the cron tick publishes it when due (and not before).
    const sched = await call("POST", `blog/${slug}/review`, {
      body: {
        action: "schedule",
        updated_at: post.updated_at,
        scheduled_for: "2026-12-03T04:30:00.000Z",
      },
    });
    expect(sched.status).toBe(200);
    expect(await publishDue(db, "2026-12-02T23:00:00.000Z")).toEqual([]);
    expect(await publishDue(db, "2026-12-03T04:31:00.000Z")).toEqual([slug]);
    expect(one(db, `SELECT status, scheduled_for FROM blog_posts WHERE slug = '${slug}'`)).toEqual({
      status: "published",
      scheduled_for: null,
    });
    expect(one(db, "SELECT state FROM blog_topics").state).toBe("published");
    // Blog writes move the blog's own freshness key, never content_version (other sections stay static).
    expect(version("content_version")).toBe(content0);
    expect(version("blog_version")).not.toBe("initial");
    expect(rows(db, "SELECT action FROM audit_events ORDER BY id").map((r) => r.action)).toEqual([
      "post.auto_generate",
      "post.approve",
      "post.update",
      "post.recheck",
      "post.approve",
      "post.schedule",
      "post.publish",
    ]);
  });

  it("reject and delete keep the topic blocked; rename resets approval; regenerate rewrites the same draft", async () => {
    let slug = await generate();
    let post = await get(slug);
    // Rename (never-published draft): slug and canonical follow; approval must be redone.
    post = (
      await call("POST", `blog/${slug}/review`, {
        body: { action: "approve", updated_at: post.updated_at },
      })
    ).json.post;
    const renamed = await call("POST", `blog/${slug}/review`, {
      body: { action: "rename", updated_at: post.updated_at, slug: "ai-writing-assistants-guide" },
    });
    expect(renamed.status).toBe(200);
    slug = "ai-writing-assistants-guide";
    post = renamed.json.post;
    expect(post).toMatchObject({
      slug,
      canonical_url: `https://tryaitools.io/blog/${slug}`,
      review_state: "pending_review",
    });
    // Regenerate: same post and slug, a new run, sources fetched again.
    const before = post.run_id;
    const regen = await call("POST", `blog/${slug}/review`, {
      body: { action: "regenerate", updated_at: post.updated_at },
    });
    expect(regen.status).toBe(200);
    expect(regen.json.report.status).toBe("draft_created");
    post = regen.json.post;
    expect(post.slug).toBe(slug);
    expect(post.run_id).not.toBe(before);
    expect(one(db, "SELECT count(*) AS n FROM blog_posts").n).toBe(1);
    expect(one(db, "SELECT count(*) AS n FROM blog_sources").n).toBe(3);
    // Reject: archived, topic tombstoned as rejected.
    const rej = await call("POST", `blog/${slug}/review`, {
      body: { action: "reject", updated_at: post.updated_at, reason: "Too generic" },
    });
    expect(rej.status).toBe(200);
    expect(rej.json.post).toMatchObject({ status: "archived", review_state: "rejected" });
    expect(one(db, "SELECT state FROM blog_topics").state).toBe("rejected");
    // Delete: the post goes, the topic stays blocked.
    const del = await call("DELETE", `blog/${slug}`, {
      body: { updated_at: rej.json.post.updated_at, confirm: slug },
    });
    expect(del.status).toBe(200);
    expect(one(db, "SELECT count(*) AS n FROM blog_posts").n).toBe(0);
    expect(one(db, "SELECT state FROM blog_topics").state).toBe("deleted");
    clock = "2026-12-03T05:00:00.000Z";
    const again = await call("POST", "blog-automation/generate", { body: {} });
    expect(again.json.report.status).toBe("skipped");
    expect(one(db, "SELECT count(*) AS n FROM blog_posts").n).toBe(0);
  });

  it("review actions refuse manual posts, stale writes and invalid schedules", async () => {
    db.raw.exec(
      "INSERT INTO blog_posts (id,slug,title,updated_at) VALUES ('m1','manual-post','Manual','2026-01-01T00:00:00Z')",
    );
    expect(
      (
        await call("POST", "blog/manual-post/review", {
          body: { action: "approve", updated_at: "2026-01-01T00:00:00Z" },
        })
      ).status,
    ).toBe(409);
    const slug = await generate();
    const post = await get(slug);
    expect(
      (
        await call("POST", `blog/${slug}/review`, {
          body: { action: "approve", updated_at: "2020-01-01T00:00:00Z" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("POST", `blog/${slug}/review`, {
          body: {
            action: "schedule",
            updated_at: post.updated_at,
            scheduled_for: "2026-12-03T04:30:00.000Z",
          },
        })
      ).json.error.code,
    ).toBe("not_approved");
    expect(
      (
        await call("POST", `blog/${slug}/review`, {
          body: { action: "delete-everything", updated_at: post.updated_at },
        })
      ).status,
    ).toBe(422);
  });
});

describe("blog freshness key", () => {
  const f = (o: Partial<Freshness>): Freshness => ({
    version: "v",
    unchanged: true,
    contentUnchanged: true,
    newsUnchanged: true,
    blogUnchanged: true,
    hiddenTools: new Set(),
    changedTools: new Set(),
    hiddenCategories: new Set(),
    changedCategories: new Set(),
    affected: new Set(),
    ...o,
  });
  const page = (p: string) =>
    classify(p) as Exclude<
      ReturnType<typeof classify>,
      { kind: "pass" | "legacy-tool" | "legacy-category" }
    >;
  it("a blog change re-renders only the blog; a content change no longer re-renders the blog", () => {
    expect(decide(page("/blog/x"), f({ blogUnchanged: false }))).toBe("dynamic");
    expect(decide(page("/blog"), f({ blogUnchanged: false }))).toBe("dynamic");
    expect(decide(page("/gadgets/x"), f({ blogUnchanged: false }))).toBe("static");
    expect(decide(page("/learn/courses"), f({ blogUnchanged: false }))).toBe("static");
    expect(decide(page("/blog/x"), f({ contentUnchanged: false }))).toBe("static");
    expect(decide(page("/gadgets"), f({ contentUnchanged: false }))).toBe("dynamic");
    // A build made before the blog had its own key never serves the blog statically.
    const { blogUnchanged: _omit, ...preBlogBuild } = f({});
    void _omit;
    expect(decide(page("/blog/x"), preBlogBuild)).toBe("dynamic");
  });
});

describe("structured data", () => {
  const author = (name: string | null) => {
    const head = detailHead({
      path: "/blog/x",
      section: { label: "Blog", path: "/blog" },
      title: "T",
      description: "D",
      indexable: true,
      canonical: null,
      image: null,
      article: {
        type: "BlogPosting",
        author: name,
        published: "2026-12-01",
        modified: "2026-12-01",
      },
    } as any) as any;
    const ld = JSON.parse(head.scripts[0].children);
    return (ld["@graph"] ?? [ld]).find((n: any) => n["@type"] === "BlogPosting").author;
  };
  it("the Editorial Team is an Organization; a named person stays a Person", () => {
    expect(author("TryAITools Editorial Team")).toEqual({
      "@type": "Organization",
      name: "TryAITools Editorial Team",
      url: "https://tryaitools.io/",
    });
    expect(author("Jane Doe")).toEqual({ "@type": "Person", name: "Jane Doe" });
    expect(author(null)).toMatchObject({ "@type": "Organization", name: "TryAITools" });
  });
});

describe("migration 0019 rollback", () => {
  it("removes every automation object, keeps posts, and can be applied again", () => {
    const db = createTestDb();
    db.raw.exec("INSERT INTO blog_posts (id,slug,title,origin) VALUES ('p1','kept','Kept','auto')");
    const cols = () =>
      (db.raw.prepare("PRAGMA table_info(blog_posts)").all() as any[]).map((c) => c.name);
    expect(cols()).toContain("review_state");
    db.raw.exec(
      "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)",
    );
    db.raw.exec(
      readFileSync(resolve(process.cwd(), "db/rollback/0019_blog_automation.down.sql"), "utf8"),
    );
    for (const c of [
      "category",
      "origin",
      "review_state",
      "main_keyword",
      "search_intent",
      "topic_key",
      "research",
      "quality",
      "run_id",
      "scheduled_for",
    ])
      expect(cols()).not.toContain(c);
    const tables = (
      db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as any[]
    ).map((t) => t.name);
    for (const t of ["blog_runs", "blog_topics", "blog_sources"]) expect(tables).not.toContain(t);
    expect(db.raw.prepare("SELECT title FROM blog_posts").get()).toEqual({ title: "Kept" });
    expect(
      db.raw.prepare("SELECT count(*) AS n FROM meta WHERE key = 'blog_version'").get(),
    ).toEqual({ n: 0 });
    db.raw.exec(
      readFileSync(resolve(process.cwd(), "migrations/0019_blog_automation.sql"), "utf8"),
    );
    expect(cols()).toContain("review_state");
  });
});
