// Page data shapes and pure builders over an in-memory Catalog. The tools.json fallback builds every page with these;
// the D1 reader builds tool and category pages with them too, on a small Catalog holding only the rows that page needs,
// so the alternatives / related / content rules are literally the same code on both paths.
import { featuredFrom, type FeaturedTool } from "@/lib/featured";
import { isPricingFilter, matchesPricing, type PricingFilter } from "@/lib/pricing";
import type { ToolPricing } from "@/lib/pricing-plans";
import type { PublicOffer } from "@/lib/offers/model";
import { matchesTag, tagFromSlug } from "@/lib/tags";
import type { ToolContent } from "@/lib/tool-content";
import {
  categoryPath,
  MIN_INDEXABLE_SUBCATEGORY_TOOLS,
  subcategoryPath,
  subcategorySlug,
  toolPath,
} from "@/lib/urls";
import {
  toPublic,
  type Catalog,
  type CatalogTool,
  type PublicCategory,
  type PublicTool,
  type ToolCopy,
} from "./model";

export const PAGE_SIZE = 48;
export const MAX_PAGE = 1000;
export const MAX_QUERY = 100;

export type CategoryLink = { name: string; slug: string };
export type SiteSummary = { toolCount: number; categories: CategoryLink[] };
export type BrowseCategory = {
  name: string;
  slug: string;
  toolCount: number;
  subcategories: {
    name: string;
    count: number;
    preview: Pick<PublicTool, "slug" | "name" | "url">[];
  }[];
};
export type BrowseData = {
  toolCount: number;
  categories: BrowseCategory[];
  featured: FeaturedTool[];
};
/**
 * `pricing`: "all", or one recorded pricing model (tools without one only match "all").
 * `tag`: "" for all, or a tag's URL value (src/lib/tags.ts).
 */
export type ToolsQuery = {
  q: string;
  category: string;
  pricing: PricingFilter;
  tag: string;
  page: number;
};
export type ToolsPageData = ToolsQuery & {
  items: PublicTool[];
  total: number;
  pageSize: number;
  categories: CategoryLink[];
};
export type CategoryPageData = {
  category: PublicCategory;
  /** False when an editor set the category to noindex: the page then carries robots noindex and is not in the sitemap. */
  indexable: boolean;
  tools: PublicTool[];
  /** Every published category with its public tool count (the category page's sidebar). */
  categories: (CategoryLink & { toolCount: number })[];
  /** Reviewed, indexable tools listed on this page (shown first as "Top picks"). */
  topPicks?: PublicTool[];
  /** Distinct public tools across all categories (a tool on several category pages counts once). */
  totalTools?: number;
  /** Editor-written landing copy (categories.seo_title, seo_description, intro, faqs). */
  landing?: CategoryLanding;
};
export type CategoryLanding = {
  seoTitle: string | null;
  seoDescription: string | null;
  intro: string | null;
  faqs: { q: string; a: string }[];
};
export type ToolPageData = {
  tool: PublicTool;
  content: ToolContent;
  indexable: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  alternatives: PublicTool[];
  related: PublicTool[];
  relatedCategories: CategoryLink[];
  /** Detailed pricing plans entered in the admin (D1 only); null when there are none. */
  pricing: ToolPricing | null;
  /** Published, live referral codes / offers / campaign banners (D1 only); absent when there are none. */
  offers?: PublicOffer[];
  /** The tool's uploaded image (D1 only), shown on the page and used as its social image; absent when there is none. */
  image?: ToolImage;
};
export type ToolImage = {
  path: string;
  alt: string;
  width: number | null;
  height: number | null;
};
/** Canonical pages for the sitemap: indexable categories, subcategories and tools (paths from src/lib/urls.ts). */
export type SitemapData = {
  categorySlugs: string[];
  subcategoryPaths: string[];
  toolPaths: string[];
};

/**
 * The subcategories of a category page that have a page: the category's own list first (its order), then any other
 * subcategory its listed tools carry (a shared listing's subcategory), each with its tool count. Empty ones have no page.
 */
export function subcategoriesOf(
  category: PublicCategory,
  tools: Pick<PublicTool, "subcategory">[],
): { name: string; slug: string; count: number }[] {
  const n = new Map<string, number>();
  for (const t of tools) n.set(t.subcategory, (n.get(t.subcategory) ?? 0) + 1);
  const names = [...new Set([...category.subcategories, ...n.keys()])];
  return names
    .filter((name) => n.has(name))
    .map((name) => ({ name, slug: subcategorySlug(name), count: n.get(name)! }));
}
/** The subcategory of a category page whose URL segment is `slug`, or null when it has no page. */
export function subcategoryBySlug(
  page: Pick<CategoryPageData, "category" | "tools">,
  slug: string,
) {
  return subcategoriesOf(page.category, page.tools).find((s) => s.slug === slug) ?? null;
}
export const subcategoryIndexable = (page: Pick<CategoryPageData, "indexable">, count: number) =>
  page.indexable && count >= MIN_INDEXABLE_SUBCATEGORY_TOOLS;

const link = ({ name, slug }: CategoryLink): CategoryLink => ({ name, slug });

