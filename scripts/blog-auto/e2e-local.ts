// LOCAL ONLY. End-to-end run of blog automation against a database SNAPSHOT loaded into memory (never a remote database),
// with the real research fetches (public pages, robots.txt respected) and a MOCK Gemini unless --real-gemini is given.
//
//   bun scripts/blog-auto/e2e-local.ts --snapshot <export.sql> --out <dir> [--runs 5] [--real-gemini]
//
// --real-gemini uses BLOG_GEMINI_API_KEY from the environment (e.g. loaded from .dev.vars by the caller); the key is never
// printed. Without it, a deterministic mock writes the articles from the fetched sources, which exercises every stage and
// all 13 gates on real data but says nothing about Gemini's writing quality.
// Output: one Markdown file per draft (with its gate results and sources) and summary.json (statuses, CPU timings).
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AdminDb } from "@/lib/admin/db";
import { runChecks } from "@/lib/blog-auto/checks";
import { gatherCheckInputs } from "@/lib/blog-auto/context";
import { createGemini } from "@/lib/blog-auto/gemini";
import { runBlog } from "@/lib/blog-auto/run";
import { settingsUpsert, DEFAULT_SETTINGS } from "@/lib/blog-auto/settings";
import { pageText } from "@/lib/tools/review-draft";

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const snapshot = arg("snapshot");
const out = resolve(arg("out") ?? "blog-auto-e2e");
const runs = Number(arg("runs") ?? 5);
const real = process.argv.includes("--real-gemini");
if (!snapshot) throw new Error("--snapshot <export.sql> is required");
mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------------------------------- D1 over bun:sqlite
const raw = new Database(":memory:");
console.log("loading snapshot (in memory, read-only copy)…");
raw.exec(readFileSync(snapshot, "utf8"));
raw.exec(readFileSync(resolve("migrations/0019_blog_automation.sql"), "utf8"));
const stmt = (sql: string, params: unknown[] = []) => ({
  bind: (...p: unknown[]) => stmt(sql, p),
  first: async () => (raw.prepare(sql).get(...(params as never[])) as never) ?? null,
  all: async () => ({
    success: true,
    results: raw.prepare(sql).all(...(params as never[])) as never[],
  }),
  run: async () => ({
    success: true,
    meta: { changes: raw.prepare(sql).run(...(params as never[])).changes },
  }),
  _exec: () => ({
    success: true,
    meta: { changes: raw.prepare(sql).run(...(params as never[])).changes },
  }),
});
const db = {
  prepare: (sql: string) => stmt(sql),
  async batch(list: ReturnType<typeof stmt>[]) {
    raw.exec("BEGIN");
    try {
      const r = list.map((s) => s._exec());
      raw.exec("COMMIT");
      return r;
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  },
} as unknown as AdminDb;
const s = settingsUpsert({ ...DEFAULT_SETTINGS, enabled: false }, new Date().toISOString());
raw.prepare(s.sql).run(...(s.params as never[]));

// ------------------------------------------------------------------------------------------- mock Gemini
const CATS = [
  "tool-comparisons",
  "guides-tutorials",
  "use-cases",
  "new-tools-updates",
  "news-trends",
];
let pickN = 0;
const VOCAB =
  "teams draft review plan budget workflow notes outline launch campaign email product feature guide reader topic summary table habit routine meeting agenda timeline quality check style audience goal metric channel video script caption headline research brief template prompt answer question idea angle example lesson step method choice option trade risk value tier seat trial account setting export import format file folder share comment approve schedule calendar week month writer manager owner founder student teacher agency studio store website newsletter podcast slide report memo policy handbook checklist backlog".split(
    " ",
  );
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const sentence = () => {
  const w = Array.from(
    { length: 10 + Math.floor(rnd() * 5) },
    () => VOCAB[Math.floor(rnd() * VOCAB.length)]!,
  );
  return `${w[0]![0]!.toUpperCase()}${w.join(" ").slice(1)}.`;
};
const para = (n = 6) => Array.from({ length: n }, sentence).join(" ");
const tag = (txt: string, name: string) =>
  new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(txt)?.[1]?.trim() ?? "";

function mockAnswer(system: string, user: string): unknown {
  if (system.includes("Pick at most ONE topic")) {
    const c = [
      ...user.matchAll(/<candidate id="([^"]+)" kind="([^"]+)">\s*<title>([^<]+)<\/title>/g),
    ][0];
    if (!c)
      return {
        choice: "none",
        title: "",
        main_keyword: "",
        search_intent: "informational",
        category: "news-trends",
        angle: "",
        original_value: "",
        why_useful: "",
      };
    const words = c[3]!
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const kw = words.slice(0, 2).join(" ");
    return {
      choice: c[1],
      title: c[3]!.replace(/\s*\(.*\)$/, "").slice(0, 70),
      main_keyword: kw,
      search_intent: "informational",
      category: CATS[pickN++ % CATS.length],
      angle: "Decision guide",
      original_value: "A side-by-side decision guide built from official sources",
      why_useful: "Helps small teams choose",
    };
  }
  if (system.includes("strict senior editor"))
    return {
      usefulness: 4,
      originality: 4,
      intro: 4,
      conclusion: 4,
      readability: 4,
      category_ok: true,
      accuracy_concerns: [],
      reasons: "Mock editor.",
    };
  // The article: claims quote real sentences of the fetched sources; prose is filler (mock only).
  const kw = tag(user, "main_keyword");
  const title = tag(user, "topic");
  const links = tag(user, "internal_pages")
    .split("\n")
    .map((l) => l.split(" | "))
    .filter((p) => p[0]?.trim());
  const sources = [
    ...user.matchAll(
      /<source id="(S\d+)" publisher="([^"]+)" url="[^"]+">\s*<title>[^<]*<\/title>\s*([\s\S]*?)<\/source>/g,
    ),
  ];
  const claims = sources
    .map(([, id, pub, text]) => {
      const sent =
        (text ?? "")
          .split(/(?<=[.!?])\s+/)
          .map((x) => x.trim())
          .find(
            (x) =>
              /^[A-Z]/.test(x) &&
              x.split(/\s+/).length >= 8 &&
              x.split(/\s+/).length <= 18 &&
              !/["“”]/.test(x),
          ) ?? "";
      const quote = sent
        .replace(/[.!?]$/, "")
        .split(/\s+/)
        .slice(0, 12)
        .join(" ");
      return { sentence: `${pub} says: ${quote}.`, kind: "feature", source: id!, quote };
    })
    .filter((c) => c.quote.split(" ").length >= 3);
  // Link text from the page labels, without digits (a digit in the prose must be in a source).
  const linkLine = links
    .slice(0, 4)
    .map(
      ([p, label]) =>
        `[${(label ?? "").replace(/[\d[\]]/g, "").trim() || "this page"}](${p!.trim()})`,
    )
    .join(", ");
  return {
    seo_title: `${kw} for small teams`.slice(0, 58).padEnd(32, " ").trim(),
    meta_description:
      `A practical ${kw} for small teams: what the official sources say, how the options compare, and a simple way to decide which one to try first today.`.slice(
        0,
        158,
      ),
    slug: title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60),
    title: `${title}`.slice(0, 90),
    excerpt: `This ${kw} sums up what the official sources say and turns it into a short decision guide for small teams choosing between the options available today.`,
    intro: `This ${kw} explains what the sources say and how to decide. ${para(5)}`,
    sections: [
      {
        heading: `How to approach this ${kw.split(" ")[0]} choice`,
        body: `${para()}\n\nSee also: ${linkLine}.`,
        subsections: [],
      },
      {
        heading: "What the official sources say",
        body: `${claims.map((c) => c.sentence).join(" ")}\n\n${para()}`,
        subsections: [],
      },
      {
        heading: "Comparing the options",
        body: `${para()}\n\n${para()}`,
        subsections: [{ heading: "Where each one fits", body: para() }],
      },
      { heading: "A simple way to decide", body: `${para()}\n\n${para()}`, subsections: [] },
      { heading: "Mistakes to avoid", body: `${para()}\n\n${para()}`, subsections: [] },
    ],
    conclusion_heading: "What to try first",
    conclusion: para(5),
    faqs: [
      "Which option suits a small team?",
      "How long does setup take?",
      "Is there a free way to start?",
    ].map((question) => ({ question, answer: para(2) })),
    tags: ["ai tools", "guide"],
    claims,
  };
}
const realFetch = globalThis.fetch;
const web = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (!real && url.includes("generativelanguage.googleapis.com")) {
    const body = JSON.parse(String(init?.body));
    const answer = mockAnswer(body.systemInstruction.parts[0].text, body.contents[0].parts[0].text);
    return new Response(
      JSON.stringify({
        candidates: [
          { finishReason: "STOP", content: { parts: [{ text: JSON.stringify(answer) }] } },
        ],
        usageMetadata: {
          promptTokenCount: Math.round(String(init?.body).length / 4),
          candidatesTokenCount: Math.round(JSON.stringify(answer).length / 4),
        },
      }),
    );
  }
  return realFetch(input, init);
}) as typeof fetch;
const key = real ? process.env.BLOG_GEMINI_API_KEY : "mock";
if (!key) throw new Error("--real-gemini needs BLOG_GEMINI_API_KEY in the environment");
const gemini = () =>
  createGemini({
    apiKey: key,
    fetch: web,
    model: process.env.BLOG_MODEL,
    ...(real ? {} : { minIntervalMs: 0 }),
  });
