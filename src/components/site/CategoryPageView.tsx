import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CategoryIcon } from "@/components/site/CategoryIcon";
import { CategoryPicksStrip } from "@/components/site/CategoryPicksStrip";
import {
  DirectoryNavMobile,
  DirectorySidebar,
  toolCategoryNav,
} from "@/components/site/DirectoryNav";
import { Page } from "@/components/site/Layout";
import { ToolCard } from "@/components/site/ToolCard";
import { ToolSearchInput } from "@/components/site/ToolSearchInput";
import { bestFirst, hits, type Suggestion } from "@/components/site/SearchSuggest";
import { pageHead } from "@/lib/seo";
import { absoluteUrl, SITE_NAME } from "@/lib/site";
import {
  filterTools,
  MAX_QUERY,
  normalizeToolsQuery,
  subcategoriesOf,
  type CategoryPageData,
} from "@/lib/catalog/views";
import {
  isPricingFilter,
  matchesPricing,
  PRICING_LABELS,
  PRICING_MODELS,
  pricingCounts,
  type PricingFilter,
} from "@/lib/pricing";
import { dropAI, shortName } from "@/lib/tool-utils";
import { categoryPath, subcategoryPath, toolPath } from "@/lib/urls";
import { SectionAtmosphere } from "@/components/site/HeroDecor";

// Category pages (/<category>) and subcategory pages (/<category>/<subcategory>): docs/url-architecture.md.

/** JSON for a <script type="application/ld+json">: "<" escaped so no value can close the script element. */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\u003c");
/** "Best AI Writing Tools: ..." fits Google's ~60 characters; the site name is added only when it still fits. */
const withSite = (t: string) => (t.length + SITE_NAME.length + 3 <= 60 ? `${t} | ${SITE_NAME}` : t);

export type SubcategoryPage = { name: string; slug: string; count: number };
export type CategorySearch = {
  q?: string | undefined;
  pricing?: PricingFilter | undefined;
};

/** ?q= and ?pricing= only change what the browser shows; the page and its canonical URL stay the same (not indexed). */
export const validateCategorySearch = (search: Record<string, unknown>): CategorySearch => ({
  ...(typeof search["q"] === "string" && search["q"] ? { q: search["q"].slice(0, MAX_QUERY) } : {}),
  ...(isPricingFilter(search["pricing"]) && search["pricing"] !== "all"
    ? { pricing: search["pricing"] }
    : {}),
});

/**
 * Title, description, canonical, robots and JSON-LD of a category or subcategory page. `data` undefined: the page does
 * not exist (not-found component: noindex, no canonical). A category an editor set to noindex, or a subcategory with
 * fewer than MIN_INDEXABLE_SUBCATEGORY_TOOLS tools, keeps its canonical but is noindex (and is not in the sitemap).
 */
export function categoryHead(
  data: CategoryPageData | undefined,
  sub: (SubcategoryPage & { indexable: boolean }) | null,
  requested: string,
) {
  if (!data)
    return pageHead({
      title: `Category not found | ${SITE_NAME}`,
      description: "This category page doesn't exist.",
      path: requested,
      noindex: true,
      canonical: false,
    });
  const n = data.category.name;
  const landing = data.landing;
  const catUrl = categoryPath(data.category.slug);
  const path = sub ? subcategoryPath(data.category.slug, sub.name) : catUrl;
  const base = sub
    ? pageHead({
        title: withSite(`Best ${sub.name}`),
        description: `Compare ${sub.count} ${sub.name} in ${n}: what each one does, pricing, and alternatives on ${SITE_NAME}.`,
        path,
        ...(sub.indexable ? {} : { noindex: true }),
      })
    : pageHead({
        title: landing?.seoTitle ? withSite(landing.seoTitle) : `Best ${n} | ${SITE_NAME}`,
        description:
          landing?.seoDescription ?? `Discover the best ${n} — compare and visit top picks.`,
        path,
        ...(data.indexable === false ? { noindex: true } : {}),
      });
  const listed = (
    sub
      ? filterTools(data.tools, sub.name, "")
      : data.topPicks?.length
        ? data.topPicks
        : (data.tools ?? [])
  ).slice(0, 10);
  const trail = [
    { name: "Home", path: "/" },
    { name: "AI Tools", path: "/tools" },
    { name: dropAI(n), path: catUrl },
    ...(sub ? [{ name: dropAI(sub.name), path }] : []),
  ];
  const graph: unknown[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: trail.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: c.name,
        item: absoluteUrl(c.path),
      })),
    },
    {
      "@type": "CollectionPage",
      name: sub ? sub.name : n,
      url: absoluteUrl(path),
      ...(!sub && landing?.seoDescription ? { description: landing.seoDescription } : {}),
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: listed.length,
        itemListElement: listed.map((t, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: t.name,
          url: absoluteUrl(toolPath(t)),
        })),
      },
    },
  ];
  if (!sub && landing?.faqs.length)
    graph.push({
      "@type": "FAQPage",
      mainEntity: landing.faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    });
  return {
    ...base,
    scripts: [
      {
        type: "application/ld+json",
        children: jsonLd({ "@context": "https://schema.org", "@graph": graph }),
      },
    ],
  };
}

