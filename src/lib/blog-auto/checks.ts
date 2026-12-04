// The 13 mandatory quality gates of an automated blog draft. Pure functions (no I/O): run.ts gathers the inputs
// (link reachability, public internal pages, existing posts, the editor review) and stores the result in
// blog_posts.quality. A draft is eligible for approval only when ALL 13 pass; the editor review (a second Gemini
// call) can fail a gate but can never make a failed code check pass.
import { overlap, shingles, wordCount } from "@/lib/admin/similarity";
import { isSafeHttpUrl } from "@/lib/admin/validation";
import { grounded } from "@/lib/tools/review-draft";
import { MIN_SOURCES } from "./research";
import type { Source } from "./research";
import { CATEGORY_SLUGS, SEARCH_INTENTS } from "./settings";
import type { Article, EditorReview } from "./write";
import { FAQ_HEADING, SOURCES_HEADING, canonicalFor } from "./write";

export const GATES = [
  ["originality", "Topic originality / duplicate check"],
  ["facts", "Factual verification"],
  ["sources", "Sources present and accessible"],
  ["unsupported", "No unsupported statistics or claims"],
  ["length", "Appropriate article length"],
  ["structure", "Good structure and headings"],
  ["intro_conclusion", "Useful introduction and conclusion"],
  ["links", "Working internal and external links"],
  ["seo", "SEO metadata completed"],
  ["repetition", "No excessive repetition"],
  ["copying", "No plagiarism or excessive source copying"],
  ["useful", "Human-readable and useful content"],
  ["category", "Category correctly assigned"],
] as const;
export type GateId = (typeof GATES)[number][0];
export type GateResult = { id: GateId; label: string; pass: boolean; details: string[] };
export type Quality = { passed: boolean; score: number; gates: GateResult[]; checked_at: string };

export const LIMITS = {
  // Target 1,200-1,600 (the writer is asked for that); the gate allows a margin either side.
  words: [1100, 2000],
  intro: [60, 180],
  conclusion: [50, 200],
  excerpt: [120, 300],
  seoTitle: [30, 60],
  meta: [120, 160],
  h2: [4, 12],
  faqs: [3, 6],
  internalLinks: 3,
  maxKeywordDensity: 0.025,
  /** Share of the article's 3-word sequences found in another post / recent news. */
  maxPostOverlap: 0.25,
  maxNewsOverlap: 0.2,
  /** Share of the article's 8-word sequences found in one source, and the longest verbatim run (words). */
  maxSourceOverlap: 0.08,
  maxVerbatimRun: 20,
  maxGrade: 12,
  maxGradeComparison: 13,
  editorMin: 4,
} as const;

export type CheckInput = {
  article: Article;
  md: string;
  title: string;
  slug: string;
  canonical: string;
  mainKeyword: string;
  searchIntent: string;
  category: string;
  sources: Source[];
  /** url -> reachable now (HEAD/GET 2xx-3xx) for every source and external link. */
  reachable: Record<string, boolean>;
  /** Internal paths linked by the article that are public pages right now. */
  publicPaths: Set<string>;
  slugTaken: boolean;
  /** Recomputed topic duplicate reason at check time (null = original). */
  duplicate: string | null;
  otherPosts: { slug: string; body: string; headings: string[] }[];
  recentNews: string[];
  editor: EditorReview | null;
  now: string;
};

// ------------------------------------------------------------------------------------------- text helpers
const SECTION = (md: string, heading: string) => {
  const at = md.indexOf(`\n## ${heading}\n`);
  return at < 0 ? md : md.slice(0, at);
};
/** The article prose: no source list, link targets removed, markdown marks stripped. */
export function prose(md: string): string {
  return SECTION(md, SOURCES_HEADING)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>]/g, "")
    .trim();
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
export const sentences = (s: string) =>
  s
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Words and whole figures ("$9", "30%", "4.5") of a text, for evidence matching. */
const evTokens = (s: string) =>
  (s.toLowerCase().match(/[$€£₹]?\d[\d,.]*%?|[a-z0-9]+/g) ?? []).map((t) =>
    t.replace(/,/g, "").replace(/\.$/, ""),
  );
