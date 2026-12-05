// Server functions the public routes call from their loaders. They run on the server (SSR and client navigations alike),
// read only what the page needs (src/lib/catalog/reader.ts), and return only public fields.
import { notFound, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { toolPath } from "@/lib/urls";
import { getReader } from "./reader";
import {
  normalizeToolsQuery,
  subcategoryBySlug,
  subcategoryIndexable,
  type ToolsQuery,
} from "./views";

export type { BrowseCategory, ToolsPageData } from "./views";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugInput = (v: unknown) => {
  if (typeof v !== "string" || v.length > 120 || !SLUG.test(v)) throw notFound();
  return v;
};
/** A query string to carry over on a redirect: "" or "?…" (bounded; never a path or another host). */
const searchInput = (v: unknown) =>
  typeof v === "string" && v.startsWith("?") && v.length > 1 ? v.slice(0, 500) : "";
const toolsQueryInput = (v: unknown): ToolsQuery =>
  normalizeToolsQuery(v && typeof v === "object" ? (v as Partial<ToolsQuery>) : {});

/** Counts and category links for the layout, hero and about page. */
export const fetchSiteSummary = createServerFn({ method: "GET" }).handler(async () =>
  (await getReader()).summary(),
);

/** Category overview for the home page and /categories, plus the featured logo loop. */
export const fetchBrowse = createServerFn({ method: "GET" }).handler(async () =>
  (await getReader()).browse(),
);

/** One page (48) of /tools, searched and filtered on the server. */
export const fetchToolsPage = createServerFn({ method: "GET" })
  .validator(toolsQueryInput)
  .handler(async ({ data }) => (await getReader()).toolsPage(data));

export const fetchCategory = createServerFn({ method: "GET" })
  .validator(slugInput)
  .handler(async ({ data: slug }) => {
    const page = await (await getReader()).categoryPage(slug);
    if (!page) throw notFound();
    return page;
  });

/** A subcategory page: its category's page narrowed to one subcategory (404 when that subcategory has no tools). */
export const fetchSubcategory = createServerFn({ method: "GET" })
  .validator((v: unknown) => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { category: slugInput(o["category"]), sub: slugInput(o["sub"]) };
  })
  .handler(async ({ data }) => {
    const page = await (await getReader()).categoryPage(data.category);
    const sub = page && subcategoryBySlug(page, data.sub);
    if (!page || !sub) throw notFound();
    return { ...page, sub, subIndexable: subcategoryIndexable(page, sub.count) };
  });

/**
 * A tool page. A retired slug, or a tool requested under another category/subcategory than its own, is answered with
 * one 301 to the canonical URL (`at`: the path that was requested).
 */
export const fetchToolPage = createServerFn({ method: "GET" })
  .validator((v: unknown) => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return {
      slug: slugInput(o["slug"]),
      at: typeof o["at"] === "string" ? o["at"] : "",
      search: searchInput(o["search"]),
    };
  })
  .handler(async ({ data }) => {
    const page = await (await getReader()).toolPage(data.slug);
    if (!page) throw notFound();
    if ("redirect" in page) throw redirect({ href: page.redirect + data.search, statusCode: 301 });
    const canonical = toolPath(page.tool);
    if (data.at !== canonical) throw redirect({ href: canonical + data.search, statusCode: 301 });
    return page;
  });

/** Old /tools/<slug>: 301 to the canonical tool URL (current or retired slug), else 404. */
export const fetchToolPlace = createServerFn({ method: "GET" })
  .validator((v: unknown) => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { slug: slugInput(o["slug"]), search: searchInput(o["search"]) };
  })
  .handler(async ({ data }) => {
    const to = await (await getReader()).toolPlace(data.slug);
    if (!to) throw notFound();
    throw redirect({ href: to + data.search, statusCode: 301 });
  });

/** Old /categories/<slug>[?sub=<name>]: 301 to the category or subcategory URL, else 404. */
export const fetchCategoryPlace = createServerFn({ method: "GET" })
  .validator((v: unknown) => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const sub = typeof o["sub"] === "string" ? o["sub"].slice(0, 120) : undefined;
    return { slug: slugInput(o["slug"]), sub, search: searchInput(o["search"]) };
  })
  .handler(async ({ data }) => {
    const to = await (await getReader()).categoryPlace(data.slug, data.sub);
    if (!to) throw notFound();
    throw redirect({ href: to + data.search, statusCode: 301 });
  });
