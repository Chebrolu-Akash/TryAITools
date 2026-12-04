// SERVER ONLY. Article-page text for feed items whose RSS/Atom text is only a teaser (see docs/ai-news.md, "Article pages").
// Used by ingest.ts only when the feed text is below the summary minimum and NEWS_ARTICLE_FETCH is "1" (preview first).
//
// Rules, in order; any failure means the item is skipped, never summarised from guesswork:
//   1. robots.txt of the article's own host must allow our user agent (or "*") AND must not refuse Google-Extended by
//      name (robotsAllows). Google-Extended being allowed is never enough on its own.
//   2. One GET, our user agent, a strict timeout, HTML only, at most `maxBytes` read, and the final URL must stay on the
//      same host (a redirect elsewhere is not followed further).
//   3. Publisher restrictions: X-Robots-Tag or <meta name="robots"|"tryaitools-newsbot"> with noai, nosnippet or none.
//   4. Extraction without a DOM: JSON-LD articleBody first, else the <article> (or <main>) element with navigation,
//      headers, footers, asides, forms and media removed. Cheap string scans keep CPU low on Workers Free.
//   5. Validation: enough words, and the text must mention the headline's key words (not a cookie wall or a hub page).
import { significantWords, titleKey } from "./dedupe";
import { decodeEntities, htmlToText } from "./feed";
import { NEWS_USER_AGENT, robotsAllows } from "./robots";

export type ArticleLimits = {
  timeoutMs: number;
  /** Bytes of HTML read at most; the rest of the download is cancelled. */
  maxBytes: number;
  /** Characters of article text kept (the summariser reads no more than this). */
  maxChars: number;
  /** Words the extracted text must have. */
  minWords: number;
};
export const ARTICLE_LIMITS: ArticleLimits = {
  timeoutMs: 8_000,
  maxBytes: 600_000,
  maxChars: 6_000,
  minWords: 120,
};

export type ArticleStage = "robots" | "fetch" | "parse" | "validate";
export type ArticleResult =
  | {
      ok: true;
      text: string;
      words: number;
      bytes: number;
      via: "json-ld" | "article" | "main";
      parseMs: number;
    }
  | { ok: false; stage: ArticleStage; message: string; retryable: boolean; parseMs?: number };

const RESTRICTED = /\b(noai|nosnippet|none)\b/i;
const words = (s: string) => (s.match(/\S+/g) ?? []).length;

/** robots.txt per host, fetched once per run: the text, "" when there is none (404), or null when it failed. */
export type RobotsCache = Map<string, Promise<string | null>>;

async function readCappedText(res: Response, max: number): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, max);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  if (size >= max) await reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, max));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.min(c.byteLength, all.length - at));
    all.set(part, at);
    at += part.byteLength;
    if (at >= all.length) break;
  }
  return new TextDecoder().decode(all);
}

function robotsFor(
  host: string,
  doFetch: typeof fetch,
  cache: RobotsCache,
  timeoutMs: number,
): Promise<string | null> {
  let p = cache.get(host);
  if (!p) {
    p = (async () => {
      try {
        const res = await doFetch(`https://${host}/robots.txt`, {
          headers: { "user-agent": NEWS_USER_AGENT, accept: "text/plain" },
          redirect: "follow",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status >= 500) return null; // server error: treat as disallowed for this run (RFC 9309)
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return ""; // no robots.txt: everything allowed
        }
        return await readCappedText(res, 64_000);
      } catch {
        return null;
      }
    })();
    cache.set(host, p);
  }
  return p;
}

/** The text between the first `<tag` and the last `</tag>`, or null. */
function element(html: string, tag: string): string | null {
  const open = html.search(new RegExp(`<${tag}[\\s>]`, "i"));
  if (open < 0) return null;
  const close = Math.max(
    html.lastIndexOf(`</${tag}>`),
    html.lastIndexOf(`</${tag.toUpperCase()}>`),
  );
  return close > open ? html.slice(open, close) : null;
}

const NOISE =
  /<(nav|header|footer|aside|form|button|svg|noscript|template|iframe|video|audio|select|dialog)\b[\s\S]*?<\/\1>/gi;

function articleBodyFromJsonLd(html: string): string | null {
  if (!html.includes('"articleBody"')) return null; // cheap check before scanning every script block
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(html)) && n++ < 6) {
    try {
      const data: unknown = JSON.parse(m[1]!);
      const stack: unknown[] = [data];
      while (stack.length) {
        const v = stack.pop();
        if (Array.isArray(v)) stack.push(...v);
        else if (v && typeof v === "object") {
          const body = (v as Record<string, unknown>)["articleBody"];
          if (typeof body === "string" && body.trim()) return body;
          const graph = (v as Record<string, unknown>)["@graph"];
          if (graph) stack.push(graph);
        }
      }
    } catch {
      /* invalid JSON-LD: ignore that block */
    }
  }
  return null;
}

