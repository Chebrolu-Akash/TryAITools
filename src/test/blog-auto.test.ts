// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed rows and JSON in tests */
// Blog automation (src/lib/blog-auto): settings, schedule, duplicate topics, Gemini quota handling, the 13 quality
// gates, and full runs against the real migrations + the draft schema in SQLite. Every Gemini and web call is mocked:
// no real quota is used.
import { beforeEach, describe, expect, it } from "vitest";
import {
  automationStatus,
  disableAutomation,
  emergencyStop,
  enableAutomation,
  getRun,
  updateSettings,
} from "@/lib/blog-auto/admin";
import {
  evidenceIn,
  GATES,
  grade,
  gradeLimit,
  runChecks,
  sentences,
  statedIn,
  titleSubjects,
  type CheckInput,
} from "@/lib/blog-auto/checks";
import {
  createGemini,
  DEFAULT_BLOG_MODEL,
  intervalFor,
  pickModel,
  streams,
  timeoutFor,
} from "@/lib/blog-auto/gemini";
import {
  createResearcher,
  insufficient,
  MAX_HOPS,
  safeTarget,
  titleOf,
} from "@/lib/blog-auto/research";
import { MAX_ATTEMPTS, runBlog } from "@/lib/blog-auto/run";
import { dueSlot, nextRun, pacificDate, zonedToUtc } from "@/lib/blog-auto/schedule";
import {
  AUTO_PUBLISH_ALLOWED,
  DEFAULT_SETTINGS,
  loadSettings,
  settingsSchema,
} from "@/lib/blog-auto/settings";
import { duplicateReason, loadCorpus, topicKey } from "@/lib/blog-auto/topics";
import { assemble, canonicalFor, tidy, type Article } from "@/lib/blog-auto/write";
import {
  deps,
  geminiCalls,
  geminiErr,
  geminiOk,
  GOOD_EDITOR,
  goodArticle,
  mockWeb,
  NOW,
  one,
  PICK,
  prose,
  rows,
  seed,
  setSettings,
  sse,
  sourceText,
  TOOLS,
} from "./helpers/blog-auto-fixtures";
import type { TestDb } from "./helpers/sqlite-d1";

