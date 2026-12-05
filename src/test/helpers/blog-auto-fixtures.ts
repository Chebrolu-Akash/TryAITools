/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed rows and JSON in tests */
// TEST HELPER ONLY: fixtures for the blog automation tests. Deterministic prose, three fake tool sources, a well-sourced
// article, and a fake web + Gemini (no real network, no real quota).
import { createGemini } from "@/lib/blog-auto/gemini";
import type { RunDeps } from "@/lib/blog-auto/run";
import type { Article, EditorReview } from "@/lib/blog-auto/write";
import { assertSqliteAvailable, createTestDb, type TestDb } from "./sqlite-d1";

/** Wednesday 10:30 in India: the default 10:00 Mon/Wed/Fri slot is due. */
export const NOW = new Date("2026-12-02T05:00:00.000Z");

// ------------------------------------------------------------------------------------------- deterministic prose
export const VOCAB = (
  "teams draft review tone brand voice editor content plan budget workflow notes outline client story launch campaign " +
  "email landing page product feature update guide reader search intent topic summary chart table habit routine meeting " +
  "agenda timeline quality check style rule audience goal metric target channel social video script caption headline " +
  "research brief template prompt answer question idea angle example lesson step method tactic choice option trade risk " +
  "cost value price tier seat license trial account setting export import format file folder share comment approve " +
  "reject archive publish schedule calendar week month morning evening writer manager owner founder student teacher " +
  "agency studio shop store website blog newsletter podcast slide deck report memo policy handbook checklist backlog"
).split(" ");
export function prose(seed: number) {
  let s = seed;
  const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sentence = () => {
    const n = 10 + Math.floor(r() * 5);
    const w = Array.from({ length: n }, () => VOCAB[Math.floor(r() * VOCAB.length)]!);
    return `${w[0]![0]!.toUpperCase()}${w.join(" ").slice(1)}.`;
  };
  return {
    sentences: (n: number) => Array.from({ length: n }, sentence).join(" "),
    paragraphs: (p: number, n = 4) =>
      Array.from({ length: p }, () => Array.from({ length: n }, sentence).join(" ")).join("\n\n"),
  };
}

export const TOOLS = [
  { slug: "jasper", name: "Jasper", host: "jasper.test", price: 20 },
  { slug: "copy-ai", name: "Copy AI", host: "copy.test", price: 30 },
  { slug: "writer", name: "Writer", host: "writer.test", price: 40 },
];
export const sourceText = (t: (typeof TOOLS)[number], i: number) =>
  `${t.name} is an AI writing assistant for marketing teams. The Pro plan costs $${t.price} per month for individuals. ` +
  `${t.name} supports long form blog drafts and brand voice settings. ${prose(900 + i).sentences(14)}`;
export const html = (title: string, text: string) =>
  `<html><head><title>${title}</title></head><body><main><p>${text}</p></main></body></html>`;

export function goodArticle(): Article {
  const p = prose(42);
  return {
    seo_title: "How to Choose AI Writing Assistants for Teams",
    meta_description:
      "A practical guide to choosing AI writing assistants: what each tool offers, how plans compare, and which fits a small marketing team best.",
    slug: "choose-ai-writing-assistants",
    title: "How to choose AI writing assistants for a small team",
    excerpt:
      "We compare three AI writing assistants on plans, brand voice and long form drafting, then give a simple way to pick the right one for your team.",
    intro: `This guide compares AI writing assistants for small marketing teams. ${p.sentences(6)}`,
    sections: [
      {
        heading: "Choosing AI writing assistants for small teams",
        body: `${p.paragraphs(3)}\n\nStart with [Jasper](/writing/other/jasper) and the [writing category](/writing).`,
        subsections: [],
      },
      {
        heading: "What each plan costs",
        body: `The Jasper Pro plan is listed at $20 per month. The Copy AI Pro plan is listed at $30 per month.\n\n${p.paragraphs(3)}`,
        subsections: [],
      },
      {
        heading: "Brand voice and long drafts",
        body: `Writer supports long form blog drafts and brand voice settings, its site says.\n\n${p.paragraphs(3)}\n\nCompare [Copy AI](/writing/other/copy-ai) with [Writer](/writing/other/writer).`,
        subsections: [{ heading: "Setting a house style", body: p.paragraphs(2) }],
      },
      { heading: "A simple way to decide", body: p.paragraphs(4), subsections: [] },
      { heading: "Common mistakes to avoid", body: p.paragraphs(3), subsections: [] },
    ],
    conclusion_heading: "Which assistant to try first",
    conclusion: p.sentences(6),
    faqs: [
      { question: "Which assistant is cheapest?", answer: p.sentences(2) },
      { question: "Can these tools keep a brand voice?", answer: p.sentences(2) },
      { question: "Do they write long articles?", answer: p.sentences(2) },
    ],
    tags: ["writing", "marketing", "comparison"],
    claims: [
      {
        sentence: "The Jasper Pro plan is listed at $20 per month.",
        kind: "price",
        source: "S1",
        quote: "The Pro plan costs $20 per month for individuals",
      },
      {
        sentence: "The Copy AI Pro plan is listed at $30 per month.",
        kind: "price",
        source: "S2",
        quote: "The Pro plan costs $30 per month",
      },
      {
        sentence: "Writer supports long form blog drafts and brand voice settings, its site says.",
        kind: "feature",
        source: "S3",
        quote: "supports long form blog drafts and brand voice settings",
      },
    ],
  };
}
export const GOOD_EDITOR: EditorReview = {
  usefulness: 5,
  originality: 5,
  intro: 5,
  conclusion: 5,
  readability: 5,
  category_ok: true,
  accuracy_concerns: [],
  reasons: "Clear and useful.",
};
export const PICK = {
  choice: "compare-writing",
  title: "How to choose AI writing assistants for a small team",
  main_keyword: "ai writing assistants",
  search_intent: "commercial",
  category: "tool-comparisons",
  angle: "Decision guide",
  original_value: "A side-by-side decision guide",
  why_useful: "Helps small teams pick one tool",
};

