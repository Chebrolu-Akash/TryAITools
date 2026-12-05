// SERVER ONLY. Topic candidates and duplicate / cannibalisation checks for blog automation.
// Reads AI News and the tool catalogue (read-only; nothing here writes to news_* or tools).
//
// A topic is excluded when it is too close to anything the site already has or had:
//   - every blog post (any status) by title, main keyword and topic key;
//   - blog_topics (generated, rejected, deleted, published: tombstones outlive deleted posts);
//   - blog_runs topics of the last 180 days (also skipped/failed runs);
//   - AI News titles of the last 30 days (a post must not be a rewrite of one news item);
//   - tool pages ("<Tool> review") and category pages ("best <category> tools").
import type { D1DatabaseLike } from "@/lib/db/types";
import { categoryPath, toolPath } from "@/lib/urls";
import { significantWords, similarity, titleKey } from "@/lib/news/dedupe";
import type { Settings } from "./settings";

export type CandidateKind = "news" | "new_tool" | "comparison" | "queue";
export type Candidate = {
  id: string;
  kind: CandidateKind;
  title: string;
  context: string;
  /** Research starting points (https). */
  urls: string[];
  /** Internal pages the article may link to (paths), e.g. the tools and the category involved. */
  links: { path: string; label: string }[];
};

export type Corpus = {
  /** Titles/keywords of everything that blocks a topic, with what it is. */
  blockers: { text: string; what: string; threshold: number }[];
  topicKeys: Set<string>;
  /** Candidate ids an earlier run already chose (even if its pick was then rejected): never offered again. */
  usedCandidates: Set<string>;
  tools: { name: string; slug: string }[];
  categories: { name: string; slug: string }[];
};

/** Topic similarity at or above which two titles are the same topic. Stricter than news (0.6). */
export const SAME_TOPIC = 0.5;
export const SAME_AS_NEWS = 0.6;

/** Stable key of a topic: its significant keyword words, sorted. */
export const topicKey = (keyword: string) =>
  [...significantWords(titleKey(keyword))].sort().join("-").slice(0, 200);

const days = (now: Date, n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const all = async <T>(db: D1DatabaseLike, sql: string, ...p: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...p)
      .all<T>()
  ).results;
const missing = (e: unknown) =>
  /no such (table|column)/i.test(e instanceof Error ? e.message : String(e));
const safe = async <T>(f: () => Promise<T[]>): Promise<T[]> => {
  try {
    return await f();
  } catch (e) {
    if (missing(e)) return [];
    throw e;
  }
};
const PUBLIC_TOOL = "t.status = 'published' AND t.needs_review = 0 AND c.status = 'published'";

/** `exceptRun`: the run asking, so its own topic (stored at the topic stage) does not block it. */
export async function loadCorpus(db: D1DatabaseLike, now: Date, exceptRun = ""): Promise<Corpus> {
  const posts = await all<{ title: string; main_keyword: string | null; topic_key: string | null }>(
    db,
    "SELECT title, main_keyword, topic_key FROM blog_posts",
  );
  const topics = await all<{
    title: string;
    main_keyword: string;
    topic_key: string;
    state: string;
  }>(db, "SELECT title, main_keyword, topic_key, state FROM blog_topics");
  const runs = await all<{ topic: string | null; topic_key: string | null; cid: string | null }>(
    db,
    `SELECT topic, topic_key, json_extract(state, '$.candidate.id') AS cid FROM blog_runs
      WHERE (topic IS NOT NULL OR json_extract(state, '$.candidate.id') IS NOT NULL) AND started_at >= ? AND id <> ?
        -- Only runs that produced a draft or were skipped as duplicates block a topic: a test run, or a run that
        -- failed on quota or an error, must not use the topic up.
        AND trigger <> 'test' AND status IN ('draft_created', 'needs_research', 'skipped')`,
    days(now, 180),
    exceptRun,
  );
  const news = await safe(() =>
    all<{ title: string }>(
      db,
      "SELECT title FROM news_articles WHERE status = 'published' AND published_at >= ?",
      days(now, 30),
    ),
  );
  const tools = await all<{ name: string; slug: string }>(
    db,
    `SELECT t.name, t.slug FROM tools t JOIN categories c ON c.id = t.category_id WHERE ${PUBLIC_TOOL}`,
  );
  const categories = await all<{ name: string; slug: string }>(
    db,
    "SELECT name, slug FROM categories WHERE status = 'published'",
  );
  const blockers: Corpus["blockers"] = [];
  for (const p of posts) {
    blockers.push({ text: p.title, what: `blog post "${p.title}"`, threshold: SAME_TOPIC });
    if (p.main_keyword)
      blockers.push({
        text: p.main_keyword,
        what: `blog post "${p.title}"`,
        threshold: SAME_TOPIC,
      });
  }
  for (const t of topics) {
    blockers.push({ text: t.title, what: `${t.state} topic "${t.title}"`, threshold: SAME_TOPIC });
    blockers.push({
      text: t.main_keyword,
      what: `${t.state} topic "${t.title}"`,
      threshold: SAME_TOPIC,
    });
  }
  for (const r of runs)
    if (r.topic)
      blockers.push({ text: r.topic, what: `earlier run "${r.topic}"`, threshold: SAME_TOPIC });
  for (const n of news)
    blockers.push({ text: n.title, what: `AI News "${n.title}"`, threshold: SAME_AS_NEWS });
  return {
    blockers,
    topicKeys: new Set(
      [
        ...posts.map((p) => p.topic_key),
        ...topics.map((t) => t.topic_key),
        ...runs.map((r) => r.topic_key),
      ].filter((k): k is string => !!k),
    ),
    usedCandidates: new Set(runs.map((r) => r.cid).filter((k): k is string => !!k)),
    tools,
    categories,
  };
}

