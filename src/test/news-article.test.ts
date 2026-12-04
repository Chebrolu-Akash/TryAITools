// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed rows in tests */
// AI News article-page fallback for teaser-only feeds: extraction, the crawl rules (robots.txt, publisher restrictions,
// redirects, limits) and the ingestion pipeline using it (real migrations in SQLite). No real network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractArticle, fetchArticleText, type RobotsCache } from "@/lib/news/article";
import { configFromEnv, runIngestion } from "@/lib/news/ingest";
import { createSummarizer } from "@/lib/news/summarize";
import { createTestDb, type TestDb } from "./helpers/sqlite-d1";

afterEach(() => vi.restoreAllMocks());

const words = (n: number, w = "detail") => Array.from({ length: n }, () => w).join(" ");
const TITLE = "Hugging Face releases SmolLM 4";
const BODY = `<p>Hugging Face releases SmolLM 4, a small open model for laptops and phones.</p>
<p>${words(150)} the release notes describe the training data and the benchmarks.</p>`;
const page = (inner: string, head = "") =>
  `<!doctype html><html><head><title>x</title>${head}</head><body><nav>Home Blog Pricing Docs Login</nav><header>Site header</header><main>${inner}</main><footer>Footer links and legal text here.</footer></body></html>`;
const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });

function fakeFetch(routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const route = routes[url];
    return route ? route(init) : new Response("not found", { status: 404 });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}
const ARTICLE = "https://huggingface.co/blog/smollm4";
const fetchOne = (routes: Parameters<typeof fakeFetch>[0], url = ARTICLE) => {
  const f = fakeFetch(routes);
  return {
    f,
    run: () => fetchArticleText(url, TITLE, { fetch: f.fn, robots: new Map() as RobotsCache }),
  };
};

describe("article extraction", () => {
  it("takes the single <article> without navigation, header or footer", () => {
    const r = extractArticle(
      page(`<article><h1>${TITLE}</h1>${BODY}<aside>Related: other posts</aside></article>`),
      TITLE,
    );
    expect(r).toMatchObject({ ok: true, via: "article" });
    if (!r.ok) return;
    expect(r.text).toContain("SmolLM 4, a small open model");
    expect(r.text).not.toMatch(/Home Blog|Site header|Footer links|Related:/);
  });

  it("several <article> cards: uses <main>; JSON-LD articleBody wins when present", () => {
    const cards = `<article>Card one teaser</article><article>Card two teaser</article>`;
    const r = extractArticle(page(`<h1>${TITLE}</h1>${BODY}${cards}`), TITLE);
    expect(r).toMatchObject({ ok: true, via: "main" });
    const ld = `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "BlogPosting", articleBody: `${TITLE}. ${words(200)}` }] })}</script>`;
    expect(extractArticle(page("<p>tiny</p>", ld), TITLE)).toMatchObject({
      ok: true,
      via: "json-ld",
    });
  });

  it("skips thin pages, pages about another story and publisher restrictions", () => {
    expect(
      extractArticle(page(`<article><p>${TITLE}. Read more.</p></article>`), TITLE),
    ).toMatchObject({
      ok: false,
      stage: "validate",
    });
    expect(
      extractArticle(
        page(`<article><p>Merry making this holiday season. ${words(200)}</p></article>`),
        TITLE,
      ),
    ).toMatchObject({
      ok: false,
      message: "page text does not match the headline",
    });
    for (const content of ["noai", "nosnippet", "none"])
      expect(
        extractArticle(
          page(`<article>${BODY}</article>`, `<meta name="robots" content="index, ${content}">`),
          TITLE,
        ),
      ).toMatchObject({ ok: false, stage: "validate" });
    expect(extractArticle("<html><body><div>no article</div></body></html>", TITLE)).toMatchObject({
      ok: false,
      stage: "parse",
    });
  });

  it("caps the text it keeps", () => {
    const r = extractArticle(page(`<article><p>${TITLE}. ${words(3000)}.</p></article>`), TITLE, {
      timeoutMs: 1000,
      maxBytes: 1e6,
      maxChars: 2000,
      minWords: 120,
    });
    expect(r.ok && r.text.length <= 2000).toBe(true);
  });
});

