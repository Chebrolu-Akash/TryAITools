// Browser client for /api/search: a small JSON endpoint answered by the Worker's gate (src/static/gate.ts) without loading
// the React server, so searches stay cheap even on a freshly started Worker.
import type { SiteSearchData } from "@/static/search";
import type { ToolsPageData, ToolsQuery } from "./views";

export const SEARCH_PATH = "/api/search";

export const searchUrl = (q: Partial<ToolsQuery>) => {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.category) p.set("category", q.category);
  if (q.pricing && q.pricing !== "all") p.set("pricing", q.pricing);
  if (q.tag) p.set("tag", q.tag);
  if (q.page && q.page > 1) p.set("page", String(q.page));
  const s = p.toString();
  return s ? `${SEARCH_PATH}?${s}` : SEARCH_PATH;
};

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: signal ?? null,
  });
  if (!res.ok) throw new Error(`search failed: ${res.status}`);
  return (await res.json()) as T;
}

export const searchTools = (q: Partial<ToolsQuery>, signal?: AbortSignal) =>
  get<ToolsPageData>(searchUrl(q), signal);

/** The navbar search: tools, categories, agents, learning resources, gadgets, news and articles. */
export const searchSite = (q: string, signal?: AbortSignal) =>
  get<SiteSearchData>(`${SEARCH_PATH}?${new URLSearchParams({ scope: "site", q })}`, signal);