// ------------------------------------------------------------------------------------------- settings
describe("settings", () => {
  it("defaults: OFF, approval only, Mon/Wed/Fri 10:00 IST, 1 per day, 3 per week", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      enabled: false,
      mode: "approval",
      days: [1, 3, 5],
      times: ["10:00"],
      timezone: "Asia/Kolkata",
      max_per_day: 1,
      max_per_week: 3,
      stopped: null,
    });
    expect(AUTO_PUBLISH_ALLOWED).toBe(false);
  });
  it("rejects automatic mode, unknown time zones, off-grid times and out-of-range caps", () => {
    expect(settingsSchema.safeParse({ mode: "auto" }).success).toBe(false);
    expect(settingsSchema.safeParse({ timezone: "Mars/Base" }).success).toBe(false);
    expect(settingsSchema.safeParse({ times: ["10:15"] }).success).toBe(false);
    expect(settingsSchema.safeParse({ max_per_day: 3 }).success).toBe(false);
    expect(settingsSchema.safeParse({ days: [0] }).success).toBe(false);
    expect(settingsSchema.safeParse({ unknown: 1 }).success).toBe(false);
  });
  it("a stored invalid value never switches automation on", async () => {
    const db = seed();
    db.raw.exec(
      `UPDATE site_settings SET value = '{"enabled":true,"mode":"auto"}' WHERE key = 'blog_automation'`,
    );
    expect((await loadSettings(db)).enabled).toBe(false);
    db.raw.exec(`UPDATE site_settings SET value = 'not json' WHERE key = 'blog_automation'`);
    expect((await loadSettings(db)).enabled).toBe(false);
    db.raw.exec("DELETE FROM site_settings WHERE key = 'blog_automation'");
    expect(await loadSettings(db)).toEqual(DEFAULT_SETTINGS);
  });
  it("the draft schema seeds automation OFF", async () => {
    expect((await loadSettings(seed())).enabled).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------- schedule
describe("schedule", () => {
  const s = { ...DEFAULT_SETTINGS, enabled: true };
  it("a slot is due after its local time on a scheduled day, within the late window", () => {
    expect(dueSlot(NOW, s)?.key).toBe("2026-12-02T10:00@Asia/Kolkata");
    expect(dueSlot(new Date("2026-12-02T04:00:00Z"), s)).toBeNull(); // 09:30 IST
    expect(dueSlot(new Date("2026-12-01T05:00:00Z"), s)).toBeNull(); // Tuesday
    expect(dueSlot(new Date("2026-12-02T12:00:00Z"), s)).toBeNull(); // 17:30 IST: more than 6 h late
  });
  it("next run is the next configured local slot, in UTC", () => {
    expect(nextRun(new Date("2026-12-01T05:00:00Z"), s)?.toISOString()).toBe(
      "2026-12-02T04:30:00.000Z",
    );
    expect(nextRun(NOW, s)?.toISOString()).toBe("2026-12-04T04:30:00.000Z"); // Friday
  });
  it("handles daylight saving time zones", () => {
    expect(zonedToUtc("2026-03-08", "10:00", "America/New_York").toISOString()).toBe(
      "2026-03-08T14:00:00.000Z",
    );
    expect(zonedToUtc("2026-03-07", "10:00", "America/New_York").toISOString()).toBe(
      "2026-03-07T15:00:00.000Z",
    );
  });
  it("the quota day follows Pacific time", () => {
    expect(pacificDate(new Date("2026-12-02T07:59:00Z"))).toBe("2026-12-01");
    expect(pacificDate(new Date("2026-12-02T08:01:00Z"))).toBe("2026-12-02");
  });
});

// ------------------------------------------------------------------------------------------- duplicates
describe("duplicate topics", () => {
  let db: TestDb;
  beforeEach(() => {
    db = seed();
  });
  const reason = async (title: string, kw = title) =>
    duplicateReason(title, kw, await loadCorpus(db, NOW));

  for (const state of ["generated", "rejected", "deleted", "published", "needs_research"]) {
    it(`blocks a topic that was ${state} before`, async () => {
      db.raw.exec(
        `INSERT INTO blog_topics VALUES ('${topicKey("ai writing assistants")}','Best AI writing assistants','ai writing assistants','${state}',NULL,NULL,'2026-01-01','2026-01-01')`,
      );
      expect(await reason("Choosing AI writing assistants", "ai writing assistants")).toMatch(
        /same topic key|too similar/,
      );
    });
  }
  it("blocks titles close to an existing post, an earlier run, or recent AI News", async () => {
    db.raw.exec(
      "INSERT INTO blog_posts (id,slug,title) VALUES ('p1','x','Prompt engineering tips for marketing teams')",
    );
    expect(await reason("Prompt engineering tips for marketing teams in 2026")).toMatch(
      /blog post/,
    );
    db.raw.exec(
      "INSERT INTO blog_runs (id,slot_key,trigger,status,started_at,heartbeat_at,topic) VALUES ('r1','s1','cron','skipped','2026-11-30T00:00:00Z','2026-11-30T00:00:00Z','Voice cloning tools for podcasters compared')",
    );
    expect(await reason("Voice cloning tools for podcasters compared")).toMatch(/earlier run/);
    db.raw.exec(
      "INSERT INTO news_sources (id,name,feed_url,site_url) VALUES ('src','Src','https://src.test/feed','https://src.test/')",
    );
    db.raw.exec(
      `INSERT INTO news_articles (id,slug,source_id,source_name,canonical_url,title_key,original_title,title,summary,card_description,category,status,collected_at,published_at)
       VALUES ('n1','gemini-launch','src','Src','https://src.test/a','k','Google launches Gemini Ultra model for developers','Google launches Gemini Ultra model for developers','s','c','model-releases','published','2026-11-30','2026-11-30T00:00:00Z')`,
    );
    expect(await reason("Google launches Gemini Ultra model for developers today")).toMatch(
      /AI News/,
    );
  });
  it("ignores generic words: different tool comparisons are not duplicates of each other", async () => {
    db.raw.exec(
      "INSERT INTO blog_posts (id,slug,title,main_keyword) VALUES ('p1','x','RankMath AI vs Yext vs Google Search Console vs SpyFu: Which Stack Is Right For You?','ai seo tools comparison')",
    );
    expect(
      await reason(
        "DALL-E vs Remini vs Looka vs Playground AI: Compared",
        "ai image tools comparison",
      ),
    ).toBeNull();
    expect(
      await reason(
        "Lumen5 vs Kling AI: Best AI Video Generator Compared",
        "ai video generator comparison",
      ),
    ).toBeNull();
    expect(
      await reason("RankMath vs Yext vs SpyFu compared", "rankmath yext spyfu comparison"),
    ).toMatch(/too similar/);
  });
  it("leaves tool-page and category-page topics to those pages", async () => {
    expect(await reason("Jasper review and pricing")).toMatch(/tool page of Jasper/);
    expect(await reason("Best writing AI tools")).toMatch(/category page \/writing$/);
    expect(await reason("How to choose AI writing assistants for a small team")).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------- Gemini
describe("Gemini free-tier protection", () => {
  const ask = (g: ReturnType<typeof createGemini>) => g.json("sys", "user", {}, (v) => v as object);
  const counting = (responses: (() => Response)[]) => {
    let i = 0;
    const f = (async () =>
      responses[Math.min(i++, responses.length - 1)]!()) as unknown as typeof fetch;
    return { f, count: () => i };
  };
  it("accepts only free-tier Flash and Flash-Lite text models", () => {
    expect(pickModel("gemini-3.8-flash")).toBe("gemini-3.8-flash"); // writer model (owner-approved)
    expect(pickModel("gemini-3-flash-preview")).toBe(DEFAULT_BLOG_MODEL);
    expect(pickModel("gemini-3.8-flash-tts")).toBe(DEFAULT_BLOG_MODEL);
    expect(pickModel("gemini-omni-1.2-flash")).toBe(DEFAULT_BLOG_MODEL);
    expect(pickModel("gemini-2.5-pro")).toBe(DEFAULT_BLOG_MODEL);
    expect(pickModel("gemini-3.1-flash-lite")).toBe("gemini-3.1-flash-lite");
    expect(pickModel(undefined)).toBe(DEFAULT_BLOG_MODEL);
  });
  it("stops on the first 429 and makes no further call", async () => {
    const c = counting([() => geminiErr(429)]);
    const g = createGemini({ apiKey: "k", fetch: c.f, sleep: async () => {} });
    expect(await ask(g)).toMatchObject({ ok: false, kind: "quota", stop: true });
    expect(await ask(g)).toMatchObject({ ok: false, kind: "quota" });
    expect(c.count()).toBe(1);
  });
  it("treats a bad key or model as a configuration stop", async () => {
    const c = counting([() => geminiErr(403, "PERMISSION_DENIED")]);
    const g = createGemini({ apiKey: "k", fetch: c.f, sleep: async () => {} });
    expect(await ask(g)).toMatchObject({ ok: false, kind: "config", stop: true });
  });
  it("retries a 5xx once, then succeeds", async () => {
    const c = counting([() => geminiErr(503, "UNAVAILABLE"), () => geminiOk({ a: 1 })]);
    const g = createGemini({ apiKey: "k", fetch: c.f, sleep: async () => {} });
    expect(await ask(g)).toMatchObject({ ok: true, data: { a: 1 } });
    expect(c.count()).toBe(2);
  });
  it("reports a transient failure after the retry, without stopping", async () => {
    const c = counting([() => geminiErr(500, "INTERNAL")]);
    const g = createGemini({ apiKey: "k", fetch: c.f, sleep: async () => {} });
    expect(await ask(g)).toMatchObject({ ok: false, kind: "transient", stop: false });
    expect(c.count()).toBe(2);
  });
  it("enforces the per-run call cap", async () => {
    const c = counting([() => geminiOk({})]);
    const g = createGemini({ apiKey: "k", fetch: c.f, sleep: async () => {}, maxCalls: 2 });
    await ask(g);
    await ask(g);
    expect(await ask(g)).toMatchObject({ ok: false, kind: "limit", stop: true });
    expect(c.count()).toBe(2);
  });
  it("reports blocked answers and answers that break the schema", async () => {
    const blocked = new Response(
      JSON.stringify({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] }),
    );
    const g = createGemini({
      apiKey: "k",
      fetch: (async () => blocked) as unknown as typeof fetch,
      sleep: async () => {},
    });
    expect(await ask(g)).toMatchObject({ ok: false, kind: "refusal" });
    const g2 = createGemini({
      apiKey: "k",
      fetch: (async () => geminiOk({ x: 1 })) as unknown as typeof fetch,
      sleep: async () => {},
    });
    expect(await g2.json("s", "u", {}, () => null)).toMatchObject({ ok: false, kind: "invalid" });
  });
  it("spaces calls at least minIntervalMs apart", async () => {
    const waits: number[] = [];
    const g = createGemini({
      apiKey: "k",
      fetch: (async () => geminiOk({})) as unknown as typeof fetch,
      sleep: async (ms) => {
        waits.push(ms);
      },
      minIntervalMs: 5_000,
    });
    await ask(g);
    await ask(g);
    expect(waits.length).toBe(1);
    expect(waits[0]).toBeGreaterThan(4_000);
  });
});

// ------------------------------------------------------------------------------------------- quality gates
describe("assembly", () => {
  it("removes inline source markers the model adds, keeps normal brackets and links", () => {
    expect(
      tidy(
        "Timely tracks time [S1]. Ada resolves tickets [S1, S3]; see [the docs](/tools/x) [note].",
      ),
    ).toBe("Timely tracks time. Ada resolves tickets; see [the docs](/tools/x) [note].");
  });
});

describe("the 13 quality gates", () => {
  const sources = TOOLS.map((t, i) => ({
    ref: `S${i + 1}`,
    url: `https://${t.host}/`,
    title: t.name,
    publisher: t.host,
    fetched_at: NOW.toISOString(),
    http_status: 200,
    text: sourceText(t, i),
  }));
  const input = (o: Partial<CheckInput> = {}, a: Article = goodArticle()): CheckInput => {
    const md = o.md ?? assemble(a, sources);
    return {
      article: a,
      md,
      title: a.title,
      slug: a.slug,
      canonical: canonicalFor(a.slug),
      mainKeyword: "ai writing assistants",
      searchIntent: "commercial",
      category: "tool-comparisons",
      sources,
      reachable: Object.fromEntries(sources.map((s) => [s.url, true])),
      publicPaths: new Set([
        "/writing/other/jasper",
        "/writing/other/copy-ai",
        "/writing/other/writer",
        "/writing",
      ]),
      slugTaken: false,
      duplicate: null,
      otherPosts: [],
      recentNews: [],
      editor: GOOD_EDITOR,
      now: NOW.toISOString(),
      ...o,
    };
  };
  const failed = (q: ReturnType<typeof runChecks>) =>
    q.gates.filter((g) => !g.pass).map((g) => g.id);
  const art = (f: (a: Article) => void) => {
    const a = goodArticle();
    f(a);
    return a;
  };

  it("a well-sourced, original article passes all 13", () => {
    const q = runChecks(input());
    expect(q.gates).toHaveLength(13);
    expect(GATES).toHaveLength(13);
    expect(failed(q)).toEqual([]);
    expect(q.passed).toBe(true);
    expect(q.score).toBe(100);
  });
  const cases: [string, string, () => CheckInput][] = [
    ["originality", "a duplicate topic", () => input({ duplicate: "too similar to blog post x" })],
    [
      "originality",
      "wording copied from an earlier post",
      () =>
        input({
          otherPosts: [{ slug: "old", body: assemble(goodArticle(), sources), headings: [] }],
        }),
    ],
    [
      "facts",
      "a quote that is not in its source",
      () =>
        input(
          {},
          art((a) => (a.claims[0]!.quote = "The Pro plan costs nothing at all")),
        ),
    ],
    [
      "facts",
      "a claim citing an unknown source",
      () =>
        input(
          {},
          art((a) => (a.claims[0]!.source = "S9")),
        ),
    ],
    [
      "sources",
      "a source that is no longer reachable",
      () =>
        input({
          reachable: { [sources[0]!.url]: false, [sources[1]!.url]: true, [sources[2]!.url]: true },
        }),
    ],
    ["sources", "too few sources", () => input({ sources: sources.slice(0, 2) })],
    [
      "unsupported",
      "a statistic that is in no source",
      () =>
        input(
          {},
          art((a) => (a.sections[3]!.body += "\n\nAdoption grew by 73% last year.")),
        ),
    ],
    [
      "length",
      "an article that is too short",
      () =>
        input(
          {},
          art((a) => (a.sections = a.sections.slice(0, 1))),
        ),
    ],
    [
      "structure",
      "an H1 in the body",
      () => input({ md: `# Title\n\n${assemble(goodArticle(), sources)}` }),
    ],
    [
      "structure",
      "too few FAQ entries",
      () =>
        input(
          {},
          art((a) => (a.faqs = a.faqs.slice(0, 1))),
        ),
    ],
    [
      "intro_conclusion",
      "an introduction without the main keyword",
      () =>
        input(
          {},
          art((a) => (a.intro = prose(7).sentences(7))),
        ),
    ],
    [
      "links",
      "a link to a page that is not public",
      () =>
        input({
          publicPaths: new Set(["/writing/other/jasper", "/writing/other/copy-ai", "/writing"]),
        }),
    ],
    [
      "seo",
      "an SEO title that is too long",
      () =>
        input(
          {},
          art(
            (a) =>
              (a.seo_title =
                "How to Choose AI Writing Assistants for Small Marketing Teams in Practice"),
          ),
        ),
    ],
    ["seo", "a slug that is already used", () => input({ slugTaken: true })],
    ["seo", "a canonical URL elsewhere", () => input({ canonical: "https://example.com/x" })],
    [
      "repetition",
      "a repeated sentence",
      () =>
        input(
          {},
          art((a) => (a.sections[4]!.body += `\n\n${a.sections[3]!.body.split("\n\n")[0]!}`)),
        ),
    ],
    [
      "copying",
      "a passage copied from a source",
      () =>
        input(
          {},
          art(
            (a) =>
              (a.sections[3]!.body += `\n\n${sourceText(TOOLS[0]!, 0).split(". ").slice(3, 6).join(". ")}.`),
          ),
        ),
    ],
    [
      "useful",
      "an editor usefulness score of 2",
      () => input({ editor: { ...GOOD_EDITOR, usefulness: 2 } }),
    ],
    [
      "category",
      "a category the editor rejects",
      () => input({ editor: { ...GOOD_EDITOR, category_ok: false } }),
    ],
    ["category", "an unknown category", () => input({ category: "recipes" })],
  ];
  for (const [gate, what, make] of cases)
    it(`fails "${gate}" for ${what}`, () => {
      const q = runChecks(make());
      expect(failed(q)).toContain(gate);
      expect(q.passed).toBe(false);
      expect(q.gates.find((g) => g.id === gate)!.details.length).toBeGreaterThan(0);
    });
  it("the editor review can fail a draft but never rescue a failed code check", () => {
    const q = runChecks(
      input(
        {},
        art((a) => (a.claims[1]!.quote = "invented sentence that is nowhere")),
      ),
    );
    expect(failed(q)).toEqual(["facts"]);
    const concerns = runChecks(
      input({ editor: { ...GOOD_EDITOR, accuracy_concerns: ["the 2026 figure looks invented"] } }),
    );
    expect(failed(concerns)).toEqual(["facts"]);
  });
  it("without an editor review the judgement gates fail", () => {
    expect(failed(runChecks(input({ editor: null })))).toEqual([
      "originality",
      "facts",
      "intro_conclusion",
      "useful",
      "category",
    ]);
  });
});

// ------------------------------------------------------------------------------------------- runs
describe("runs", () => {
  let db: TestDb;
  beforeEach(() => {
    db = seed();
    setSettings(db, { enabled: true });
  });

  it("a scheduled run creates one draft for review, with sources and audit trail, and never publishes", async () => {
    const m = mockWeb();
    const r = await runBlog(deps(db, m));
    expect(r).toMatchObject({ status: "draft_created" });
    const post = one(db, "SELECT * FROM blog_posts");
    expect(post).toMatchObject({
      status: "draft",
      origin: "auto",
      review_state: "pending_review",
      author_name: "TryAITools Editorial Team",
      category: "tool-comparisons",
      main_keyword: "ai writing assistants",
      search_intent: "commercial",
      published_at: null,
      canonical_url: `https://tryaitools.io/blog/${post.slug}`,
    });
    expect(JSON.parse(post.quality).passed).toBe(true);
    expect(JSON.parse(post.research).claims).toHaveLength(3);
    expect(rows(db, "SELECT ref, url FROM blog_sources ORDER BY ref")).toHaveLength(3);
    expect(one(db, "SELECT state FROM blog_topics")).toEqual({ state: "generated" });
    expect(one(db, "SELECT actor_email, action FROM audit_events")).toEqual({
      actor_email: "automation@blog",
      action: "post.auto_generate",
    });
    expect(one(db, "SELECT value FROM meta WHERE key = 'blog_version'").value).not.toBe("initial");
    const run = one(db, "SELECT * FROM blog_runs");
    expect(run).toMatchObject({
      status: "draft_created",
      stage: "done",
      trigger: "cron",
      gemini_calls: 3,
      post_id: post.id,
    });
    expect(run.slot_key).toBe("2026-12-02T10:00@Asia/Kolkata");
    expect(geminiCalls(m).map((c) => c.kind)).toEqual(["pick", "write", "editor"]);
    // AI News untouched.
    expect(one(db, "SELECT COUNT(*) AS n FROM news_articles").n).toBe(0);
  });

  it("does nothing on schedule while automation is off; Generate now still works", async () => {
    setSettings(db, { enabled: false });
    const m = mockWeb();
    expect(await runBlog(deps(db, m))).toMatchObject({
      status: "skipped",
      reason: "automation is off",
    });
    expect(m.calls).toHaveLength(0);
    expect(await runBlog(deps(db, m, { trigger: "manual" }))).toMatchObject({
      status: "draft_created",
    });
  });

  it("the emergency stop blocks every run, and cancels a run between stages", async () => {
    await emergencyStop(db, "owner@test", { reason: "testing" });
    expect(await runBlog(deps(db, mockWeb(), { trigger: "manual" }))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/emergency stop/),
    });

    const db2 = seed();
    setSettings(db2, { enabled: true });
    const m = mockWeb({
      onFetch: (url) => {
        if (url.endsWith("/robots.txt"))
          setSettings(db2, { enabled: false, stopped: { at: "x", by: "owner", reason: "stop" } });
      },
    });
    expect(await runBlog(deps(db2, m))).toMatchObject({ status: "cancelled" });
    expect(one(db2, "SELECT COUNT(*) AS n FROM blog_posts").n).toBe(0);
    expect(geminiCalls(m).map((c) => c.kind)).toEqual(["pick"]);
  });

  it("stops on a Gemini quota error and starts nothing new until the Pacific quota day ends", async () => {
    const m = mockWeb({ gemini: { write: () => geminiErr(429) } });
    expect(await runBlog(deps(db, m))).toMatchObject({
      status: "failed",
      reason: expect.stringMatching(/^quota/),
    });
    expect(geminiCalls(m).map((c) => c.kind)).toEqual(["pick", "write"]);
    expect(one(db, "SELECT COUNT(*) AS n FROM blog_posts").n).toBe(0);
    const m2 = mockWeb();
    expect(await runBlog(deps(db, m2, { trigger: "manual" }))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/quota/),
    });
    expect(m2.calls).toHaveLength(0);
    const tomorrow = new Date("2026-12-03T09:00:00Z");
    expect(
      await runBlog(deps(db, mockWeb(), { trigger: "manual", now: () => tomorrow })),
    ).toMatchObject({
      status: "draft_created", // the quota-failed run did not use the topic up
    });
  });

  it("fails clearly when the key is not configured", async () => {
    expect(await runBlog(deps(db, mockWeb(), { gemini: null }))).toMatchObject({
      status: "failed",
      reason: expect.stringMatching(/BLOG_GEMINI_API_KEY/),
    });
  });

  it("skips (no draft, no write call) when the sources are insufficient", async () => {
    const m = mockWeb({ robots: "User-agent: Google-Extended\nDisallow: /" });
    const r = await runBlog(deps(db, m));
    expect(r).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/insufficient sources/),
    });
    expect(geminiCalls(m).map((c) => c.kind)).toEqual(["pick"]);
    expect(
      JSON.parse(one(db, "SELECT log FROM blog_runs").log).some((l: any) => /robots/.test(l.msg)),
    ).toBe(true);
    expect(insufficient([], "news")).toMatch(/at least 3/);
    const peer = (h: string, n: number) => ({
      ref: `S${n}`,
      url: `https://${h}/`,
      title: h,
      publisher: h,
      fetched_at: "",
      http_status: 200,
      text: "",
    });
    const peers = [peer("copy.test", 1), peer("writer.test", 2), peer("other.test", 3)];
    expect(insufficient(peers, "new_tool", "https://jasper.test/")).toMatch(
      /own site \(jasper\.test\)/,
    );
    expect(
      insufficient([peer("jasper.test", 1), ...peers], "new_tool", "https://jasper.test/"),
    ).toBeNull();
  });

  it("skips when no candidate topic is new", async () => {
    db.raw.exec("UPDATE tools SET review_status = 'unreviewed'");
    const m = mockWeb();
    expect(await runBlog(deps(db, m))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/no suitable topic/),
    });
    expect(geminiCalls(m)).toHaveLength(0);
  });

  it("skips when the model finds no useful topic, or picks a duplicate", async () => {
    expect(
      await runBlog(
        deps(db, mockWeb({ gemini: { pick: () => geminiOk({ ...PICK, choice: "none" }) } }), {
          trigger: "manual",
        }),
      ),
    ).toMatchObject({ status: "skipped" });
    db.raw.exec(
      "INSERT INTO blog_posts (id,slug,title,main_keyword) VALUES ('p1','old','AI writing assistants compared','ai writing assistants')",
    );
    const r = await runBlog(deps(db, mockWeb(), { trigger: "manual" }));
    expect(r).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/picked topic rejected/),
    });
  });

  it("saves a needs-research draft with reasons when a mandatory gate fails", async () => {
    const m = mockWeb({
      gemini: {
        editor: () => geminiOk({ ...GOOD_EDITOR, accuracy_concerns: ["price looks outdated"] }),
      },
    });
    expect(await runBlog(deps(db, m))).toMatchObject({ status: "needs_research" });
    const post = one(db, "SELECT status, review_state, quality FROM blog_posts");
    expect(post.status).toBe("draft");
    expect(post.review_state).toBe("needs_research");
    expect(JSON.parse(post.quality).gates.find((g: any) => g.id === "facts").details[0]).toMatch(
      /price looks outdated/,
    );
  });

  it("one run per slot, one active run at a time, and never a second post for the same topic", async () => {
    setSettings(db, { enabled: true, max_per_day: 2 });
    const [a, b] = await Promise.all([runBlog(deps(db, mockWeb())), runBlog(deps(db, mockWeb()))]);
    expect([a.status, b.status].sort()).toEqual(["draft_created", "skipped"]);
    expect(await runBlog(deps(db, mockWeb()))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/slot already ran/),
    });
    // A later slot with the same topic: excluded as a duplicate.
    const friday = new Date("2026-12-04T05:00:00Z");
    expect(await runBlog(deps(db, mockWeb(), { now: () => friday }))).toMatchObject({
      status: "skipped",
    });
    expect(one(db, "SELECT COUNT(*) AS n FROM blog_posts").n).toBe(1);
    expect(rows(db, "SELECT slot_key FROM blog_runs").length).toBe(2);
  });

  it("respects the daily and weekly limits", async () => {
    await runBlog(deps(db, mockWeb()));
    setSettings(db, { enabled: true, times: ["10:00", "11:00"] });
    const later = new Date("2026-12-02T06:00:00Z");
    expect(await runBlog(deps(db, mockWeb(), { now: () => later }))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/daily limit/),
    });
    setSettings(db, { enabled: true, days: [1, 2, 3, 4, 5, 6, 7], max_per_week: 1 });
    const thursday = new Date("2026-12-03T05:00:00Z");
    expect(await runBlog(deps(db, mockWeb(), { now: () => thursday }))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/weekly limit/),
    });
  });

  it("cron mode does one stage per tick (own CPU budget each); planned pauses are not counted as attempts", async () => {
    const stages: string[] = [];
    let r = await runBlog(deps(db, mockWeb(), { oneStagePerInvocation: true }));
    for (let i = 0; r.status === "queued" && i < 10; i++) {
      stages.push(one(db, "SELECT stage FROM blog_runs").stage);
      r = await runBlog(deps(db, mockWeb(), { oneStagePerInvocation: true }));
    }
    expect(stages).toEqual(["research", "write", "check", "gates"]);
    expect(r).toMatchObject({ status: "draft_created" });
    expect(one(db, "SELECT attempts, gemini_calls FROM blog_runs")).toEqual({
      attempts: 1,
      gemini_calls: 3,
    });
    expect(one(db, "SELECT count(*) AS n FROM blog_posts").n).toBe(1);
  });

  it("queues at a stage boundary when the subrequest budget is used, and the next tick finishes it", async () => {
    const first = await runBlog(deps(db, mockWeb(), { fetchBudget: 14 }));
    expect(first).toMatchObject({ status: "queued" });
    expect(one(db, "SELECT status, stage FROM blog_runs")).toEqual({
      status: "queued",
      stage: "check",
    });
    const second = await runBlog(deps(db, mockWeb()));
    expect(second).toMatchObject({ status: "draft_created", runId: first.runId });
    expect(one(db, "SELECT attempts FROM blog_runs").attempts).toBe(1); // a planned pause is not an attempt
  });

  it("retries a transient model failure on the next tick, and gives up after the attempt limit", async () => {
    const r1 = await runBlog(
      deps(db, mockWeb({ gemini: { write: () => geminiErr(503, "UNAVAILABLE") } })),
    );
    expect(r1).toMatchObject({ status: "queued", reason: expect.stringMatching(/transient/) });
    expect(await runBlog(deps(db, mockWeb()))).toMatchObject({
      status: "draft_created",
      runId: r1.runId,
    });

    const db2 = seed();
    setSettings(db2, { enabled: true });
    const bad = () => mockWeb({ gemini: { write: () => geminiErr(503, "UNAVAILABLE") } });
    let last;
    for (let i = 0; i < MAX_ATTEMPTS; i++) last = await runBlog(deps(db2, bad()));
    expect(last).toMatchObject({ status: "failed" });
    expect(one(db2, "SELECT status, attempts FROM blog_runs")).toEqual({
      status: "failed",
      attempts: MAX_ATTEMPTS,
    });
    // The failed slot is not retried by a fresh run, and the failure does not count as a quota block.
    expect(await runBlog(deps(db2, mockWeb()))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/slot already ran/),
    });
  });

  it("resumes a run whose Worker died (stale heartbeat), and leaves a live one alone", async () => {
    db.raw.exec(
      `INSERT INTO blog_runs (id,slot_key,trigger,status,stage,started_at,heartbeat_at) VALUES ('live','manual:1','manual','running','topic','${NOW.toISOString()}','${NOW.toISOString()}')`,
    );
    expect(await runBlog(deps(db, mockWeb(), { trigger: "manual" }))).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/in progress/),
    });
    const stale = new Date(NOW.getTime() - 60 * 60_000).toISOString();
    db.raw.exec(`UPDATE blog_runs SET heartbeat_at = '${stale}'`);
    expect(await runBlog(deps(db, mockWeb(), { trigger: "manual" }))).toMatchObject({
      status: "draft_created",
      runId: "live",
    });
  });

  it("a test run goes through every stage and saves nothing to the blog", async () => {
    expect(await runBlog(deps(db, mockWeb(), { trigger: "test" }))).toMatchObject({
      status: "tested",
    });
    expect(one(db, "SELECT COUNT(*) AS n FROM blog_posts").n).toBe(0);
    expect(one(db, "SELECT COUNT(*) AS n FROM blog_topics").n).toBe(0);
    const run = await getRun(db, one(db, "SELECT id FROM blog_runs").id);
    expect((run as any).state.quality.passed).toBe(true);
    expect((run as any).log.length).toBeGreaterThan(3);
    // A test run does not use its topic up: a real run right after can write it.    expect(await runBlog(deps(db, mockWeb(), { trigger: "manual" }))).toMatchObject({ status: "draft_created" });
  });
});