// Token index of each source (positions of every token), built once per source text: the near-verbatim search starts
// only where the quote's first token occurs, so a failing quote costs little CPU (Workers Free: 10 ms per invocation).
const INDEX = new Map<string, { t: string[]; at: Map<string, number[]> }>();
function indexOf(source: string) {
  let x = INDEX.get(source);
  if (!x) {
    const t = evTokens(source);
    const at = new Map<string, number[]>();
    t.forEach((w, i) => (at.get(w) ?? at.set(w, []).get(w)!).push(i));
    if (INDEX.size > 24) INDEX.clear();
    INDEX.set(source, (x = { t, at }));
  }
  return x;
}
/**
 * The evidence quote is in the source verbatim, or near-verbatim: all of its words and figures in the same order, with
 * at most 2 other words between consecutive ones (a web page's layout, line breaks, labels). Needs 4+ tokens.
 * A quote stitched from fragments ("a … b") counts only if EVERY fragment (3+ words) is in the source, in that order.
 */
export function evidenceIn(quote: string, source: string): boolean {
  const parts = quote
    .split(/\s*(?:\.{3}|…)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    if (parts.some((p) => p.split(/\s+/).length < 3)) return false;
    let from = 0;
    for (const p of parts) {
      const at = locate(p, source, from);
      if (at < 0) return false;
      from = at;
    }
    return true;
  }
  return locate(quote, source, 0) >= 0;
}
/**
 * Token position where the passage starts at or after `from`, or -1. 3 words: contiguous only. 4+ words: up to 2 other
 * words may sit between consecutive ones (page layout).
 */
function locate(passage: string, source: string, from: number): number {
  const q = evTokens(passage);
  const { t, at } = indexOf(source);
  if (q.length < 3) return -1;
  const reach = q.length >= 4 ? 3 : 1;
  for (const s of at.get(q[0]!) ?? []) {
    if (s < from) continue;
    let k = 1;
    let pos = s;
    while (k < q.length) {
      let found = -1;
      for (let j = pos + 1; j <= pos + reach && j < t.length; j++)
        if (t[j] === q[k]) {
          found = j;
          break;
        }
      if (found < 0) break;
      pos = found;
      k++;
    }
    if (k === q.length) return s;
  }
  return -1;
}
const STOP = new Set(
  "a an and are as at be by for from has have in into is it its of on or that the their this to with can will was were you your".split(
    " ",
  ),
);
const keyWords = (s: string) => new Set(tokens(s).filter((w) => w.length > 2 && !STOP.has(w)));
/**
 * The claim is stated in one sentence of the article: in its own words or a close paraphrase — at least 70 % of its key
 * words and every one of its figures in the same sentence.
 */
export function statedIn(claim: string, bodySentences: string[]): boolean {
  const k = keyWords(claim);
  const nums = numbersIn(claim);
  if (!k.size) return false;
  return bodySentences.some((s) => {
    const w = keyWords(s);
    const sn = new Set(numbersIn(s));
    return [...k].filter((x) => w.has(x)).length / k.size >= 0.7 && nums.every((n) => sn.has(n));
  });
}
const headingsOf = (md: string, level: number) =>
  md
    .split("\n")
    .filter((l) => l.startsWith(`${"#".repeat(level)} `))
    .map((l) => l.slice(level + 1).trim());
const jaccard = (a: string[], b: string[]) => {
  const x = new Set(a.flatMap(tokens));
  const y = new Set(b.flatMap(tokens));
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / (x.size + y.size - n);
};
function nGrams(words: string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i + n <= words.length; i++) out.push(words.slice(i, i + n).join(" "));
  return out;
}
/** Numbers, percentages, amounts and years in a text ("$20", "4.5", "30%", "2026", "1,000"). */
export const numbersIn = (s: string) =>
  [...s.matchAll(/(?:[$€£₹]\s?)?\d[\d,]*(?:\.\d+)?\s?%?/g)].map((m) =>
    m[0].replace(/[\s,]/g, "").replace(/\.$/, ""),
  );