describe("article fetching rules", () => {
  const ok = () => html(page(`<article>${BODY}</article>`));

  it("fetches only when robots.txt allows our agent; Google-Extended alone is not permission", async () => {
    const allowed = fetchOne({
      "https://huggingface.co/robots.txt": () => new Response("User-agent: *\nAllow: /"),
      [ARTICLE]: ok,
    });
    expect(await allowed.run()).toMatchObject({ ok: true });

    const ourAgentBlocked = fetchOne({
      "https://huggingface.co/robots.txt": () =>
        new Response("User-agent: Google-Extended\nAllow: /\n\nUser-agent: *\nDisallow: /blog/"),
      [ARTICLE]: ok,
    });
    expect(await ourAgentBlocked.run()).toMatchObject({
      ok: false,
      stage: "robots",
      retryable: false,
    });
    expect(ourAgentBlocked.f.calls).not.toContain(ARTICLE);

    const aiOptOut = fetchOne({
      "https://huggingface.co/robots.txt": () =>
        new Response("User-agent: Google-Extended\nDisallow: /"),
      [ARTICLE]: ok,
    });
    expect(await aiOptOut.run()).toMatchObject({ ok: false, stage: "robots" });
    expect(aiOptOut.f.calls).not.toContain(ARTICLE);

    const robotsDown = fetchOne({
      "https://huggingface.co/robots.txt": () => new Response("x", { status: 503 }),
      [ARTICLE]: ok,
    });
    expect(await robotsDown.run()).toMatchObject({ ok: false, stage: "robots", retryable: true });
  });

  it("refuses X-Robots-Tag restrictions, other pages after a redirect, non-HTML and error answers", async () => {
    const robots = { "https://huggingface.co/robots.txt": () => new Response("") };
    expect(
      await fetchOne({
        ...robots,
        [ARTICLE]: () => html(page(`<article>${BODY}</article>`), { "x-robots-tag": "noai" }),
      }).run(),
    ).toMatchObject({ ok: false, stage: "validate" });
    const moved = html(page(`<article>${BODY}</article>`));
    Object.defineProperty(moved, "url", { value: "https://huggingface.co/blog/other-story" });
    expect(await fetchOne({ ...robots, [ARTICLE]: () => moved }).run()).toMatchObject({
      ok: false,
      stage: "fetch",
      retryable: false,
    });
    expect(
      await fetchOne({
        ...robots,
        [ARTICLE]: () => new Response("{}", { headers: { "content-type": "application/json" } }),
      }).run(),
    ).toMatchObject({ ok: false, message: "article is not HTML" });
    expect(
      await fetchOne({ ...robots, [ARTICLE]: () => new Response("", { status: 404 }) }).run(),
    ).toMatchObject({
      ok: false,
      retryable: false,
    });
    expect(
      await fetchOne({ ...robots, [ARTICLE]: () => new Response("", { status: 503 }) }).run(),
    ).toMatchObject({
      ok: false,
      retryable: true,
    });
    expect(await fetchOne(robots, "http://huggingface.co/blog/x").run()).toMatchObject({
      ok: false,
      stage: "fetch",
    });
  });

  it("reads robots.txt once per host per run and sends our user agent", async () => {
    const f = fakeFetch({
      "https://huggingface.co/robots.txt": () => new Response(""),
      [ARTICLE]: () => html(page(`<article>${BODY}</article>`)),
      "https://huggingface.co/blog/b": () => html(page(`<article>${BODY}</article>`)),
    });
    const robots: RobotsCache = new Map();
    await fetchArticleText(ARTICLE, TITLE, { fetch: f.fn, robots });
    await fetchArticleText("https://huggingface.co/blog/b", TITLE, { fetch: f.fn, robots });
    expect(f.calls.filter((u) => u.endsWith("/robots.txt"))).toHaveLength(1);
    const ua = (vi.mocked(f.fn).mock.calls[1]![1]!.headers as Record<string, string>)["user-agent"];
    expect(ua).toMatch(/TryAITools-NewsBot/);
  });
});