// ------------------------------------------------------------------------------------------- admin operations
describe("admin operations", () => {
  it("enable / disable / emergency stop / settings are audited; settings cannot switch automation on", async () => {
    const db = seed();
    await updateSettings(
      db,
      "owner@test",
      {
        mode: "approval",
        days: [2],
        times: ["09:30"],
        timezone: "Asia/Kolkata",
        max_per_day: 1,
        max_per_week: 2,
        topic_queue: [],
      },
      NOW.toISOString(),
    );
    expect((await loadSettings(db)).enabled).toBe(false);
    await expect(updateSettings(db, "owner@test", { enabled: true })).rejects.toMatchObject({
      status: 422,
    });
    await expect(updateSettings(db, "owner@test", { mode: "auto" })).rejects.toMatchObject({
      status: 422,
    });
    await enableAutomation(db, "owner@test");
    expect(await automationStatus(db, NOW)).toMatchObject({
      state: "on",
      mode: "approval",
      next_run: "2026-12-08T04:00:00.000Z",
    });
    await disableAutomation(db, "owner@test");
    expect((await automationStatus(db, NOW)).state).toBe("off");
    db.raw.exec(
      `INSERT INTO blog_runs (id,slot_key,trigger,status,stage,started_at,heartbeat_at) VALUES ('q','manual:q','manual','queued','write','${NOW.toISOString()}','${NOW.toISOString()}')`,
    );
    await emergencyStop(db, "owner@test", { reason: "bad drafts" });
    expect(await automationStatus(db, NOW)).toMatchObject({ state: "stopped", next_run: null });
    expect(one(db, "SELECT status FROM blog_runs WHERE id = 'q'").status).toBe("cancelled");
    expect(rows(db, "SELECT action FROM audit_events ORDER BY id").map((r) => r.action)).toEqual([
      "blog_automation.update",
      "blog_automation.enable",
      "blog_automation.disable",
      "blog_automation.stop",
    ]);
  });
});