const words = (s: string) => significantWords(titleKey(s));
const EXTRA = new Set([
  "best",
  "top",
  "review",
  "reviews",
  "pricing",
  "price",
  "features",
  "alternatives",
  "ai",
  "tool",
  "tools",
  "2026",
  "2027",
]);
const GENERIC = new Set([
  ...EXTRA,
  "comparison",
  "comparisons",
  "compared",
  "compare",
  "vs",
  "versus",
  "guide",
  "which",
  "right",
  "choose",
  "choosing",
  "software",
  "platform",
  "platforms",
  "app",
  "apps",
]);
/** The topic-specific words of a set (generic words removed); the full set if nothing specific is left. */
const specific = (s: Set<string>) => {
  const out = new Set([...s].filter((w) => !GENERIC.has(w)));
  return out.size ? out : s;
};

/** Why a title/keyword would duplicate or cannibalise an existing page, or null when it is new. */
export function duplicateReason(title: string, keyword: string, c: Corpus): string | null {
  const key = topicKey(keyword || title);
  if (key && c.topicKeys.has(key)) return `same topic key as an earlier topic (${key})`;
  // Generic words ("ai", "tools", "comparison", "vs", "best", ...) are shared by unrelated topics; they are ignored here
  // (found on real Gemini output: different tool comparisons looked alike through their generic keywords).
  const tw = specific(words(title));
  const kw = specific(words(keyword));
  // Below two significant words a set says too little (one shared word would score 0.5): only an exact match counts.
  // A topic that is mostly contained in another (e.g. a comparison of a subset of the same tools) also counts.
  const contained = (a: Set<string>, b: Set<string>) => {
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    return small.size >= 3 && [...small].filter((w) => large.has(w)).length / small.size >= 0.8;
  };
  const close = (a: Set<string>, b: Set<string>, threshold: number) =>
    a.size >= 2 && b.size >= 2
      ? similarity(a, b) >= threshold || contained(a, b)
      : a.size > 0 && a.size === b.size && [...a].every((w) => b.has(w));
  for (const b of c.blockers) {
    const bw = specific(words(b.text));
    if (close(tw, bw, b.threshold) || close(kw, bw, b.threshold)) return `too similar to ${b.what}`;
  }
  // A "<Tool> review/pricing" topic belongs to the tool page.
  const core = new Set([...tw].filter((w) => !EXTRA.has(w)));
  for (const t of c.tools) {
    const nw = new Set([...words(t.name)].filter((w) => !EXTRA.has(w)));
    if (nw.size && core.size && [...core].every((w) => nw.has(w)))
      return `belongs to the tool page of ${t.name}`;
  }
  // "Best <category> tools" belongs to the category page.
  for (const cat of c.categories) {
    const cw = new Set([...words(cat.name)].filter((w) => !EXTRA.has(w)));
    if (cw.size && core.size && similarity(core, cw) >= 0.8)
      return `belongs to the category page ${categoryPath(cat.slug)}`;
  }
  return null;
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const https = (u: unknown): u is string => typeof u === "string" && u.startsWith("https://");

/** URLs stored with an approved tool review (tools.review_sources: v2 {sources:[{url}]} or a plain list). */
export function reviewUrls(raw: unknown, fallback?: string | null): string[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
  }
  const list = Array.isArray(v) ? v : (v as { sources?: unknown[] } | null)?.sources;
  const urls = (list ?? [])
    .map((s) => (typeof s === "string" ? s : (s as { url?: unknown })?.url))
    .filter(https);
  return [...new Set(urls.length ? urls : https(fallback) ? [fallback] : [])];
}

type ToolRow = {
  name: string;
  slug: string;
  tagline: string | null;
  url: string | null;
  review_sources: string | null;
  category_slug: string;
  category_name: string;
  subcategory: string;
  created_at: string;
  reviewed_at: string | null;
};