export const CategoryNotFound = () => (
  <Page>
    <div className="py-32 text-center">
      <h1 className="text-3xl font-bold">Category not found</h1>
      <a href="/categories" className="mt-4 inline-block text-primary">
        Browse categories
      </a>
    </div>
  </Page>
);

/**
 * A category page (`sub` null) or one of its subcategory pages: the same layout, the subcategory page listing only its
 * tools (in the pre-built HTML too). Search and pricing filters stay in the query string and the browser.
 */
export function CategoryPageView({
  data,
  sub: subPage,
}: {
  data: CategoryPageData;
  sub: SubcategoryPage | null;
}) {
  const { category, tools: all, categories, topPicks, totalTools, landing } = data;
  const { q: urlQ, pricing: urlPricing } = useSearch({ strict: false }) as CategorySearch;
  const navigate = useNavigate();
  // Applied after mount: the pre-built HTML is the unfiltered list, so the first browser render must match it.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const sub = subPage?.name ?? "";
  const subs = subcategoriesOf(category, all);
  // Search inside this category (and subcategory): the page already holds all of its tools, so filtering happens in
  // the browser with the same matching rule as /tools (name, use case, website), with no request to the Worker.
  const [q, setQ] = useState("");
  useEffect(() => setQ(urlQ ?? ""), [urlQ]);
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(
      () =>
        void navigate({
          to: ".",
          search: (s) => ({ ...s, q: q.trim() || undefined }),
          replace: true,
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [q, navigate]);
  const list0 = filterTools(all, sub, "");
  const query = mounted ? normalizeToolsQuery({ q }).q : "";
  const pricing: PricingFilter = mounted && urlPricing ? urlPricing : "all";
  const matching = filterTools(all, sub, query); // before the pricing filter: its counts follow search + subcategory
  const counts = pricingCounts(matching.map((t) => t.pricing));
  const list =
    pricing === "all" ? matching : matching.filter((t) => matchesPricing(t.pricing, pricing));
  const priced = matching.some((t) => t.pricing);
  const filtering = !!(query || pricing !== "all");
  // "AI Grammar & Editing Tools" -> "Grammar & Editing" (as the category is shortened), for "Search Grammar & Editing tools"
  const scope = shortName(sub || category.name);
  // distinct tools (a tool listed on several category pages counts once)
  const total = totalTools ?? categories.reduce((s, c) => s + c.toolCount, 0);
  const nav = toolCategoryNav(categories, total);
  return (
    <Page>
      {/* Phones and tablets keep the full-width header band; from lg the page gets the category sidebar and the
          heading becomes a box beside it. One heading block either way (one h1). */}
      <div className="page-container lg:flex lg:items-start lg:gap-8 lg:pt-6">
        <DirectorySidebar title="Categories" items={nav} current={category.slug} />

        <div className="min-w-0 flex-1">
          <section className="relative isolate -mx-4 overflow-hidden bg-hero px-4 pb-12 pt-14 sm:-mx-6 sm:px-6 lg:mx-0 lg:mt-0 lg:rounded-3xl lg:border lg:border-white/90 lg:p-7 lg:shadow-[0_24px_50px_-36px_rgb(60_50_190/0.45)]">
            <div className="absolute inset-0 -z-10">
              <SectionAtmosphere theme="tools" fade={false} />
            </div>
            <nav aria-label="Breadcrumb" className="hidden lg:block">
              <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                <li>
                  <a href="/" className="hover:text-primary">
                    Home
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li>
                  <a href="/tools" className="hover:text-primary">
                    AI Tools
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                {sub ? (
                  <>
                    <li>
                      <a href={categoryPath(category.slug)} className="hover:text-primary">
                        {dropAI(category.name)}
                      </a>
                    </li>
                    <li aria-hidden>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </li>
                    <li aria-current="page" className="font-semibold text-foreground">
                      {dropAI(sub)}
                    </li>
                  </>
                ) : (
                  <li aria-current="page" className="font-semibold text-foreground">
                    {dropAI(category.name)}
                  </li>
                )}
              </ol>
            </nav>
            <h1 className="mt-3 flex items-center gap-3 text-4xl font-bold">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-primary text-primary-foreground shadow-soft">
                <CategoryIcon slug={category.slug} className="h-5 w-5" />
              </span>
              {sub || category.name}
            </h1>
            <p className="mt-2 text-foreground/70">
              {sub
                ? `${list0.length} tools in ${category.name}`
                : `${all.length} tools in this category`}
            </p>
            {!sub && landing?.intro && (
              <div className="mt-4 max-w-3xl space-y-3 text-foreground/80">
                {landing.intro.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            )}
            <ToolSearchInput
              value={q}
              onChange={(v) => {
                typed.current = true;
                setQ(v);
              }}
              suggest={(s) => [
                ...bestFirst(filterTools(all, sub, s), s, (t) => t.name)
                  .slice(0, 5)
                  .map((t): Suggestion => ({
                    id: t.slug,
                    label: t.name,
                    sub: t.subcategory,
                    href: toolPath(t),
                  })),
                ...subs
                  .filter((x) => x.name !== sub && hits(s, x.name))
                  .slice(0, 2)
                  .map((x): Suggestion => ({
                    id: `sub:${x.slug}`,
                    label: x.name,
                    sub: `In ${dropAI(category.name)}`,
                    href: subcategoryPath(category.slug, x.name),
                  })),
              ]}
              label={`Search ${scope} tools`}
              placeholder={`Search ${scope} tools…`}
            />
          </section>
          <DirectoryNavMobile
            title="Category"
            items={nav}
            current={category.slug}
            className="mt-4"
          />
          {!sub && !filtering && topPicks && topPicks.length > 0 && (
            <CategoryPicksStrip
              picks={topPicks.map((t) => ({ ...t, path: toolPath(t) }))}
              label={dropAI(category.name)}
            />
          )}
          <div className="pt-8">
            <h2 className="filter-heading">Subcategories</h2>
            {/* real links to the subcategory pages (crawlable), not filter buttons */}
            <nav aria-label="Subcategories" className="flex flex-wrap gap-2">
              {[
                { name: "", href: categoryPath(category.slug) },
                ...subs.map((x) => ({
                  name: x.name,
                  href: subcategoryPath(category.slug, x.name),
                })),
              ].map((s) => (
                <Button
                  key={s.name || "all"}
                  asChild
                  variant="outline"
                  className={`h-10 rounded-full border px-3.5 py-1.5 text-sm xl:h-9 font-medium transition ${
                    sub === s.name
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <a href={s.href} aria-current={sub === s.name ? "page" : undefined}>
                    {s.name ? dropAI(s.name) : "All"}
                  </a>
                </Button>
              ))}
            </nav>
            <div role="group" aria-label="Filter by pricing" className="filter-section">
              <h2 className="filter-heading">Pricing</h2>
              <div className="flex flex-wrap items-center gap-2">
                {(["all", ...PRICING_MODELS] as PricingFilter[]).map((p) => {
                  const on = pricing === p;
                  const n = counts[p];
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      disabled={!on && p !== "all" && n === 0}
                      onClick={() =>
                        navigate({
                          to: ".",
                          search: (s) => ({
                            ...s,
                            pricing: p === "all" ? undefined : p,
                          }),
                          replace: true,
                        })
                      }
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-full xl:min-h-0 border px-3 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground/80 hover:border-primary/40"
                      }`}
                    >
                      {p === "all" ? "All" : PRICING_LABELS[p]}
                      <span className={on ? "text-primary-foreground/80" : "text-muted-foreground"}>
                        {n}
                      </span>
                    </button>
                  );
                })}
                {mounted && !priced && (
                  <span className="text-xs text-muted-foreground">
                    Pricing isn&apos;t recorded for these tools yet.
                  </span>
                )}
              </div>
            </div>
            <p className="sr-only" aria-live="polite">
              {filtering ? `${list.length} matching tools` : ""}
            </p>
            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:gap-6 xl:grid-cols-3 2xl:grid-cols-4">
              {list.map((t) => (
                <ToolCard key={t.slug} tool={t} showCategory={false} />
              ))}
            </div>
            {list.length === 0 && (
              <div className="py-20 text-center text-muted-foreground">
                {pricing !== "all" && matching.length > 0 ? (
                  <>
                    <p>No {PRICING_LABELS[pricing]} tools here.</p>
                    <button
                      type="button"
                      className="mt-3 text-sm font-semibold text-primary hover:underline"
                      onClick={() =>
                        navigate({
                          to: ".",
                          search: (s) => ({ ...s, pricing: undefined }),
                          replace: true,
                        })
                      }
                    >
                      Show all pricing
                    </button>
                  </>
                ) : query ? (
                  <>
                    <p>
                      No {scope} tools match &ldquo;{q.trim()}&rdquo;.
                    </p>
                    <button
                      type="button"
                      className="mt-3 text-sm font-semibold text-primary hover:underline"
                      onClick={() => {
                        typed.current = true;
                        setQ("");
                      }}
                    >
                      Clear search
                    </button>
                  </>
                ) : (
                  <p>No {scope} tools listed yet.</p>
                )}
              </div>
            )}
          </div>
          {!sub && landing && landing.faqs.length > 0 && (
            <section className="pb-12 pt-10" aria-labelledby="faq-h">
              <h2 id="faq-h" className="text-2xl font-bold">
                Frequently asked questions
              </h2>
              <div className="mt-4 divide-y divide-border rounded-3xl border border-border bg-card">
                {landing.faqs.map((f) => (
                  <details key={f.q} className="group px-5 py-4">
                    <summary className="cursor-pointer list-none font-semibold">{f.q}</summary>
                    <p className="mt-2 text-foreground/80">{f.a}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
}