// ------------------------------------------------------------------------------------------- source fetching security
describe("source fetching (SSRF guard)", () => {
  it("accepts only public https hosts by name", () => {
    expect(safeTarget("https://jasper.ai/pricing")).toBe(true);
    for (const u of [
      "http://jasper.ai/",
      "https://127.0.0.1/",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/",
      "https://localhost/",
      "https://admin.internal/",
      "https://printer.local/",
      "https://user:pass@jasper.ai/",
      "https://jasper.ai:8443/",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ])
      expect(safeTarget(u), u).toBe(false);
  });
  const page = `<html><head><title>T</title></head><body><p>${"word ".repeat(200)}</p></body></html>`;
  const fake = (routes: Record<string, () => Response>) => {
    const hits: string[] = [];
    const f = (async (input: RequestInfo | URL) => {
      const u = String(input);
      hits.push(u);
      if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return routes[u]?.() ?? new Response("nope", { status: 404 });
    }) as typeof fetch;
    return { f, hits };
  };
  it("re-validates every redirect hop and refuses a redirect to a private address", async () => {
    const { f, hits } = fake({
      "https://good.test/": () =>
        new Response(null, { status: 302, headers: { location: "https://169.254.169.254/" } }),
    });
    const r = await createResearcher(f, { used: 0 }).fetchSource("https://good.test/", "S1", "now");
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/refused non-public/) });
    expect(hits).not.toContain("https://169.254.169.254/");
  });
  it("follows a public redirect and records the final URL; stops redirect loops", async () => {
    const { f } = fake({
      "https://a.test/": () => new Response(null, { status: 301, headers: { location: "/b" } }),
      "https://a.test/b": () => new Response(page, { headers: { "content-type": "text/html" } }),
      "https://loop.test/": () =>
        new Response(null, { status: 302, headers: { location: "https://loop.test/" } }),
    });
    const r = createResearcher(f, { used: 0 });
    expect(await r.fetchSource("https://a.test/", "S1", "now")).toMatchObject({
      ok: true,
      source: { url: "https://a.test/b" },
    });
    expect(await r.fetchSource("https://loop.test/", "S2", "now")).toMatchObject({
      ok: false,
      reason: expect.stringMatching(new RegExp(`more than ${MAX_HOPS} redirects`)),
    });
    expect(await r.reachable("https://127.0.0.1/")).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------- tuned gates (real output)
describe("factual verification accepts paraphrase but never unsupported figures", () => {
  const src =
    "Timely: AI timesheets\nAutomatic time tracking\nEvery hour captured without manual timers. Plans start at $9 USD /mo per user, billed yearly. Integrates with 100+ tools.";
  it("evidence may differ by page layout, not by words or figures", () => {
    expect(evidenceIn("Every hour captured without manual timers", src)).toBe(true);
    expect(evidenceIn("Plans start at $9 USD/mo per user billed yearly", src)).toBe(true); // spacing/punctuation
    expect(evidenceIn("Plans start at $12 USD/mo per user billed yearly", src)).toBe(false); // other figure
    expect(evidenceIn("Every minute captured without any timers", src)).toBe(false); // other words
    expect(evidenceIn("time tracking", src)).toBe(false); // too short to be evidence
  });
  it("a claim may be paraphrased in the article, with all its figures in the same sentence", () => {
    const body = sentences(
      "Timely captures every hour on its own, so nobody runs a manual timer. Paid plans begin at $9 per user each month on yearly billing.",
    );
    expect(statedIn("Timely captures every hour without manual timers.", body)).toBe(true);
    expect(statedIn("Paid plans start at $9 per user per month, billed yearly.", body)).toBe(true);
    expect(statedIn("Paid plans start at $12 per user per month, billed yearly.", body)).toBe(
      false,
    );
    expect(statedIn("Timely integrates with Jira, Asana and ClickUp.", body)).toBe(false);
  });
  it("readability: one grade more only for tool comparisons", () => {
    expect(gradeLimit("tool-comparisons")).toBe(13);
    for (const c of ["guides-tutorials", "use-cases", "news-trends", "new-tools-updates"])
      expect(gradeLimit(c)).toBe(12);
  });
});

describe("writer tuning", () => {
  let db: TestDb;
  beforeEach(() => {
    db = seed();
    setSettings(db, { enabled: true });
  });
  it("drops sources no claim uses (instead of failing the draft) and asks for one revision when short", async () => {
    let writes = 0;
    const short = { ...goodArticle(), sections: goodArticle().sections.slice(0, 2) };
    const m = mockWeb({
      gemini: { write: () => geminiOk(writes++ === 0 ? short : goodArticle()) },
      page: (url) =>
        url === "https://extra.test/" && !url.endsWith("robots.txt")
          ? new Response(
              `<html><title>Extra</title><body><p>${"extra words here ".repeat(60)}</p></body></html>`,
              {
                headers: { "content-type": "text/html" },
              },
            )
          : undefined,
    });
    db.raw.exec(
      `UPDATE tools SET review_sources = '{"version":2,"sources":[{"url":"https://writer.test/"},{"url":"https://extra.test/"}]}' WHERE slug = 'writer'`,
    );
    const r = await runBlog(deps(db, m));
    expect(r.status).toBe("draft_created");
    expect(geminiCalls(m).map((c) => c.kind)).toEqual(["pick", "write", "write", "editor"]);
    expect(rows(db, "SELECT url FROM blog_sources ORDER BY ref").map((x) => x.url)).not.toContain(
      "https://extra.test/",
    );
    const log = JSON.parse(one(db, "SELECT log FROM blog_runs").log).map((l: any) => l.msg);
    expect(log.some((x: string) => /asking for one revision/.test(x))).toBe(true);
    expect(log.some((x: string) => /dropped 1 source/.test(x))).toBe(true);
  });
});

describe("stitched quotes", () => {
  const src =
    "Starter plan $49 /mo billed annually for small teams. Pro plan $249 /mo, billed annually, for growing brands. Premium plan $333 /mo.";
  it("count only when every fragment is in the source, in order", () => {
    expect(evidenceIn("Pro plan $249 /mo, billed annually ... Premium plan $333 /mo", src)).toBe(
      true,
    );
    expect(evidenceIn("Premium plan $333 /mo ... Pro plan $249 /mo", src)).toBe(false); // wrong order
    expect(evidenceIn("Pro plan $249 /mo ... Enterprise plan $999 /mo", src)).toBe(false); // invented fragment
    expect(evidenceIn("Pro ... $249 ... Premium", src)).toBe(false); // fragments too short to be evidence
  });
});

describe("reading grade", () => {
  it("counts a heading or list line as its own sentence", () => {
    const glued = "Short words here. Easy to read now.";
    const withHeading = `How to pick one\n${glued}\n- Fast setup\n- Low cost`;
    // Same words; headings and items must not make sentences look longer.
    expect(grade(withHeading)).toBeLessThan(grade(withHeading.replace(/\n/g, " ")));
  });
});

describe("comparison titles and source titles", () => {
  it("every product a comparison title names must be covered by a source", () => {
    expect(titleSubjects("Bynder vs Collabstr vs Heepsy: AI Marketing Tools Compared")).toEqual([
      "bynder",
      "collabstr",
      "heepsy",
    ]);
    expect(titleSubjects("RankMath AI vs Google Search Console")).toEqual([
      "rankmath",
      "googlesearchconsole",
    ]);
    expect(titleSubjects("How to choose AI writing assistants")).toEqual([]);
  });
  it("decodes HTML entities in page titles", () => {
    expect(titleOf("<title>Pricing &amp; Plans &#8211; Heepsy&#x21;</title>")).toBe(
      "Pricing & Plans – Heepsy!",
    );
  });
});

describe("writer model", () => {
  it("Flash calls are spaced for its 5 requests per minute; Flash-Lite for 15", () => {
    expect(intervalFor("gemini-3.8-flash")).toBeGreaterThanOrEqual(12_000);
    expect(intervalFor("gemini-3.5-flash-lite")).toBe(5_000);
  });
  it("the topic pick uses the main client; writing and the editor use the writer client", async () => {
    const db = seed();
    setSettings(db, { enabled: true });
    const main = mockWeb();
    const write = mockWeb();
    const r = await runBlog({
      ...deps(db, main),
      writer: createGemini({
        apiKey: "w",
        model: "gemini-3.8-flash",
        fetch: write.fetch,
        sleep: async () => {},
      }),
    });
    expect(r.status).toBe("draft_created");
    expect(geminiCalls(main).map((c) => c.kind)).toEqual(["pick"]);
    expect(geminiCalls(write).map((c) => c.kind)).toEqual(["write", "editor"]);
    expect(geminiCalls(write)[0]!.url).toContain("gemini-3.8-flash:streamGenerateContent?alt=sse");
    expect(one(db, "SELECT gemini_calls FROM blog_runs").gemini_calls).toBe(3);
  });
});

describe("writer resilience", () => {
  const ok = () => sse(geminiOk({ a: 1 }));
  it("an overloaded writer (503) retries once on the fallback model; quota errors never fall back", async () => {
    const urls: string[] = [];
    const answers = [() => geminiErr(503, "UNAVAILABLE"), ok];
    const g = createGemini({
      apiKey: "k",
      model: "gemini-3.8-flash",
      fallbackModel: "gemini-3.6-flash",
      sleep: async () => {},
      fetch: (async (u: RequestInfo | URL) => (
        urls.push(String(u)),
        answers.shift()!()
      )) as typeof fetch,
    });
    expect(await g.json("s", "u", {}, (v) => v as object)).toMatchObject({ ok: true });
    expect(urls.map((u) => /models\/([^:]+)/.exec(u)![1])).toEqual([
      "gemini-3.8-flash",
      "gemini-3.6-flash",
    ]);

    const quotaUrls: string[] = [];
    const q = createGemini({
      apiKey: "k",
      model: "gemini-3.8-flash",
      fallbackModel: "gemini-3.6-flash",
      sleep: async () => {},
      fetch: (async (u: RequestInfo | URL) => (
        quotaUrls.push(String(u)),
        geminiErr(429)
      )) as typeof fetch,
    });
    expect(await q.json("s", "u", {}, (v) => v as object)).toMatchObject({
      ok: false,
      kind: "quota",
    });
    expect(quotaUrls).toHaveLength(1);
  });
  it("a timeout is not retried at once, and Flash gets a longer timeout than Flash-Lite", async () => {
    let n = 0;
    const g = createGemini({
      apiKey: "k",
      model: "gemini-3.8-flash",
      sleep: async () => {},
      fetch: (async () => {
        n++;
        throw new DOMException("The operation timed out.", "TimeoutError");
      }) as unknown as typeof fetch,
    });
    expect(await g.json("s", "u", {}, (v) => v as object)).toMatchObject({
      ok: false,
      kind: "transient",
    });
    expect(n).toBe(1);
    expect(timeoutFor("gemini-3.8-flash")).toBeGreaterThanOrEqual(120_000);
    expect(timeoutFor("gemini-3.5-flash-lite")).toBe(60_000);
  });
});

describe("streamed Flash answers", () => {
  const flash = (f: typeof fetch, idle = 1_000) =>
    createGemini({
      apiKey: "k",
      model: "gemini-3.8-flash",
      fetch: f,
      sleep: async () => {},
      streamIdleMs: idle,
    });
  const ask = (g: ReturnType<typeof createGemini>) => g.json("s", "u", {}, (v) => v as object);
  it("Flash is streamed, Flash-Lite is not", () => {
    expect(streams("gemini-3.8-flash")).toBe(true);
    expect(streams("gemini-3.5-flash-lite")).toBe(false);
  });
  it("joins the streamed pieces into one answer and counts the usage", async () => {
    const body = { title: "A long article", sections: ["one", "two", "three"] };
    const g = flash((async () => sse(geminiOk(body), 7)) as unknown as typeof fetch);
    expect(await ask(g)).toMatchObject({ ok: true, data: body });
    expect(g.usage.inputTokens).toBe(100);
  });
  it("gives up on a stream that stops sending, or ends before the answer is complete", async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(
          new TextEncoder().encode(
            'data: {"candidates":[{"content":{"parts":[{"text":"{\\"a\\""}]}}]}\n\n',
          ),
        );
      },
    });
    const g1 = flash((async () => new Response(stalled)) as unknown as typeof fetch, 50);
    expect(await ask(g1)).toMatchObject({
      ok: false,
      kind: "transient",
      message: expect.stringMatching(/no data for/),
    });
    const cut = 'data: {"candidates":[{"content":{"parts":[{"text":"{\\"a\\":"}]}}]}\n\n';
    const g2 = flash((async () => new Response(cut)) as unknown as typeof fetch);
    expect(await ask(g2)).toMatchObject({
      ok: false,
      kind: "transient",
      message: expect.stringMatching(/before the answer was complete/),
    });
  });
});