describe("ingestion with the article-page fallback (real migrations in SQLite)", () => {
  let db: TestDb;
  const now = () => new Date("2026-11-01T12:00:00.000Z");
  const all = (sql: string, ...p: unknown[]) => db.raw.prepare(sql).all(...p) as any[];
  const GEMINI =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
  const summaryJson = {
    insufficient: false,
    insufficient_reason: "",
    headline: "Hugging Face Releases SmolLM 4",
    summary: `${words(60, "summary")}\n\n${words(60, "second")}`,
    card_description: words(30, "card"),
    takeaways: ["One takeaway.", "Two takeaway.", "Three takeaway."],
    category: "model-releases",
    tags: ["slm"],
    companies: ["Hugging Face"],
    products: ["SmolLM 4"],
  };
  const sent: string[] = [];
  const routes = (extra: Record<string, (init?: RequestInit) => Response> = {}) =>
    fakeFetch({
      "https://huggingface.co/robots.txt": () => new Response(""),
      "https://huggingface.co/blog/feed.xml": () =>
        new Response(
          `<?xml version="1.0"?><rss version="2.0"><channel><title>HF</title>
           <item><title>${TITLE}</title><link>${ARTICLE}</link><pubDate>Sat, 31 Oct 2026 10:00:00 GMT</pubDate><description>Teaser only.</description></item>
           <item><title>Hugging Face adds a second thing to the hub</title><link>https://huggingface.co/blog/second</link><pubDate>Sat, 31 Oct 2026 09:00:00 GMT</pubDate><description>Short.</description></item>
           </channel></rss>`,
        ),
      [ARTICLE]: () => html(page(`<article>${BODY}</article>`)),
      [GEMINI]: (init) => {
        sent.push(JSON.parse(String(init?.body)).contents[0].parts[0].text);
        return new Response(
          JSON.stringify({
            candidates: [
              { finishReason: "STOP", content: { parts: [{ text: JSON.stringify(summaryJson) }] } },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 },
          }),
          { headers: { "content-type": "application/json" } },
        );
      },
      ...extra,
    });
  beforeEach(() => {
    sent.length = 0;
    db = createTestDb();
    db.raw.exec("UPDATE news_sources SET enabled = 0");
    db.raw.exec("UPDATE news_sources SET enabled = 1 WHERE id = 'hugging-face'");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("is off unless NEWS_ARTICLE_FETCH=1; then 1 page per run by default, at most 3", () => {
    expect(configFromEnv({}).articleFetches).toBe(0);
    expect(configFromEnv({ NEWS_ARTICLE_FETCH: "true" }).articleFetches).toBe(0);
    expect(configFromEnv({ NEWS_ARTICLE_FETCH: "1" }).articleFetches).toBe(1);
    expect(
      configFromEnv({ NEWS_ARTICLE_FETCH: "1", NEWS_MAX_ARTICLE_FETCHES: "3" }).articleFetches,
    ).toBe(3);
    expect(
      configFromEnv({ NEWS_ARTICLE_FETCH: "1", NEWS_MAX_ARTICLE_FETCHES: "50" }).articleFetches,
    ).toBe(1);
  });

  it("off: a teaser is skipped as before and no article page is requested", async () => {
    const f = routes();
    const r = await runIngestion({
      db,
      summarizer: createSummarizer({ apiKey: "k", fetch: f.fn }),
      trigger: "cron",
      fetch: f.fn,
      now,
    });
    expect(r.published).toBe(0);
    expect(f.calls).not.toContain(ARTICLE);
    expect(all("SELECT status FROM news_articles").every((x) => x.status === "skipped")).toBe(true);
  });

  it("on: the article page text is summarised, kept, dated by the publisher; the budget leaves the rest waiting", async () => {
    const f = routes();
    const r = await runIngestion({
      db,
      summarizer: createSummarizer({ apiKey: "k", fetch: f.fn }),
      trigger: "cron",
      fetch: f.fn,
      now,
      config: { articleFetches: 1 },
    });
    expect(r).toMatchObject({ published: 1, articles: { tried: 1, ok: 1, failed: 0 } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("a small open model for laptops");
    const rows = all(
      "SELECT canonical_url, status, source_text, published_at, source_published_at FROM news_articles ORDER BY canonical_url",
    );
    const pub = rows.find((x) => x.canonical_url === ARTICLE);
    expect(pub.status).toBe("published");
    expect(pub.source_text).toContain("a small open model");
    expect(pub.published_at).toBe(pub.source_published_at);
    expect(rows.find((x) => x.canonical_url.endsWith("/second")).status).toBe("pending"); // waits for the next run
    expect(
      JSON.parse((db.raw.prepare("SELECT details FROM news_runs").get() as any).details).articles,
    ).toMatchObject({ tried: 1, ok: 1 });
  });

  it("an unusable page skips the item with a logged reason; it is not retried", async () => {
    const f = routes({
      [ARTICLE]: () => html(page("<article><p>Cookie wall. Accept to continue.</p></article>")),
    });
    const summarizer = createSummarizer({ apiKey: "k", fetch: f.fn });
    const r = await runIngestion({
      db,
      summarizer,
      trigger: "cron",
      fetch: f.fn,
      now,
      config: { articleFetches: 1 },
    });
    expect(r).toMatchObject({ published: 0, articles: { tried: 1, ok: 0, failed: 1 } });
    expect(sent).toHaveLength(0); // the model is never asked to summarise a teaser
    const row = all(
      "SELECT status, last_error FROM news_articles WHERE canonical_url = ?",
      ARTICLE,
    )[0];
    expect(row).toMatchObject({ status: "skipped" });
    expect(row.last_error).toMatch(/^article: article text has \d+ words/);
    expect(all("SELECT stage, message FROM news_failures")[0]).toMatchObject({ stage: "validate" });
    const again = await runIngestion({
      db,
      summarizer,
      trigger: "cron",
      fetch: f.fn,
      now,
      config: { articleFetches: 3 },
    });
    expect(f.calls.filter((u) => u === ARTICLE)).toHaveLength(1);
    expect(again.articles.tried).toBe(1); // only the second, still-waiting item
  });

  it("items skipped earlier for a teaser are picked up again once the fallback is on", async () => {
    const f = routes();
    const summarizer = createSummarizer({ apiKey: "k", fetch: f.fn });
    await runIngestion({ db, summarizer, trigger: "cron", fetch: f.fn, now }); // off: both skipped
    const r = await runIngestion({
      db,
      summarizer,
      trigger: "cron",
      fetch: f.fn,
      now,
      config: { articleFetches: 1 },
    });
    expect(r.published).toBe(1);
  });
});