// ------------------------------------------------------------------------------------------- mocks
export type Mock = {
  fetch: typeof fetch;
  calls: { url: string; method: string; kind?: string }[];
  gemini: (kind: "pick" | "write" | "editor") => Response | undefined;
};
export const geminiOk = (obj: unknown) =>
  new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: "thinking", thought: true }, { text: JSON.stringify(obj) }] },
        },
      ],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 },
    }),
    { headers: { "content-type": "application/json" } },
  );
export const geminiErr = (status: number, s = "RESOURCE_EXHAUSTED") =>
  new Response(JSON.stringify({ error: { status: s, message: "limit" } }), { status });

/** A successful generateContent response as a server-sent-events stream (how Flash answers are fetched). */
export const sse = (res: Response, chunks = 2): Response => {
  if (!res.ok) return res;
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const full = (await res.json()) as any;
      const cand = full.candidates?.[0] ?? {};
      const text: string = (cand.content?.parts ?? [])
        .filter((p: any) => !p.thought)
        .map((p: any) => p.text)
        .join("");
      const size = Math.ceil(text.length / chunks) || 1;
      for (let i = 0; i < text.length; i += size) {
        const last = i + size >= text.length;
        const chunk = {
          candidates: [
            {
              content: { parts: [{ text: text.slice(i, i + size) }] },
              ...(last ? { finishReason: cand.finishReason ?? "STOP" } : {}),
            },
          ],
          ...(last ? { usageMetadata: full.usageMetadata } : {}),
        };
        c.enqueue(
          enc.encode(`data: ${JSON.stringify(chunk)}

`),
        );
      }
      if (!text)
        c.enqueue(
          enc.encode(`data: ${JSON.stringify({ candidates: [{ finishReason: cand.finishReason ?? "STOP" }] })}

`),
        );
      c.close();
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
};
export function mockWeb(
  o: {
    gemini?: Partial<Record<"pick" | "write" | "editor", () => Response>>;
    robots?: string;
    page?: (url: string) => Response | undefined;
    onFetch?: (url: string) => void;
  } = {},
): Mock {
  const m: Mock = { calls: [], gemini: () => undefined, fetch: null as any };
  const answers = {
    pick: () => geminiOk(PICK),
    write: () => geminiOk(goodArticle()),
    editor: () => geminiOk(GOOD_EDITOR),
    ...o.gemini,
  };
  m.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    o.onFetch?.(url);
    if (url.includes("generativelanguage.googleapis.com")) {
      const sys = JSON.parse(String(init?.body)).systemInstruction.parts[0].text as string;
      const kind = sys.includes("Pick at most ONE topic")
        ? "pick"
        : sys.includes("strict senior editor")
          ? "editor"
          : "write";
      m.calls.push({ url, method, kind });
      return url.includes(":streamGenerateContent") ? sse(answers[kind]()) : answers[kind]();
    }
    m.calls.push({ url, method });
    if (url.endsWith("/robots.txt"))
      return new Response(o.robots ?? "User-agent: *\nAllow: /", { status: 200 });
    const custom = o.page?.(url);
    if (custom) return custom;
    const i = TOOLS.findIndex((t) => url.startsWith(`https://${t.host}/`));
    if (i < 0) return new Response("not found", { status: 404 });
    if (method === "HEAD") return new Response(null, { status: 200 });
    return new Response(html(TOOLS[i]!.name, sourceText(TOOLS[i]!, i)), {
      headers: { "content-type": "text/html" },
    });
  }) as typeof fetch;
  return m;
}
export const geminiCalls = (m: Mock) => m.calls.filter((c) => c.kind);

export function seed(): TestDb {
  assertSqliteAvailable();
  const db = createTestDb();
  db.raw.exec(
    "INSERT INTO categories (id,slug,name,subcategories,sort_order,status) VALUES ('cat-w','writing','Writing','[]',1,'published')",
  );
  // Distinct review dates keep the source order (S1 Jasper, S2 Copy AI, S3 Writer) deterministic.
  TOOLS.forEach((t, i) =>
    db.raw.exec(
      `INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,review_status,reviewed_at,review_sources,tagline)
       VALUES ('${t.slug}','${t.slug}','${t.name}','https://${t.host}/','cat-w','published','index',0,'reviewed',
               '2026-11-2${8 - i}T00:00:00.000Z','{"version":2,"sources":[{"url":"https://${t.host}/"}]}','AI writing assistant')`,
    ),
  );
  return db;
}
export const setSettings = (db: TestDb, s: Record<string, unknown>) =>
  db.raw.exec(
    `UPDATE site_settings SET value = '${JSON.stringify({ ...s })}' WHERE key = 'blog_automation'`,
  );
export const deps = (db: TestDb, m: Mock, o: Partial<RunDeps> = {}): RunDeps => ({
  db,
  trigger: "cron",
  fetch: m.fetch,
  gemini: createGemini({ apiKey: "test-key", fetch: m.fetch, sleep: async () => {} }),
  now: () => NOW,
  ...o,
});
export const rows = (db: TestDb, sql: string) => db.raw.prepare(sql).all() as any[];
export const one = (db: TestDb, sql: string) => db.raw.prepare(sql).get() as any;
