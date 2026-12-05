// SERVER ONLY. Gathers what the writer and the quality gates need from D1 and the web (read-only).
import type { D1DatabaseLike } from "@/lib/db/types";
import { significantWords, titleKey } from "@/lib/news/dedupe";
import { categoryPath, RESERVED_SEGMENTS, subcategorySlug, toolPath } from "@/lib/urls";
import type { Source } from "./research";
import { SOURCES_HEADING, type Pick } from "./write";
import { duplicateReason, loadCorpus, type Candidate } from "./topics";

/** Fixed public pages an article may always link to. */
export const FIXED_PAGES = [
  "/",
  "/tools",
  "/categories",
  "/news",
  "/blog",
  "/about",
  "/how-we-review",
];
const all = async <T>(db: D1DatabaseLike, sql: string, ...p: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...p)
      .all<T>()
  ).results;
const headings = (md: string) =>
  md
    .split("\n")
    .filter((l) => l.startsWith("## "))
    .map((l) => l.slice(3).trim());

/** Internal pages the writer may link to, and the heading outlines of recent posts to avoid repeating. */
export async function checksInputs(db: D1DatabaseLike, c: Candidate) {
  const posts = await all<{ slug: string; title: string; body_md: string }>(
    db,
    "SELECT slug, title, body_md FROM blog_posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 5",
  );
  const links = [
    ...c.links,
    ...posts.map((p) => ({ path: `/blog/${p.slug}`, label: p.title })),
    { path: "/tools", label: "All AI tools" },
    { path: "/categories", label: "AI tool categories" },
    { path: "/news", label: "AI News" },
  ];
  return {
    links: [...new Map(links.map((l) => [l.path, l])).values()],
    avoidHeadings: posts.flatMap((p) => headings(p.body_md)).slice(0, 40),
  };
}

const SEG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const PATH = new RegExp(`^/(news|blog)/(${SEG})$`);
/** /<category>, /<category>/<subcategory>, /<category>/<subcategory>/<tool> (src/lib/urls.ts). */
const CATALOG = new RegExp(`^/(${SEG})(?:/(${SEG})(?:/(${SEG}))?)?$`);
const PUBLIC_TOOL = "t.status = 'published' AND t.needs_review = 0 AND c.status = 'published'";

