// SERVER ONLY. Fetches the research sources for one topic: public pages only, robots.txt respected (our agent and
// Google's AI opt-out token "Google-Extended", because the text is sent to Gemini), https only, 8 s timeout, 200 KB cap,
// no images. A page that cannot be fetched is simply not a source; too few sources -> the run stops (needs research).
import { robotsAllows } from "@/lib/news/robots";
import { isSafeHttpUrl } from "@/lib/admin/validation";
import { pageText } from "@/lib/tools/review-draft";

export const BLOG_USER_AGENT = "TryAITools-BlogBot/1.0 (+https://tryaitools.io/how-we-review)";
const MAX_BYTES = 200_000;
/** Source text kept per page: enough to ground claims, small enough for the free-tier token budget (~3k tokens). */
export const MAX_SOURCE_CHARS = 12_000;
export const MIN_SOURCE_WORDS = 120;
export const MIN_SOURCES = 3;
/** News topics need at least two independent publishers. */
export const MIN_NEWS_PUBLISHERS = 2;

export type Source = {
  ref: string;
  url: string;
  title: string;
  publisher: string;
  fetched_at: string;
  http_status: number;
  text: string;
};

type Fetch = typeof fetch;

// SSRF guard: only public https hosts by name on the default port. IP literals (v4/v6), localhost and internal-looking names are refused,
// for the first URL and for every redirect hop (redirects are followed by hand, at most MAX_HOPS).
const NOT_PUBLIC =
  /^(localhost|.*\.(localhost|local|internal|lan|home|corp|intranet))$|^[\d.]+$|^\[|:/i;
export const MAX_HOPS = 3;
export function safeTarget(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" && u.port === "" && isSafeHttpUrl(url) && !NOT_PUBLIC.test(u.hostname)
    );
  } catch {
    return false;
  }
}

/** GET/HEAD with manual, re-validated redirects. Each hop is one subrequest. Returns the final response and URL. */
async function go(
  f: Fetch,
  url: string,
  init: { method?: string; accept?: string },
  budget: { used: number },
): Promise<{ res: Response; url: string }> {
  let cur = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!safeTarget(cur))
      throw new Error(`refused non-public or non-https target ${cur.slice(0, 100)}`);
    if (hop) budget.used++;
    const res = await f(cur, {
      method: init.method ?? "GET",
      headers: { "user-agent": BLOG_USER_AGENT, ...(init.accept ? { accept: init.accept } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location) return { res, url: cur };
    await res.body?.cancel();
    cur = new URL(location, cur).toString();
  }
  throw new Error(`more than ${MAX_HOPS} redirects`);
}

async function capped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    n += value.byteLength;
    if (n >= MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }
  const all = new Uint8Array(Math.min(n, MAX_BYTES));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at));
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

export const publisherOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
/** The page's <title>, entities decoded ("Pricing &amp; Plans" -> "Pricing & Plans"). */
export const titleOf = (html: string) =>
  (/<title[^>]*>([^<]{1,300})<\/title>/i.exec(html)?.[1] ?? "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
          )
        : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\s+/g, " ")
    .trim();