/** Search is case-insensitive on name and subcategory, and a plain substring match on the URL (as it always was). */
export function normalizeToolsQuery(input: Partial<ToolsQuery>): ToolsQuery {
  const page = Number(input.page);
  return {
    q: String(input.q ?? "")
      .trim()
      .toLowerCase()
      .slice(0, MAX_QUERY),
    category: String(input.category ?? "").slice(0, 80),
    pricing: isPricingFilter(input.pricing) ? input.pricing : "all",
    tag: tagFromSlug(input.tag) ? String(input.tag) : "",
    page: Number.isInteger(page) ? Math.min(MAX_PAGE, Math.max(1, page)) : 1,
  };
}
export const matchesQuery = (t: PublicTool, q: string) =>
  !q ||
  t.name.toLowerCase().includes(q) ||
  t.subcategory.toLowerCase().includes(q) ||
  t.url.includes(q);

/** A category page's tools narrowed to a subcategory (optional) and a search (already normalised; same rule as /tools). */
export const filterTools = <T extends PublicTool>(tools: T[], sub: string, q: string): T[] =>
  tools.filter((t) => (!sub || t.subcategory === sub) && matchesQuery(t, q));

export const summaryOf = (c: Catalog): SiteSummary => ({
  toolCount: c.tools.length,
  categories: c.categories.map(link),
});

export function browseOf(c: Catalog): BrowseData {
  const categories = c.categories.map((cat): BrowseCategory => {
    const inCat = c.toolsIn(cat.name);
    return {
      name: cat.name,
      slug: cat.slug,
      toolCount: inCat.length,
      subcategories: cat.subcategories.map((sub) => {
        const list = inCat.filter((t) => t.subcategory === sub);
        return {
          name: sub,
          count: list.length,
          preview: list.slice(0, 3).map(({ slug, name, url }) => ({ slug, name, url })),
        };
      }),
    };
  });
  return { toolCount: c.tools.length, categories, featured: featuredFrom(c.tools) };
}

export function toolsPageOf(c: Catalog, query: ToolsQuery): ToolsPageData {
  const cat = query.category ? c.categoryBySlug(query.category) : undefined;
  const matching =
    query.category && !cat
      ? []
      : c.tools.filter(
          (t) =>
            (!cat || t.category === cat.name) &&
            matchesQuery(t, query.q) &&
            matchesPricing(t.pricing, query.pricing) &&
            matchesTag(t.tags, tagFromSlug(query.tag)),
        );
  const start = (query.page - 1) * PAGE_SIZE;
  return {
    ...query,
    items: matching.slice(start, start + PAGE_SIZE).map(toPublic),
    total: matching.length,
    pageSize: PAGE_SIZE,
    categories: c.categories.map(link),
  };
}

export function categoryPageOf(c: Catalog, slug: string): CategoryPageData | null {
  const category = c.categoryBySlug(slug);
  return category
    ? {
        category,
        indexable: true, // tools.json has no per-category indexing setting
        tools: c.toolsIn(category.name).map(toPublic),
        categories: c.categories.map(({ name, slug: s }) => ({
          name,
          slug: s,
          toolCount: c.toolsIn(name).length,
        })),
      }
    : null;
}

export function toolPageOf(
  c: Catalog,
  tool: CatalogTool,
  copy: ToolCopy | null,
  pricing: ToolPricing | null = null,
): ToolPageData {
  const alternatives = c.alternativesFor(tool, 6);
  return {
    tool: toPublic(tool),
    content: c.contentOf(tool, copy),
    indexable: tool.indexable,
    seoTitle: copy?.seoTitle ?? null,
    seoDescription: copy?.seoDescription ?? null,
    alternatives: alternatives.map(toPublic),
    related: c.relatedTools(tool, alternatives, 4).map(toPublic),
    relatedCategories: c.relatedCategories(tool.category, 4).map(link),
    pricing,
  };
}

export function sitemapOf(c: Catalog): SitemapData {
  const subcategoryPaths = c.categories.flatMap((cat) =>
    subcategoriesOf(cat, c.toolsIn(cat.name))
      .filter((s) => s.count >= MIN_INDEXABLE_SUBCATEGORY_TOOLS)
      .map((s) => subcategoryPath(cat.slug, s.name)),
  );
  const indexable = new Set(c.indexableSlugs());
  return {
    categorySlugs: c.categories.map((x) => x.slug),
    subcategoryPaths,
    toolPaths: c.tools.filter((t) => indexable.has(t.slug)).map(toolPath),
  };
}
/** Canonical path of a tool (current slug only: tools.json has no retired slugs). */
export const toolPlaceOf = (c: Catalog, slug: string) => {
  const t = c.bySlug.get(slug);
  return t ? toolPath(t) : null;
};
/** New path of an old /categories/<slug>[?sub=<name>] URL. */
export function categoryPlaceOf(c: Catalog, slug: string, sub?: string) {
  const cat = c.categoryBySlug(slug);
  if (!cat) return null;
  return sub && c.toolsIn(cat.name).some((t) => t.subcategory === sub)
    ? subcategoryPath(cat.slug, sub)
    : categoryPath(cat.slug);
}