// Writer/editor client (BLOG_WRITE_MODEL, e.g. gemini-3.8-flash); without it the main client writes too.
const writer = () =>
  process.env.BLOG_WRITE_MODEL
    ? createGemini({
        apiKey: key,
        fetch: web,
        model: process.env.BLOG_WRITE_MODEL,
        ...(process.env.BLOG_WRITE_FALLBACK_MODEL
          ? { fallbackModel: process.env.BLOG_WRITE_FALLBACK_MODEL }
          : {}),
        ...(real ? {} : { minIntervalMs: 0 }),
      })
    : null;

// ------------------------------------------------------------------------------------------- runs
const summary: Record<string, unknown>[] = [];
for (let i = 0; i < runs; i++) {
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  let r = await runBlog({ db, trigger: "manual", gemini: gemini(), writer: writer(), fetch: web });
  // Continue only planned pauses (no error). A run queued after an error (e.g. Gemini 503) is NOT retried here: every
  // retry spends free-tier quota. It is marked failed so the next run starts fresh (the real cron retries 30 min later).
  for (let k = 0; r.status === "queued" && !r.reason && k < 5; k++)
    r = await runBlog({ db, trigger: "manual", gemini: gemini(), writer: writer(), fetch: web });
  if (r.status === "queued" && r.reason) {
    raw
      .prepare("UPDATE blog_runs SET status = 'failed', stage = 'done', error = ? WHERE id = ?")
      .run(`not retried locally: ${r.reason}`.slice(0, 300), r.runId ?? "");
    r = { ...r, status: "failed", reason: `not retried locally: ${r.reason}` };
  }
  const cpu = process.cpuUsage(cpu0);
  const run = raw.prepare("SELECT * FROM blog_runs WHERE id = ?").get(r.runId ?? "") as Record<
    string,
    string
  > | null;
  const entry: Record<string, unknown> = {
    n: i + 1,
    status: r.status,
    reason: r.reason ?? null,
    topic: run?.topic ?? null,
    gemini_calls: run?.gemini_calls ?? 0,
    wall_ms: Math.round(performance.now() - t0),
    process_cpu_ms: Math.round((cpu.user + cpu.system) / 1000),
  };
  const post = r.postId
    ? (raw.prepare("SELECT * FROM blog_posts WHERE id = ?").get(r.postId) as Record<string, string>)
    : null;
  if (post) {
    const q = JSON.parse(post.quality!);
    const sources = raw
      .prepare("SELECT * FROM blog_sources WHERE post_id = ? ORDER BY ref")
      .all(post.id!) as Record<string, string>[];
    const state = JSON.parse(run!.state!);
    // Pure-CPU timings of the two heaviest steps (what Workers count; I/O waits are not CPU).
    let t = performance.now();
    for (const src of sources) pageText(`<html><body><p>${src.text}</p></body></html>`);
    const pageTextMs = performance.now() - t;
    // The gates with the same comparison inputs the run used (other posts, related news); network replaced by "reachable".
    const inputs = await gatherCheckInputs(db, { reachable: async () => true } as never, {
      runId: "",
      postId: post.id!,
      md: post.body_md!,
      slug: post.slug!,
      sources: state.sources,
      pick: state.pick,
      now: new Date(),
    });
    const timings: number[] = [];
    for (let k = 0; k < 5; k++) {
      t = performance.now();
      runChecks({
        ...inputs,
        article: state.article,
        md: post.body_md!,
        title: post.title!,
        slug: post.slug!,
        canonical: post.canonical_url!,
        mainKeyword: post.main_keyword!,
        searchIntent: post.search_intent!,
        category: post.category!,
        sources: state.sources,
        editor: state.editor,
        now: new Date().toISOString(),
      });
      timings.push(performance.now() - t);
    }
    const checksMs = Math.min(...timings.slice(1)); // first call includes JIT warm-up
    entry.cpu_checks_first_ms = Number(timings[0]!.toFixed(2));
    entry.compared_posts = inputs.otherPosts.length;
    entry.compared_news = inputs.recentNews.length;
    entry.words = post.body_md!.split(/\s+/).length;
    Object.assign(entry, {
      slug: post.slug,
      category: post.category,
      review_state: post.review_state,
      score: q.score,
      failed_gates: q.gates
        .filter((g: { pass: boolean }) => !g.pass)
        .map(
          (g: { id: string; details: string[] }) => `${g.id}: ${g.details.slice(0, 3).join(" | ")}`,
        ),
      sources: sources.map((x) => `${x.ref} ${x.url}`),
      cpu_checks_ms: Number(checksMs.toFixed(2)),
      cpu_pagetext_ms: Number(pageTextMs.toFixed(2)),
    });
    writeFileSync(
      join(out, `${i + 1}-${post.slug}.md`),
      [
        `<!-- ${real ? "REAL Gemini" : "MOCK Gemini (prose is filler; not a writing-quality sample)"} -->`,
        `# ${post.title}`,
        "",
        `- Category: ${post.category} · keyword: ${post.main_keyword} · intent: ${post.search_intent}`,
        `- Review state: ${post.review_state} · score ${q.score}/100`,
        `- SEO title: ${post.seo_title} · meta: ${post.seo_description}`,
        `- Canonical: ${post.canonical_url}`,
        "",
        "## Quality gates",
        ...q.gates.map(
          (g: { pass: boolean; label: string; details: string[] }) =>
            `- ${g.pass ? "PASS" : "FAIL"} ${g.label}${g.pass ? "" : `: ${g.details.join("; ")}`}`,
        ),
        "",
        "---",
        "",
        post.body_md,
      ].join("\n"),
    );
  }
  summary.push(entry);
  console.log(JSON.stringify(entry));
}
writeFileSync(join(out, "summary.json"), JSON.stringify({ mock: !real, runs: summary }, null, 2));
console.log(`wrote ${out}`);

// CPU of extracting text from the real raw HTML (the research stage's heaviest pure step), per page.
const urls = [
  ...new Set(
    summary.flatMap((e) => ((e["sources"] as string[]) ?? []).map((x) => x.split(" ")[1]!)),
  ),
];
const htmlTimes: { url: string; kb: number; ms: number }[] = [];
for (const url of urls.slice(0, 12)) {
  try {
    const res = await realFetch(url, {
      headers: { "user-agent": "TryAITools-BlogBot/1.0 (+https://tryaitools.io/how-we-review)" },
    });
    const html = (await res.text()).slice(0, 200_000);
    pageText(html); // warm-up
    const t = performance.now();
    pageText(html);
    htmlTimes.push({
      url,
      kb: Math.round(html.length / 1024),
      ms: Number((performance.now() - t).toFixed(2)),
    });
  } catch {
    // unreachable now: skipped
  }
}
console.log(JSON.stringify({ pageText_raw_html: htmlTimes }));
writeFileSync(
  join(out, "summary.json"),
  JSON.stringify({ mock: !real, runs: summary, pageText_raw_html: htmlTimes }, null, 2),
);