/** Cuts text to at most `max` characters at a sentence or paragraph end. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "));
  return (end > max * 0.6 ? cut.slice(0, end + 1) : cut).trim();
}

/** Extraction only (no network), exported for tests. */
export function extractArticle(
  html: string,
  title: string,
  limits: ArticleLimits = ARTICLE_LIMITS,
): ArticleResult {
  const t0 = performance.now();
  const done = (r: ArticleResult): ArticleResult => ({ ...r, parseMs: performance.now() - t0 });

  const metas = html.match(/<meta[^>]+name=["'](?:robots|tryaitools-newsbot)["'][^>]*>/gi) ?? [];
  if (metas.some((m) => RESTRICTED.test(m)))
    return done({
      ok: false,
      stage: "validate",
      message: "publisher meta robots restricts use (noai/nosnippet/none)",
      retryable: false,
    });

  let text: string | null = null;
  let via: "json-ld" | "article" | "main" = "json-ld";
  const ld = articleBodyFromJsonLd(html);
  if (ld) text = htmlToText(decodeEntities(ld));
  if (!text || words(text) < limits.minWords) {
    // One <article> is the story; several are usually teaser cards, so the page's <main> is the better container.
    const articles = (html.match(/<article[\s>]/gi) ?? []).length;
    const region =
      (articles === 1 ? element(html, "article") : null) ??
      element(html, "main") ??
      element(html, "article");
    via = region && /^<article/i.test(region) ? "article" : "main";
    if (!region)
      return done({
        ok: false,
        stage: "parse",
        message: "no <article> or <main> element",
        retryable: false,
      });
    text = htmlToText(region.replace(NOISE, " "));
  }
  // Drop very short lines (menus, share buttons, captions) that survived; keep real sentences.
  text = text
    .split("\n")
    .filter((l) => words(l) >= 6 || /[.!?:]$/.test(l))
    .join("\n");
  const n = words(text);
  if (n < limits.minWords)
    return done({
      ok: false,
      stage: "validate",
      message: `article text has ${n} words (minimum ${limits.minWords})`,
      retryable: false,
    });
  const key = [...significantWords(titleKey(title))];
  // The story's own headline words must appear near the start (a redirect to another story or a hub page fails).
  const head = text.slice(0, 1500).toLowerCase();
  const hits = key.filter((w) => head.includes(w)).length;
  if (key.length >= 2 && hits < Math.max(2, Math.ceil(key.length / 2)))
    return done({
      ok: false,
      stage: "validate",
      message: "page text does not match the headline",
      retryable: false,
    });
  const clipped = clip(text, limits.maxChars);
  return done({
    ok: true,
    text: clipped,
    words: words(clipped),
    bytes: html.length,
    via,
    parseMs: 0,
  });
}

/** Fetches and extracts one article page under the rules above. */
export async function fetchArticleText(
  url: string,
  title: string,
  opts: { fetch?: typeof fetch; robots: RobotsCache; limits?: Partial<ArticleLimits> },
): Promise<ArticleResult> {
  const limits = { ...ARTICLE_LIMITS, ...opts.limits };
  const doFetch = opts.fetch ?? ((i: RequestInfo | URL, init?: RequestInit) => fetch(i, init));
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, stage: "fetch", message: "invalid article URL", retryable: false };
  }
  if (u.protocol !== "https:")
    return { ok: false, stage: "fetch", message: "article URL is not https", retryable: false };

  const robots = await robotsFor(u.host, doFetch, opts.robots, limits.timeoutMs);
  if (robots === null)
    return {
      ok: false,
      stage: "robots",
      message: `robots.txt of ${u.host} unavailable`,
      retryable: true,
    };
  if (!robotsAllows(robots, url))
    return {
      ok: false,
      stage: "robots",
      message: `robots.txt of ${u.host} disallows the article page`,
      retryable: false,
    };

  let res: Response;
  try {
    res = await doFetch(url, {
      headers: { "user-agent": NEWS_USER_AGENT, accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
  } catch (e) {
    return {
      ok: false,
      stage: "fetch",
      message: `article request failed: ${e instanceof Error ? e.message : e}`.slice(0, 200),
      retryable: true,
    };
  }
  const drop = () => res.body?.cancel().catch(() => {});
  if (!res.ok) {
    await drop();
    return {
      ok: false,
      stage: "fetch",
      message: `article answered ${res.status}`,
      retryable: res.status >= 500 || res.status === 429,
    };
  }
  if (res.url) {
    const end = new URL(res.url);
    const path = (x: URL) => x.pathname.replace(/\/+$/, "");
    if (end.host !== u.host || path(end) !== path(u)) {
      await drop();
      return {
        ok: false,
        stage: "fetch",
        message: `article redirected to a different page (${end.host}${end.pathname})`.slice(
          0,
          200,
        ),
        retryable: false,
      };
    }
  }
  if (!/html/i.test(res.headers.get("content-type") ?? "")) {
    await drop();
    return { ok: false, stage: "fetch", message: "article is not HTML", retryable: false };
  }
  const xrt = res.headers.get("x-robots-tag") ?? "";
  if (RESTRICTED.test(xrt)) {
    await drop();
    return {
      ok: false,
      stage: "validate",
      message: "publisher X-Robots-Tag restricts use (noai/nosnippet/none)",
      retryable: false,
    };
  }
  let html: string;
  try {
    html = await readCappedText(res, limits.maxBytes);
  } catch (e) {
    return {
      ok: false,
      stage: "fetch",
      message: `article download failed: ${e instanceof Error ? e.message : e}`.slice(0, 200),
      retryable: true,
    };
  }
  return extractArticle(html, title, limits);
}