/** The internal paths linked in `md` that are public pages now (same visibility rules as the sitemap). */
export async function publicPathsOf(db: D1DatabaseLike, md: string): Promise<Set<string>> {
  const body = md.split(`\n## ${SOURCES_HEADING}\n`)[0]!;
  const paths = [
    ...new Set([...body.matchAll(/\]\((\/[^)\s]*)\)/g)].map((m) => m[1]!.split(/[?#]/)[0]!)),
  ];
  const ok = new Set<string>();
  for (const p of paths) {
    if (FIXED_PAGES.includes(p)) {
      ok.add(p);
      continue;
    }
    const c = CATALOG.exec(p);
    if (c && !RESERVED_SEGMENTS.has(c[1]!)) {
      if (await catalogPathIsPublic(db, p, c[1]!, c[2], c[3])) ok.add(p);
      continue;
    }
    const m = PATH.exec(p);
    if (!m) continue;
    const [, kind, slug] = m;
    const sql = {
      news: "SELECT 1 FROM news_articles WHERE slug = ? AND status = 'published'",
      blog: "SELECT 1 FROM blog_posts WHERE slug = ? AND status = 'published'",
    }[kind as "news" | "blog"];
    try {
      if (await db.prepare(sql).bind(slug).first()) ok.add(p);
    } catch (e) {
      if (!/no such (table|column)/i.test(e instanceof Error ? e.message : String(e))) throw e;
    }
  }
  return ok;
}

/** A catalogue link counts only at the page's canonical URL (never an old /tools/ or /categories/ redirect). */
async function catalogPathIsPublic(
  db: D1DatabaseLike,
  path: string,
  category: string,
  sub: string | undefined,
  tool: string | undefined,
): Promise<boolean> {
  if (!sub)
    return !!(await db
      .prepare("SELECT 1 FROM categories WHERE slug = ? AND status = 'published'")
      .bind(category)
      .first());
  if (tool) {
    const r = await db
      .prepare(
        `SELECT c.slug, COALESCE(t.subcategory, '') AS sub FROM tools t JOIN categories c ON c.id = t.category_id
          WHERE t.slug = ? AND ${PUBLIC_TOOL}`,
      )
      .bind(tool)
      .first<{ slug: string; sub: string }>();
    return !!r && toolPath({ slug: tool, categorySlug: r.slug, subcategory: r.sub }) === path;
  }
  const { results } = await db
    .prepare(
      `SELECT DISTINCT COALESCE(t.subcategory, '') AS sub FROM tools t JOIN categories c ON c.id = t.category_id
        WHERE c.slug = ? AND ${PUBLIC_TOOL}`,
    )
    .bind(category)
    .all<{ sub: string }>();
  return results.some((r) => subcategorySlug(r.sub) === sub) && categoryPath(category) !== path;
}

type Reacher = { reachable(url: string): Promise<boolean> };

/** Whether each source and external link answers now (network only; at most 10 URLs). */
export async function reachability(r: Reacher, md: string, sources: Source[]) {
  const body = md.split(`\n## ${SOURCES_HEADING}\n`)[0]!;
  const external = [...body.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => m[1]!);
  const out: Record<string, boolean> = {};
  for (const u of [...new Set([...sources.map((s) => s.url), ...external])].slice(0, 10))
    out[u] = u.startsWith("https://") ? await r.reachable(u) : false;
  return out;
}

/** A Reacher that answers from results measured earlier (no network). */
export const stored = (map: Record<string, boolean>): Reacher => ({
  reachable: async (u: string) => map[u] === true,
});

export async function gatherCheckInputs(
  db: D1DatabaseLike,
  researcher: Reacher,
  i: {
    runId: string;
    /** The draft being re-checked or regenerated: it does not count as its own duplicate. */
    postId: string | null;
    md: string;
    slug: string;
    sources: Source[];
    pick: Pick;
    now: Date;
  },
) {
  const reachable = await reachability(researcher, i.md, i.sources);
  const corpus = await loadCorpus(db, i.now, i.runId);
  // Wording overlap is checked only against posts on the same subject (2+ shared significant words in title/keyword),
  // plus the 5 most recent (for the heading-template check). Comparing every post would grow the CPU cost with each
  // new post, and Workers Free allows 10 ms per invocation.
  const topic = significantWords(titleKey(`${i.pick.title} ${i.pick.main_keyword}`));
  const related = (t: string | null) =>
    [...significantWords(titleKey(t ?? ""))].filter((w) => topic.has(w)).length >= 2;
  const picked = (
    await all<{ slug: string; title: string; main_keyword: string | null }>(
      db,
      "SELECT slug, title, main_keyword FROM blog_posts WHERE slug <> ? AND id <> ? AND (run_id IS NULL OR run_id <> ?) ORDER BY updated_at DESC LIMIT 500",
      i.slug,
      i.postId ?? "",
      i.runId,
    )
  )
    .map((p, n) => ({
      slug: p.slug,
      related: related(`${p.title} ${p.main_keyword ?? ""}`),
      recent: n < 5,
    }))
    .filter((p) => p.related || p.recent)
    .slice(0, 25);
  // Related posts: compared by wording. The 5 most recent unrelated ones: by headings only (template check).
  const isRelated = new Map(picked.map((p) => [p.slug, p.related]));
  const others = picked.length
    ? await all<{ slug: string; body_md: string }>(
        db,
        `SELECT slug, body_md FROM blog_posts WHERE slug IN (${picked.map(() => "?").join(",")})`,
        ...picked.map((p) => p.slug),
      )
    : [];
  let recentNews: string[] = [];
  try {
    // Only news on the same subject can be rewritten news (same rule, same reason).
    recentNews = (
      await all<{ title: string | null; summary: string | null }>(
        db,
        "SELECT title, summary FROM news_articles WHERE status = 'published' AND published_at >= ?",
        new Date(i.now.getTime() - 30 * 86_400_000).toISOString(),
      )
    )
      .filter((r) => related(r.title))
      .map((r) => r.summary ?? "")
      .filter(Boolean);
  } catch (e) {
    if (!/no such (table|column)/i.test(e instanceof Error ? e.message : String(e))) throw e;
  }
  return {
    reachable,
    publicPaths: await publicPathsOf(db, i.md),
    slugTaken: !!(await db
      .prepare("SELECT 1 FROM blog_posts WHERE slug = ? AND id <> ?")
      .bind(i.slug, i.postId ?? "")
      .first()),
    // An existing draft's topic was accepted when it was created; it is not its own duplicate.
    duplicate: i.postId ? null : duplicateReason(i.pick.title, i.pick.main_keyword, corpus),
    otherPosts: others.map((p) => ({
      slug: p.slug,
      body: isRelated.get(p.slug) ? p.body_md : "",
      headings: headings(p.body_md),
    })),
    recentNews,
  };
}
