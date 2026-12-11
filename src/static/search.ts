// Search for the static site, without scanning D1 per query.
//
// The build writes every public tool (in display order) to /_static/search.json. The gate loads it once per isolate and
// searches it in memory. Between builds it applies what changed in D1 since the snapshot, once per catalogue version:
//   removed   tools hidden since the build (unpublished, flagged, archived, deleted, category hidden) -> `hidden`
//   replaced  tools edited or published since the build, and the tools of categories changed since the build, as they
//             are now (read with indexed queries; only those rows)
//   filtered  anything whose category is not published now
// So a hidden tool can never be returned, and a search reads 1 D1 row (the version check) unless the catalogue changed.
//
// Matching is exactly the D1 reader's: case-insensitive substring on name and subcategory, plain substring on the URL.
//
// The site-wide search (navbar) runs on the same index: `siteSearch` ranks the tools found above together with the
// categories and the published entries of the content sections (agents, learning resources, gadgets, news, articles).
//
// Runtime imports by relative .ts path only: the pre-render (plain Node) imports this file directly.
import type { PublicTool } from "@/lib/catalog/model";
import type { CategoryLink, ToolsPageData, ToolsQuery } from "@/lib/catalog/views";
import type { D1DatabaseLike } from "@/lib/db/types";
import { mediaUrl } from "../lib/media.ts";
import { domainOf, logoOf } from "../lib/tool-utils.ts";
import { categoryPath, subcategoryPath, toolPath } from "../lib/urls.ts";

export const SEARCH_INDEX_PATH = "/_static/search.json";

/**
 * One tool in the index: slug, name, url, category slug, subcategory, sort_order, id (display order = sort_order, id),
 * pricing model ("" when not recorded; absent in indexes built before it existed), functional tags (labels; absent in
 * older indexes), the slugs of the extra categories it is also listed in (tool_categories; absent or null when none), and
 * its tagline (absent when none).
 */