const syllables = (w: string) =>
  Math.max(
    1,
    (
      w
        .toLowerCase()
        .replace(/e$/, "")
        .match(/[aeiouy]+/g) ?? []
    ).length,
  );
/** Flesch-Kincaid grade level. */
export function grade(text: string): number {
  // A line without end punctuation (heading, FAQ question, list item) is its own sentence, not glued to the next one.
  const s = Math.max(1, sentences(text.replace(/([^.!?:\n])\n/g, "$1.\n")).length);
  const w = tokens(text);
  if (!w.length) return 0;
  const syl = w.reduce((n, x) => n + syllables(x), 0);
  return 0.39 * (w.length / s) + 11.8 * (syl / w.length) - 15.59;
}
const linksIn = (md: string) =>
  [...SECTION(md, SOURCES_HEADING).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);

// ------------------------------------------------------------------------------------------- the gates
export function runChecks(i: CheckInput): Quality {
  const a = i.article;
  const body = prose(i.md);
  const words = wordCount(body);
  const fails: Record<GateId, string[]> = Object.fromEntries(
    GATES.map(([id]) => [id, []]),
  ) as unknown as Record<GateId, string[]>;
  const bySource = new Map(i.sources.map((s) => [s.ref, s]));
  const ed = i.editor;
  if (!ed)
    for (const g of ["originality", "intro_conclusion", "useful", "category", "facts"] as const)
      fails[g].push("editor review unavailable");

  // 1. originality
  if (i.duplicate) fails.originality.push(i.duplicate);
  const mine = shingles(body);
  for (const p of i.otherPosts) {
    const o = overlap(mine, shingles(prose(p.body)));
    if (o > LIMITS.maxPostOverlap)
      fails.originality.push(`${Math.round(o * 100)}% of its wording matches /blog/${p.slug}`);
  }
  const news = shingles(i.recentNews.join("\n"));
  const no = overlap(mine, news);
  if (no > LIMITS.maxNewsOverlap)
    fails.originality.push(
      `${Math.round(no * 100)}% of its wording matches recent AI News summaries`,
    );
  if (ed && ed.originality < LIMITS.editorMin)
    fails.originality.push(`editor: originality ${ed.originality}/5`);

  // 2. factual verification. Every claim must be traceable: its evidence quote is (near-)verbatim in its source, every
  // figure in the claim occurs in that source, and the article states it — in the claim's words or a close paraphrase
  // (same key words and the same figures in one sentence). Wording may differ; evidence and figures may not.
  const bodySentences = sentences(body);
  if (a.claims.length === 0)
    fails.facts.push("no sourced claims: the article states nothing it can back up");
  for (const c of a.claims) {
    const src = bySource.get(c.source.trim());
    if (!src)
      fails.facts.push(`claim cites unknown source "${c.source}": ${c.sentence.slice(0, 80)}`);
    else {
      if (!evidenceIn(c.quote, src.text))
        fails.facts.push(`quote not found in ${src.ref}: "${c.quote.slice(0, 80)}"`);
      const srcNumbers = new Set(numbersIn(src.text));
      for (const n of numbersIn(c.sentence))
        if (!srcNumbers.has(n))
          fails.facts.push(`"${n}" in a claim is not in ${src.ref}: ${c.sentence.slice(0, 80)}`);
    }
    if (!statedIn(c.sentence, bodySentences))
      fails.facts.push(`claimed sentence is not in the article: ${c.sentence.slice(0, 80)}`);
  }
  // Every product a comparison title names ("A vs B vs C") must be in the sources (seen on real output: a product named
  // in the title whose pages could not be fetched, covered by nothing).
  for (const name of titleSubjects(i.title))
    if (!i.sources.some((s) => squash(s.text).includes(name) || squash(s.title).includes(name)))
      fails.facts.push(`the title names "${name}", which no source covers`);
  if (ed) for (const c of ed.accuracy_concerns) fails.facts.push(`editor: ${c.slice(0, 160)}`);

  // 3. sources present and accessible
  if (i.sources.length < MIN_SOURCES)
    fails.sources.push(`${i.sources.length} source(s); at least ${MIN_SOURCES} required`);
  for (const s of i.sources)
    if (i.reachable[s.url] !== true) fails.sources.push(`not reachable now: ${s.url}`);
  const cited = new Set(a.claims.map((c) => c.source.trim()));
  for (const s of i.sources)
    if (!cited.has(s.ref)) fails.sources.push(`${s.ref} is listed but no claim uses it`);

  // 4. unsupported numbers / dates: every figure in the prose must occur in a grounded claim quote or a source.
  const groundedQuotes = a.claims.filter(
    (c) =>
      bySource.get(c.source.trim()) && evidenceIn(c.quote, bySource.get(c.source.trim())!.text),
  );
  const supported = new Set([
    ...groundedQuotes.flatMap((c) => numbersIn(c.quote)),
    ...i.sources.flatMap((s) => numbersIn(s.text)),
  ]);
  const figures = [...new Set(numbersIn(body))];
  for (const n of figures)
    if (!supported.has(n)) fails.unsupported.push(`"${n}" does not appear in any source`);
  const quoted = [...body.matchAll(/"([^"]{20,})"/g)].map((m) => m[1]!);
  for (const q of quoted)
    if (!i.sources.some((s) => grounded(q, s.text)))
      fails.unsupported.push(`quotation not found in the sources: "${q.slice(0, 60)}"`);

  // 5. length
  const intro = wordCount(a.intro);
  const concl = wordCount(a.conclusion);
  const ex = a.excerpt.trim().length;
  if (words < LIMITS.words[0] || words > LIMITS.words[1])
    fails.length.push(`${words} words (${LIMITS.words.join("-")})`);
  if (intro < LIMITS.intro[0] || intro > LIMITS.intro[1])
    fails.length.push(`introduction ${intro} words (${LIMITS.intro.join("-")})`);
  if (concl < LIMITS.conclusion[0] || concl > LIMITS.conclusion[1])
    fails.length.push(`conclusion ${concl} words (${LIMITS.conclusion.join("-")})`);
  if (ex < LIMITS.excerpt[0] || ex > LIMITS.excerpt[1])
    fails.length.push(`excerpt ${ex} characters (${LIMITS.excerpt.join("-")})`);

  // 6. structure and headings
  const lines = i.md.split("\n");
  if (lines.some((l) => /^#\s/.test(l)))
    fails.structure.push("the body has an H1 (the title is the only H1)");
  const h2 = headingsOf(i.md, 2);
  if (h2.length < LIMITS.h2[0] || h2.length > LIMITS.h2[1])
    fails.structure.push(`${h2.length} H2 headings (${LIMITS.h2.join("-")})`);
  let seenH2 = false;
  const blocks = i.md.split(/\n\n+/);
  blocks.forEach((b, k) => {
    if (b.startsWith("## ")) seenH2 = true;
    if (b.startsWith("### ") && !seenH2)
      fails.structure.push(`H3 before any H2: ${b.slice(4, 60)}`);
    if (
      /^#{2,3} /.test(b) &&
      (k === blocks.length - 1 || /^#{2,3} /.test(blocks[k + 1]!)) &&
      !b.startsWith(`## ${FAQ_HEADING}`)
    )
      fails.structure.push(`empty section: ${b.replace(/^#+ /, "").slice(0, 60)}`);
  });
  if (new Set(h2.map((h) => h.toLowerCase())).size !== h2.length)
    fails.structure.push("duplicate H2 headings");
  if (a.faqs.length < LIMITS.faqs[0] || a.faqs.length > LIMITS.faqs[1])
    fails.structure.push(`${a.faqs.length} FAQ entries (${LIMITS.faqs.join("-")})`);

  // 7. introduction and conclusion
  const kw = i.mainKeyword.toLowerCase().trim();
  if (kw && !a.intro.toLowerCase().includes(kw))
    fails.intro_conclusion.push("the introduction does not mention the main keyword");
  if (ed && ed.intro < LIMITS.editorMin)
    fails.intro_conclusion.push(`editor: introduction ${ed.intro}/5`);
  if (ed && ed.conclusion < LIMITS.editorMin)
    fails.intro_conclusion.push(`editor: conclusion ${ed.conclusion}/5`);

  // 8. links: internal ones resolve to public pages; external ones are safe https and reachable.
  const links = linksIn(i.md);
  const internal = links.filter((l) => l.startsWith("/"));
  const external = [...links.filter((l) => !l.startsWith("/")), ...i.sources.map((s) => s.url)];
  if (new Set(internal).size < LIMITS.internalLinks)
    fails.links.push(
      `${new Set(internal).size} internal link(s); at least ${LIMITS.internalLinks}`,
    );
  for (const l of internal)
    if (!i.publicPaths.has(l.split(/[?#]/)[0]!))
      fails.links.push(`internal link is not a public page: ${l}`);
  for (const l of new Set(external)) {
    if (!l.startsWith("https://") || !isSafeHttpUrl(l))
      fails.links.push(`unsafe or non-https link: ${l.slice(0, 100)}`);
    else if (i.reachable[l] !== true) fails.links.push(`broken link: ${l.slice(0, 100)}`);
  }

  // 9. SEO metadata
  const st = a.seo_title.trim().length;
  const md = a.meta_description.trim().length;
  if (st < LIMITS.seoTitle[0] || st > LIMITS.seoTitle[1])
    fails.seo.push(`SEO title ${st} characters (${LIMITS.seoTitle.join("-")})`);
  if (md < LIMITS.meta[0] || md > LIMITS.meta[1])
    fails.seo.push(`meta description ${md} characters (${LIMITS.meta.join("-")})`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(i.slug) || i.slug.length > 60)
    fails.seo.push(`invalid slug "${i.slug}"`);
  if (i.slugTaken) fails.seo.push(`slug "${i.slug}" is already used`);
  if (i.canonical !== canonicalFor(i.slug))
    fails.seo.push("canonical URL is not this post's own URL");
  if (!kw) fails.seo.push("main keyword missing");
  if (!(SEARCH_INTENTS as readonly string[]).includes(i.searchIntent))
    fails.seo.push("search intent missing");
  if (!i.title.trim()) fails.seo.push("title missing");
  if (kw) {
    const kwWords = tokens(kw);
    const hits = nGrams(tokens(body), kwWords.length).filter((g) => g === kwWords.join(" ")).length;
    const density = (hits * kwWords.length) / Math.max(1, words);
    if (density > LIMITS.maxKeywordDensity)
      fails.seo.push(`keyword stuffing: "${kw}" is ${(density * 100).toFixed(1)}% of the words`);
    if (!`${i.title} ${a.seo_title}`.toLowerCase().includes(kw))
      fails.seo.push("main keyword not in the title or SEO title");
    if (!h2.some((h) => tokens(h).some((w) => kwWords.includes(w))))
      fails.seo.push("no H2 relates to the main keyword");
  }

  // 10. repetition
  const seen = new Map<string, number>();
  for (const s of sentences(body)) {
    const k = tokens(s).join(" ");
    if (k.split(" ").length >= 6) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const [s, n] of seen)
    if (n > 1) fails.repetition.push(`sentence repeated ${n}×: ${s.slice(0, 80)}`);
  const grams = new Map<string, number>();
  for (const g of nGrams(tokens(body), 4)) grams.set(g, (grams.get(g) ?? 0) + 1);
  for (const [g, n] of grams)
    if (n > 5 && g !== tokens(kw).join(" ")) fails.repetition.push(`phrase "${g}" used ${n} times`);
  const openings = new Map<string, number>();
  for (const p of body.split(/\n\n+/)) {
    const o = tokens(p).slice(0, 3).join(" ");
    if (o.split(" ").length === 3) openings.set(o, (openings.get(o) ?? 0) + 1);
  }
  for (const [o, n] of openings)
    if (n > 2) fails.repetition.push(`${n} paragraphs start with "${o}"`);
  for (const p of i.otherPosts.slice(0, 5))
    if (p.headings.length && jaccard(h2, p.headings) >= 0.5)
      fails.repetition.push(`same heading template as /blog/${p.slug}`);

  // 11. copying: 8-word sequences shared with one source, and the longest verbatim run.
  const mine8 = nGrams(tokens(body), 8);
  for (const s of i.sources) {
    const theirs = new Set(nGrams(tokens(s.text), 8));
    let hit = 0;
    let run = 0;
    let longest = 0;
    for (const g of mine8) {
      if (theirs.has(g)) {
        hit++;
        run++;
        longest = Math.max(longest, run + 7);
      } else run = 0;
    }
    const share = mine8.length ? hit / mine8.length : 0;
    if (share > LIMITS.maxSourceOverlap)
      fails.copying.push(`${Math.round(share * 100)}% of the wording is copied from ${s.ref}`);
    if (longest > LIMITS.maxVerbatimRun)
      fails.copying.push(`${longest}-word passage copied verbatim from ${s.ref}`);
  }

  // 12. human-readable and useful
  const g = grade(body);
  // Technical tool comparisons name products and features, which reads harder; they get one grade more.
  const maxGrade = gradeLimit(i.category);
  if (g > maxGrade) fails.useful.push(`reading grade ${g.toFixed(1)} (max ${maxGrade})`);
  if (ed && ed.usefulness < LIMITS.editorMin)
    fails.useful.push(`editor: usefulness ${ed.usefulness}/5`);
  if (ed && ed.readability < 3) fails.useful.push(`editor: readability ${ed.readability}/5`);

  // 13. category
  if (!(CATEGORY_SLUGS as readonly string[]).includes(i.category))
    fails.category.push(`unknown category "${i.category}"`);
  if (ed && !ed.category_ok)
    fails.category.push(`editor: category does not fit (${ed.reasons.slice(0, 120)})`);

  const gates: GateResult[] = GATES.map(([id, label]) => ({
    id,
    label,
    pass: fails[id].length === 0,
    details: fails[id].slice(0, 10),
  }));
  const passedCount = gates.filter((x) => x.pass).length;
  const edAvg = ed
    ? (ed.usefulness + ed.originality + ed.intro + ed.conclusion + ed.readability) / 25
    : 0;
  return {
    passed: passedCount === GATES.length,
    score: Math.round((passedCount / GATES.length) * 80 + edAvg * 20),
    gates,
    checked_at: i.now,
  };
}

/** Reading-grade limit: technical tool comparisons name products and features, which reads harder; one grade more. */
export const gradeLimit = (category: string) =>
  category === "tool-comparisons" ? LIMITS.maxGradeComparison : LIMITS.maxGrade;

/** Lower-case letters and digits only ("Rank Math" -> "rankmath"), for matching product names across spellings. */
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** Product names of a comparison title "A vs B vs C: subtitle" (squashed; a trailing "AI" dropped). Else none. */
export function titleSubjects(title: string): string[] {
  const head = title.split(/[:?|–—]/)[0]!;
  if (!/\s+vs\.?\s+/i.test(head)) return [];
  return head
    .split(/\s+vs\.?\s+/i)
    .map((n) => squash(n.trim().replace(/\s+ai$/i, "")))
    .filter((n) => n.length >= 3);
}