/** Up to ~24 candidates: AI News trends, new/updated tools, comparisons within a category, the owner's queue. */
export async function gatherCandidates(
  db: D1DatabaseLike,
  now: Date,
  s: Settings,
): Promise<Candidate[]> {
  const out: Candidate[] = [];
  s.topic_queue.forEach((q, i) =>
    out.push({
      id: `queue-${i}`,
      kind: "queue",
      title: q.title,
      context: "Requested by the editor.",
      urls: q.urls,
      links: [],
    }),
  );

  // AI News: stories several publishers covered in the last 14 days; their canonical URLs are the sources.
  const news = await safe(() =>
    all<{
      slug: string;
      title: string;
      card_description: string | null;
      canonical_url: string;
      source_name: string;
      coverage_count: number;
    }>(
      db,
      `SELECT slug, title, card_description, canonical_url, source_name, coverage_count FROM news_articles
        WHERE status = 'published' AND published_at >= ? ORDER BY coverage_count DESC, published_at DESC LIMIT 40`,
      days(now, 14),
    ),
  );
  const groups: (typeof news)[] = [];
  for (const n of news) {
    const g = groups.find((x) => similarity(words(x[0]!.title), words(n.title)) >= 0.35);
    if (g) g.push(n);
    else groups.push([n]);
  }
  for (const g of groups.slice(0, 8)) {
    const lead = g[0]!;
    out.push({
      id: `news-${lead.slug}`,
      kind: "news",
      title: lead.title,
      context:
        `${g.length} related AI News item(s): ${g.map((n) => `${n.title} (${n.source_name})`).join("; ")}. ${lead.card_description ?? ""}`.slice(
          0,
          800,
        ),
      urls: [...new Set(g.map((n) => n.canonical_url).filter(https))].slice(0, 6),
      links: g.map((n) => ({ path: `/news/${n.slug}`, label: n.title })),
    });
  }

  // Reviewed public tools: new or re-reviewed in the last 30 days, and categories with >= 3 reviewed tools.
  const tools = await all<ToolRow>(
    db,
    `SELECT t.name, t.slug, t.tagline, t.url, t.review_sources, c.slug AS category_slug, c.name AS category_name,
            COALESCE(t.subcategory, '') AS subcategory,
            t.created_at, t.reviewed_at
       FROM tools t JOIN categories c ON c.id = t.category_id
      WHERE ${PUBLIC_TOOL} AND t.review_status = 'reviewed' AND t.review_sources IS NOT NULL
      ORDER BY COALESCE(t.reviewed_at, t.created_at) DESC LIMIT 300`,
  );
  const byCat = new Map<string, ToolRow[]>();
  for (const t of tools) byCat.set(t.category_slug, [...(byCat.get(t.category_slug) ?? []), t]);
  const toolLinks = (list: ToolRow[]) => [
    ...list.map((t) => ({
      path: toolPath({ slug: t.slug, categorySlug: t.category_slug, subcategory: t.subcategory }),
      label: t.name,
    })),
    { path: categoryPath(list[0]!.category_slug), label: list[0]!.category_name },
  ];
  const recent = days(now, 30);
  for (const t of tools.filter((x) => (x.reviewed_at ?? x.created_at) >= recent).slice(0, 6)) {
    const peers = (byCat.get(t.category_slug) ?? []).filter((p) => p.slug !== t.slug).slice(0, 2);
    const set = [t, ...peers];
    out.push({
      id: `tool-${t.slug}`,
      kind: "new_tool",
      title: `${t.name}: what it does and how it compares`,
      context: `${t.name} (${t.category_name}): ${t.tagline ?? ""}. Compared with ${peers.map((p) => p.name).join(", ") || "no peers"}.`,
      urls: set.flatMap((x) => reviewUrls(x.review_sources, x.url)).slice(0, 6),
      links: toolLinks(set),
    });
  }
  for (const [, list] of [...byCat].filter(([, l]) => l.length >= 3).slice(0, 8)) {
    const set = list.slice(0, 4);
    out.push({
      id: `compare-${set[0]!.category_slug}`,
      kind: "comparison",
      title: `${set.map((t) => t.name).join(" vs ")} (${set[0]!.category_name})`,
      context: set
        .map((t) => `${t.name}: ${t.tagline ?? ""}`)
        .join(" | ")
        .slice(0, 800),
      urls: set.flatMap((x) => reviewUrls(x.review_sources, x.url)).slice(0, 6),
      links: toolLinks(set),
    });
  }
  return out;
}

/** Candidates that are not duplicates, with the excluded ones and why (for the run log). */
export function filterCandidates(list: Candidate[], c: Corpus) {
  const kept: Candidate[] = [];
  const excluded: { id: string; title: string; reason: string }[] = [];
  for (const x of list) {
    const r =
      x.urls.length === 0
        ? "no research URLs"
        : c.usedCandidates.has(x.id)
          ? "already chosen by an earlier run"
          : duplicateReason(x.title, x.title, c);
    if (r) excluded.push({ id: x.id, title: x.title, reason: r });
    else kept.push(x);
  }
  return { kept: kept.slice(0, 12), excluded };
}

export const publishersOf = (urls: string[]) => new Set(urls.map(host).filter(Boolean));