export type IndexTool = [
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  string?,
  string[]?,
  (string[] | null)?,
  string?,
];
const PRICING = new Set(["free", "freemium", "free_trial", "paid"]);
const parseTags = (v: unknown): string[] => {
  try {
    const x: unknown = JSON.parse(String(v ?? "[]"));
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
};
/** Same as tagSlug in src/lib/tags.ts (copied: that file cannot be imported by plain Node). */
const tagSlug = (t: string) =>
  t
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** One row of the site-wide search. `by`: maker, author or category; `text`: a short description ("" when none);
 * `topic`: the entry's own category, only for matching. */
export type SearchHit = {
  type:
    | "tool"
    | "category"
    | "agent"
    | "course"
    | "book"
    | "tutorial"
    | "gadget"
    | "news"
    | "guest article"
    | "blog post";
  title: string;
  href: string;
  by: string;
  text: string;
  image: string;
  topic?: string;
};
/** `total`: how many tools /tools finds; `close`: nothing matched, these are near misses (a typo). */
export type SiteSearchData = { hits: SearchHit[]; total: number; close?: true };
export type SearchIndex = {
  categories: CategoryLink[];
  tools: IndexTool[];
  /** absent in indexes built before the site-wide search */
  content?: SearchHit[];
};
/** The searchable list as it is now. */
export type SearchList = { categories: CategoryLink[]; tools: IndexTool[] };

const PUBLIC = "t.status = 'published' AND t.needs_review = 0 AND c.status = 'published'";
const BASE_COLUMNS =
  "t.slug, t.name, COALESCE(t.url, '') AS url, c.slug AS category, COALESCE(t.subcategory, '') AS subcategory, t.sort_order, t.id, t.pricing_model, t.tags, t.tagline";
const ALSO =
  "(SELECT json_group_array(c2.slug) FROM tool_categories m JOIN categories c2 ON c2.id = m.category_id WHERE m.tool_id = t.id AND c2.status = 'published') AS also";
const COLUMNS = `${BASE_COLUMNS}, ${ALSO}`;
/** Every status, so `status IN (...) AND updated_at > ?` uses idx_tools_status(status, updated_at) instead of a scan. */
const ANY_STATUS = "t.status IN ('draft', 'review', 'published', 'archived')";
type Row = Record<string, unknown>;
const rows = async (db: D1DatabaseLike, sql: string, ...params: unknown[]): Promise<Row[]> => {
  try {
    return (
      await db
        .prepare(sql)
        .bind(...params)
        .all<Row>()
    ).results;
  } catch (e) {
    // a database from before migration 0010 has no tool_categories: same query without the memberships column
    if (
      sql.includes(ALSO) &&
      /no such table:? tool_categories/i.test(e instanceof Error ? e.message : String(e))
    )
      return rows(db, sql.replace(`, ${ALSO}`, ""), ...params);
    throw e;
  }
};
const toIndexTool = (r: Row): IndexTool => {
  const t: IndexTool = [
    String(r["slug"]),
    String(r["name"]),
    String(r["url"] ?? ""),
    String(r["category"]),
    String(r["subcategory"] ?? ""),
    Number(r["sort_order"] ?? 0),
    String(r["id"]),
    PRICING.has(String(r["pricing_model"])) ? String(r["pricing_model"]) : "",
    parseTags(r["tags"]),
  ];
  const also = parseTags(r["also"]);
  if (also.length) t[9] = also;
  if (r["tagline"]) {
    t[9] ??= null;
    t[10] = String(r["tagline"]);
  }
  return t;
};
const PUBLISHED_CATEGORIES =
  "SELECT slug, name FROM categories WHERE status = 'published' ORDER BY sort_order, name";
const categoryLinks = (rs: Row[]): CategoryLink[] =>
  rs.map((r) => ({ slug: String(r["slug"]), name: String(r["name"]) }));
const byDisplayOrder = (a: IndexTool, b: IndexTool) =>
  a[5] - b[5] || (a[6] < b[6] ? -1 : a[6] > b[6] ? 1 : 0);

/** The full index, from a D1 snapshot (used by the pre-render). */
export async function searchIndexFromDb(db: D1DatabaseLike): Promise<SearchIndex> {
  const [cats, tools, content] = await Promise.all([
    rows(db, PUBLISHED_CATEGORIES),
    rows(
      db,
      `SELECT ${COLUMNS} FROM tools t JOIN categories c ON c.id = t.category_id WHERE ${PUBLIC} ORDER BY t.sort_order, t.id`,
    ),
    contentHits(db),
  ]);
  return { categories: categoryLinks(cats), tools: tools.map(toIndexTool), content };
}

// Same visibility as the sections' own listings and searches: every published entry, nothing else.
const CONTENT_QUERIES = [
  `SELECT 'agent' AS type, '/agents/' || x.slug AS href, x.title, x.vendor AS by, x.summary AS text,
          x.image_id, m.mime, NULL AS image_url, x.official_url AS site,
          x.category || ' ' || COALESCE(x.subcategory, '') AS topic
     FROM agents x LEFT JOIN media m ON m.id = x.image_id
    WHERE x.status = 'published' ORDER BY x.featured DESC, x.sort_order, x.title`,
  `SELECT CASE x.kind WHEN 'book' THEN 'book' ELSE 'course' END AS type,
          CASE x.kind WHEN 'book' THEN '/learn/books/' ELSE '/learn/courses/' END || x.slug AS href,
          x.title, x.provider_or_author AS by, x.summary AS text, x.image_id, m.mime, x.image_url,
          COALESCE(x.category, '') || ' ' || COALESCE(x.subcategory, '') AS topic
     FROM courses x LEFT JOIN media m ON m.id = x.image_id
    WHERE x.status = 'published' ORDER BY x.featured DESC, x.sort_order, x.published_at DESC`,
  `SELECT 'tutorial' AS type, '/learn/tutorials/' || x.slug AS href, x.title, x.author_or_provider AS by,
          x.summary AS text, x.image_id, m.mime, x.image_url,
          COALESCE(x.category, '') || ' ' || COALESCE(x.subcategory, '') AS topic
     FROM tutorials x LEFT JOIN media m ON m.id = x.image_id
    WHERE x.status = 'published' ORDER BY x.featured DESC, x.sort_order, x.published_at DESC`,
  `SELECT 'gadget' AS type, '/gadgets/' || x.slug AS href, x.title, x.brand AS by, x.summary AS text,
          x.image_id, m.mime, x.image_url,
          x.gadget_type || ' ' || COALESCE(x.subcategory, '') AS topic
     FROM gadgets x LEFT JOIN media m ON m.id = x.image_id
    WHERE x.status = 'published' ORDER BY x.featured DESC, x.sort_order, x.published_at DESC`,
  `SELECT 'guest article' AS type, '/guest-articles/' || x.slug AS href, x.title, x.contributor_name AS by,
          x.excerpt AS text, x.cover_image_id AS image_id, m.mime, NULL AS image_url
     FROM guest_articles x LEFT JOIN media m ON m.id = x.cover_image_id
    WHERE x.status = 'published' ORDER BY x.published_at DESC`,
  `SELECT 'blog post' AS type, '/blog/' || x.slug AS href, x.title, x.author_name AS by, x.excerpt AS text,
          x.cover_image_id AS image_id, m.mime, NULL AS image_url
     FROM blog_posts x LEFT JOIN media m ON m.id = x.cover_image_id
    WHERE x.status = 'published' ORDER BY x.published_at DESC`,
  // shortcut: the newest 200 articles, older ones are only on /news; raise it when that many are published
  `SELECT 'news' AS type, '/news/' || x.slug AS href, x.title, x.source_name AS by, x.card_description AS text,
          NULL AS image_id, NULL AS mime, x.image_url
     FROM news_articles x WHERE x.status = 'published' ORDER BY x.published_at DESC, x.id LIMIT 200`,
];

/** Every published entry of the content sections. A database without a section's table yields none for it. */
export async function contentHits(db: D1DatabaseLike): Promise<SearchHit[]> {
  const lists = await Promise.all(
    CONTENT_QUERIES.map((sql) =>
      rows(db, sql).catch((e) => {
        if (/no such (table|column)/i.test(e instanceof Error ? e.message : String(e))) return [];
        throw e;
      }),
    ),
  );
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return lists.flat().map((r) => ({
    type: s(r["type"]) as SearchHit["type"],
    title: s(r["title"]),
    href: s(r["href"]),
    by: s(r["by"]),
    text: s(r["text"]).slice(0, 160),
    topic: s(r["topic"]),
    image: mediaUrl(r["image_id"], r["mime"]) ?? (s(r["image_url"]) || logoOf(s(r["site"]))),
  }));
}

/**
 * The searchable list now: the index with the changes since `snapshotAt` applied. `hidden` are the tools the gate's
 * freshness check found hidden since the build (it includes deletions, which have no row left to read).
 */
export async function searchListSince(
  db: D1DatabaseLike,
  index: SearchIndex,
  snapshotAt: string,
  hidden: Set<string>,
): Promise<SearchList> {
  const [cats, changed, viaCategory] = await Promise.all([
    rows(db, PUBLISHED_CATEGORIES),
    rows(
      db,
      `SELECT ${COLUMNS}, CASE WHEN ${PUBLIC} THEN 1 ELSE 0 END AS pub
         FROM tools t JOIN categories c ON c.id = t.category_id WHERE ${ANY_STATUS} AND t.updated_at > ?`,
      snapshotAt,
    ),
    rows(
      db,
      `SELECT ${COLUMNS}, CASE WHEN ${PUBLIC} THEN 1 ELSE 0 END AS pub
         FROM tools t JOIN categories c ON c.id = t.category_id
        WHERE t.category_id IN (SELECT id FROM categories WHERE updated_at > ?)`,
      snapshotAt,
    ),
  ]);
  const categories = categoryLinks(cats);
  const live = new Set(categories.map((c) => c.slug));
  // Keyed by tool id, not slug, so a renamed tool replaces its old entry instead of appearing twice.
  const now = new Map<string, IndexTool | null>(); // id -> current row, or null when not public now
  for (const r of [...changed, ...viaCategory])
    now.set(String(r["id"]), Number(r["pub"]) === 1 ? toIndexTool(r) : null);
  const tools: IndexTool[] = [];
  for (const t of index.tools) if (!hidden.has(t[0]) && !now.has(t[6])) tools.push(t);
  for (const t of now.values()) if (t && !hidden.has(t[0])) tools.push(t);
  return {
    categories,
    tools: tools.filter((t) => live.has(t[3])).sort(byDisplayOrder),
  };
}

/** One page of results, in the shape /api/search has always returned (ToolsPageData). */
export function searchPage(list: SearchList, query: ToolsQuery, pageSize: number): ToolsPageData {
  const names = new Map(list.categories.map((c) => [c.slug, c.name]));
  const base = { ...query, pageSize, categories: list.categories };
  if (query.category && !names.has(query.category)) return { ...base, items: [], total: 0 };
  const q = query.q;
  const matching = list.tools.filter(
    (t) =>
      (!query.category || t[3] === query.category || (t[9] ?? []).includes(query.category)) &&
      (query.pricing === "all" || t[7] === query.pricing) &&
      (!query.tag || (t[8] ?? []).some((x) => tagSlug(x) === query.tag)) &&
      (!q || t[1].toLowerCase().includes(q) || t[4].toLowerCase().includes(q) || t[2].includes(q)),
  );
  const start = (query.page - 1) * pageSize;
  const items = matching.slice(start, start + pageSize).map((t): PublicTool => ({
    slug: t[0],
    name: t[1],
    url: t[2],
    category: names.get(t[3]) ?? "",
    categorySlug: t[3],
    subcategory: t[4],
    ...(t[7] && PRICING.has(t[7]) ? { pricing: t[7] as PublicTool["pricing"] & string } : {}),
    ...(t[8]?.length ? { tags: t[8] } : {}),
  }));
  return { ...base, items, total: matching.length };
}

const TOOLS_SHOWN = 6;
const OTHERS_SHOWN = 4;
/** Entries listed when the query is the section's own name ("books"). */
const SECTION_SHOWN = 10;
/** With this many better matches, the sections matched only by a description are left out. */
const ENOUGH = 6;

/** Lower case, no accents, every run of punctuation and spaces as one space: "DALL·E  3" -> "dall e 3". */
function plain(s: string): string {
  const t = s.toLowerCase();
  // the plain-ASCII rule gives the same answer, several times faster
  if (!/[^\x20-\x7e]/.test(t)) return t.replace(/[^a-z0-9]+/g, " ").trim();
  return t
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
/** "generator" and "generation" -> "generat", "editing" -> "edit", "books" -> "book": matches what starts the same. */
const stem = (w: string) => w.replace(/(?<=.{4})(?:ions?|ors?|ers?|ings?|s)$/, "");
/** Words that say nothing about what is wanted here, ignored unless the query has no others. */
const FILLER = new Set(
  "a ai an and app apps best for in of online software the to tool tools top with".split(" "),
);
/** Other names people search for: plain query -> the name used here. */
const ALIASES = new Map([
  ["bard", "gemini"],
  ["google bard", "gemini"],
  ["bing ai", "microsoft copilot"],
  ["bing chat", "microsoft copilot"],
  ["open ai", "openai"],
]);

/** Words that mean the same here: what is typed -> what the catalogue says. */
const SAME = new Map([
  ["photo", "image"],
  ["photos", "image"],
  ["picture", "image"],
  ["pictures", "image"],
  ["cv", "resume"],
  ["code", "coding"],
  ["coding", "code"],
]);

/** A result and its searchable text. The texts are padded with spaces, so " word" finds a word's start. */
type Doc = {
  type: SearchHit["type"];
  /** made only for the few results shown */
  hit: () => SearchHit;
  title: string;
  /** the title without spaces */
  tight: string;
  /** the title and its category, maker and type */
  place: string;
  /** all of that and the description */
  text: string;
  host: string;
};
const pad = (s: string) => ` ${plain(s)} `;

/** Everything the site-wide search can return, prepared once per list (they only change with the catalogue). */
function docsOf(list: SearchList, content: SearchHit[]): Doc[] {
  const docs: Doc[] = [];
  const add = (
    type: SearchHit["type"],
    name: string,
    placed: string,
    described: string,
    host: string,
    hit: () => SearchHit,
  ) => {
    const title = pad(name);
    const place = title + placed;
    docs.push({
      type,
      hit,
      title,
      tight: title.replaceAll(" ", ""),
      place,
      text: place + pad(described),
      host,
    });
  };
  const names = new Map(list.categories.map((c) => [c.slug, c.name]));
  const places = new Map<string, string>(); // many tools share a category
  const placeOf = (by: string) => {
    let p = places.get(by);
    if (p === undefined) places.set(by, (p = pad(`${by} tools`)));
    return p;
  };
  for (const [slug, title, url, cat, sub, , , pricing, tags, also, tagline] of list.tools) {
    const by = [names.get(cat), sub].filter(Boolean).join(" · ");
    const host = domainOf(url);
    const others = (also ?? []).map((c) => names.get(c) ?? "").join(" ");
    const site = host.split(".").slice(0, -1).join(" ");
    add(
      "tool",
      title,
      placeOf(others ? `${by} ${others}` : by),
      `${tagline ?? ""} ${tags?.join(" ") ?? ""} ${pricing ?? ""} ${site}`,
      host,
      () => ({
        type: "tool",
        title,
        href: toolPath({ slug, categorySlug: cat, subcategory: sub }),
        by,
        text: tagline ?? "",
        image: logoOf(url),
      }),
    );
  }
  const category = (title: string, by: string, href: () => string) =>
    add("category", title, "", "", "", () => ({
      type: "category",
      title,
      href: href(),
      by,
      text: "",
      image: "",
    }));
  for (const c of list.categories) category(c.name, "Category", () => categoryPath(c.slug));
  const subs = new Map(list.tools.map((t) => [`${t[3]}\n${t[4]}`, t]));
  for (const [, , , cat, sub] of subs.values())
    if (sub) category(sub, names.get(cat) ?? "", () => subcategoryPath(cat, sub));
  for (const h of content)
    add(h.type, h.title, pad(`${h.by} ${h.topic ?? ""} ${h.type}s`), h.text, "", () => h);
  return docs;
}
type Prepared = { content: SearchHit[]; docs: Doc[]; vocabulary?: Set<string> };
const prepared = new WeakMap<SearchList, Prepared>();

/** A match worse than this is only in a description. */
const BY_PLACE = 6;
/** How well a result matches; lower is better, Infinity is not at all. `q` is plain, `words` are its telling words. */
function score({ type, title, place, text }: Doc, q: string, words: string[]): number {
  if (q === type || q === `${type}s`) return 0; // "books": the section itself
  // inside a word ("gpt" in ChatGPT) only in titles and from three letters: "art" must not find "smart" in a description
  const starts = (t: string) => (w: string) =>
    (w.length > 2 && title.includes(w)) ||
    t.includes(` ${stem(w)}`) ||
    (SAME.has(w) && t.includes(` ${SAME.get(w)}`));
  if (!words.every(starts(text))) return Infinity; // nearly every entry: `text` holds the rest too
  const short = title.startsWith(" ai ") ? title.slice(3) : title; // "video tools" starts "AI Video Tools" too
  if (title === ` ${q} ` || short === ` ${q} `) return 0;
  if (title.startsWith(` ${q} `) || short.startsWith(` ${q} `)) return 1; // "video": "AI Video Tools" before "VideoAsk"
  if (title.startsWith(` ${q}`)) return 2;
  if (title.includes(` ${q}`)) return 3;
  if (words.every((w) => title.includes(` ${w}`))) return 4;
  if (words.every(starts(title))) return 5;
  return words.every(starts(place)) ? BY_PLACE : BY_PLACE + 1;
}
/** The query with its spaces (or the title's) ignored: "chat gpt" is ChatGPT. */
function scoreTight({ tight: t }: Doc, tight: string): number {
  return t === tight ? 0 : t.startsWith(tight) ? 2 : t.includes(tight) ? 5 : Infinity;
}

/** Whether `b` is `a` with a typo: one wrong, missing, extra or swapped letter (two from eight letters on). */
function isTypo(a: string, b: string): boolean {
  const max = a.length > 7 ? 2 : 1;
  // a wrong first letter is rare, and skipping those keeps this cheap
  if (a.length < 4 || a[0] !== b[0] || Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(
        last[j]! + 1,
        row[j - 1]! + 1,
        last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        n = Math.min(n, before[j - 2]! + 1);
      row.push(n);
    }
    [before, last] = [last, row];
  }
  return last[b.length]! <= max;
}

/**
 * The site-wide results for `page.q`, from memory (no D1): tools, categories, subcategories and content entries holding
 * every word of the query, in any order. Best matches first (see `score`), at most a few per type, the types in the
 * order of their best match. When nothing matches, titles and categories that match but for a typo (`close`).
 * `page.total` is what /tools finds for the same query, for the link there.
 */
export function siteSearch(
  list: SearchList,
  content: SearchHit[],
  page: { q: string; total: number },
): SiteSearchData {
  const q = plain(page.q);
  if (!q) return { hits: [], total: 0 };
  let ready = prepared.get(list);
  if (ready?.content !== content)
    prepared.set(list, (ready = { content, docs: docsOf(list, content) }));

  const all = q.split(" ");
  const telling = all.filter((w) => !FILLER.has(w));
  const words = telling.length ? telling : all;
  const alias = ALIASES.get(q);
  const tight = q.length > 3 ? q.replaceAll(" ", "") : "";
  const site = /\.\w/.test(page.q) ? page.q.trim().replace(/^(https?:\/\/)?(www\.)?|\/$/g, "") : "";
  const scored = (of: (d: Doc) => number) =>
    ready.docs
      .map((d) => ({ d, score: of(d) }))
      .filter((f) => f.score < Infinity)
      .sort((a, b) => a.score - b.score);

  let found = scored((d) => {
    let s = score(d, q, words);
    if (s > 0 && tight) s = Math.min(s, scoreTight(d, tight));
    if (s > 1 && alias) s = Math.min(s, score(d, alias, alias.split(" ")));
    if (s > 1 && site && d.host.startsWith(site)) s = 1;
    return s;
  });
  const good = found.filter((f) => f.score <= BY_PLACE);
  const types = new Set(good.map((f) => f.d.type));
  if (good.length)
    found = found.filter(
      ({ d, score }) =>
        score <= BY_PLACE || (!types.has(d.type) && (good.length < ENOUGH || d.type === "tool")),
    );

  const close = found.length === 0;
  if (close) {
    ready.vocabulary ??= new Set(ready.docs.flatMap((d) => d.place.split(" ")));
    const vocabulary = [...ready.vocabulary];
    const meant = words.map((w) =>
      [w, ...vocabulary.filter((v) => isTypo(w, v))].map((v) => ` ${v} `),
    );
    const holds = (text: string) => meant.every((any) => any.some((w) => text.includes(w)));
    found = scored((d) => (holds(d.title) ? 0 : holds(d.place) ? 1 : Infinity));
  }

  const groups = new Map<string, Doc[]>();
  for (const { d } of found) groups.set(d.type, [...(groups.get(d.type) ?? []), d]);
  const hits = [...groups].flatMap(([type, docs]) => {
    const shown = q === type || q === `${type}s` ? SECTION_SHOWN : OTHERS_SHOWN;
    return docs.slice(0, type === "tool" ? TOOLS_SHOWN : shown).map((d) => d.hit());
  });
  return { hits, total: page.total, ...(close && hits.length ? { close } : {}) };
}
