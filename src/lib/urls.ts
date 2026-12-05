// The only place public catalogue URLs are built (docs/url-architecture.md):
//   category     /<category-slug>
//   subcategory  /<category-slug>/<subcategory-slug>
//   tool         /<category-slug>/<subcategory-slug>/<tool-slug>   (the tool's PRIMARY category and subcategory)
// Category and tool slugs are stored in D1 and never change in the Admin. Subcategories are stored by name; their slug is
// derived here and is stable because the Admin cannot rename or remove a subcategory that still has tools.

/** First path segments that belong to other routes: never a category slug. Lower case, as the router matches. */
export const RESERVED_SEGMENTS = new Set([
  "tools",
  "categories",
  "news",
  "blog",
  "learn",
  "agents",
  "gadgets",
  "guest-articles",
  "courses",
  "about",
  "privacy",
  "terms",
  "affiliate-disclosure",
  "how-we-review",
  "admin",
  "api",
  "media",
  "sitemaps",
  "sitemap.xml",
  "robots.txt",
  "assets",
  "_static",
  "_serverfn",
]);

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** "AI Grammar & Editing Tools" -> "grammar-and-editing-tools"; "" -> "other". */
export function subcategorySlug(name: string): string {
  const s = slugify(name);
  return s.replace(/^ai-(?=.)/, "") || "other";
}

export const categoryPath = (categorySlug: string) => `/${categorySlug}`;
export const subcategoryPath = (categorySlug: string, subcategory: string) =>
  `/${categorySlug}/${subcategorySlug(subcategory)}`;

/** Where a tool lives. `home` is set on a listing in a secondary category: the URL always follows the primary one. */
export type ToolPlace = {
  slug: string;
  categorySlug: string;
  subcategory: string;
  home?: { categorySlug: string; subcategory: string } | undefined;
};
export const toolPath = (t: ToolPlace) => {
  const at = t.home ?? t;
  return `${subcategoryPath(at.categorySlug, at.subcategory)}/${t.slug}`;
};

/** Subcategory names of one category whose slugs collide (two names -> one URL). Empty = fine. */
export function subcategoryCollisions(names: readonly string[]): string[][] {
  const by = new Map<string, string[]>();
  for (const n of names) by.set(subcategorySlug(n), [...(by.get(subcategorySlug(n)) ?? []), n]);
  return [...by.values()].filter((v) => v.length > 1);
}

/** A subcategory page is indexable from this many public tools; below it renders `noindex, follow` (thin page). */
export const MIN_INDEXABLE_SUBCATEGORY_TOOLS = 3;