/** Fetches with a per-run robots.txt cache. Every call counts its subrequests in `budget.used`. */
export function createResearcher(f: Fetch, budget: { used: number }) {
  // origin -> robots.txt text ("" = no rules), or null = unreadable (5xx/network: disallowed for this run, RFC 9309).
  const robots = new Map<string, string | null>();
  async function allowed(url: string): Promise<boolean> {
    const origin = new URL(url).origin;
    let txt = robots.get(origin);
    if (txt === undefined) {
      budget.used++;
      try {
        const { res: r } = await go(f, `${origin}/robots.txt`, { accept: "text/plain" }, budget);
        txt = r.status >= 500 ? null : r.ok ? await capped(r) : "";
      } catch {
        txt = null;
      }
      robots.set(origin, txt);
    }
    return txt !== null && robotsAllows(txt, url);
  }

  return {
    async fetchSource(
      url: string,
      ref: string,
      now: string,
    ): Promise<{ ok: true; source: Source } | { ok: false; url: string; reason: string }> {
      if (!safeTarget(url)) return { ok: false, url, reason: "not a safe public https URL" };
      if (!(await allowed(url)))
        return { ok: false, url, reason: "robots.txt disallows automated or AI access" };
      budget.used++;
      let res: Response;
      let finalUrl: string;
      try {
        ({ res, url: finalUrl } = await go(
          f,
          url,
          { accept: "text/html,application/xhtml+xml" },
          budget,
        ));
      } catch (e) {
        return {
          ok: false,
          url,
          reason: `fetch failed: ${e instanceof Error ? e.message : e}`.slice(0, 200),
        };
      }
      if (!res.ok) return { ok: false, url, reason: `HTTP ${res.status}` };
      if (!/html/i.test(res.headers.get("content-type") ?? ""))
        return { ok: false, url, reason: "not an HTML page" };
      const html = await capped(res);
      const text = pageText(html).slice(0, MAX_SOURCE_CHARS);
      const words = text.split(/\s+/).filter(Boolean).length;
      if (words < MIN_SOURCE_WORDS)
        return { ok: false, url, reason: `only ${words} words of text` };
      return {
        ok: true,
        source: {
          ref,
          url: finalUrl,
          title: titleOf(html) || publisherOf(finalUrl),
          publisher: publisherOf(finalUrl),
          fetched_at: now,
          http_status: res.status,
          text,
        },
      };
    },
    /** True when the URL answers 2xx/3xx now (HEAD, falling back to GET). Used for the link check. */
    async reachable(url: string): Promise<boolean> {
      if (!safeTarget(url)) return false;
      for (const method of ["HEAD", "GET"]) {
        budget.used++;
        try {
          const { res: r } = await go(f, url, { method }, budget);
          await r.body?.cancel();
          if (r.status < 400) return true;
          if (method === "GET" || ![403, 405, 501].includes(r.status)) return false;
        } catch {
          if (method === "GET") return false;
        }
      }
      return false;
    },
  };
}

/** Sources for a topic, de-duplicated by final URL, in the order given; continues after `existing` (refs S1, S2, ...). */
export async function collect(
  r: ReturnType<typeof createResearcher>,
  urls: string[],
  now: string,
  existing: Source[] = [],
): Promise<{ sources: Source[]; failures: { url: string; reason: string }[] }> {
  const sources: Source[] = [...existing];
  const failures: { url: string; reason: string }[] = [];
  for (const url of [...new Set(urls)]) {
    const got = await r.fetchSource(url, `S${sources.length + 1}`, now);
    if (!got.ok) failures.push({ url: got.url, reason: got.reason });
    else if (!sources.some((s) => s.url === got.source.url)) sources.push(got.source);
  }
  return { sources, failures };
}

/** Why the sources are not enough to write from, or null. `subjectUrl`: the topic's own page (first research URL). */
export function insufficient(sources: Source[], kind: string, subjectUrl?: string): string | null {
  if (sources.length < MIN_SOURCES)
    return `only ${sources.length} usable source(s); at least ${MIN_SOURCES} are required`;
  const publishers = new Set(sources.map((s) => s.publisher));
  if (kind === "news" && publishers.size < MIN_NEWS_PUBLISHERS)
    return `news topics need at least ${MIN_NEWS_PUBLISHERS} independent publishers (found ${publishers.size})`;
  // An article about one tool or one story must be sourced from that tool's site / that story, not only its peers.
  if ((kind === "new_tool" || kind === "news") && subjectUrl) {
    const own = publisherOf(subjectUrl);
    if (!publishers.has(own)) return `no usable source from the subject's own site (${own})`;
  }
  return null;
}
