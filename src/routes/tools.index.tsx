import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { categoryPath, toolPath } from "@/lib/urls";
import { ChevronRight, LayoutGrid, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CategoryPicksStrip } from "@/components/site/CategoryPicksStrip";
import {
  DirectoryNavMobile,
  DirectorySidebar,
  toolCategoryNav,
} from "@/components/site/DirectoryNav";
import { ToolSearchInput } from "@/components/site/ToolSearchInput";
import { bestFirst, hits, type Suggestion } from "@/components/site/SearchSuggest";
import { Page } from "@/components/site/Layout";
import { ToolCard } from "@/components/site/ToolCard";
import { fetchBrowse, fetchToolsPage } from "@/lib/catalog/api";
import type { PublicTool } from "@/lib/catalog/model";
import { searchTools } from "@/lib/catalog/search-client";
import { matchesQuery, type ToolsPageData } from "@/lib/catalog/views";
import { isPricingFilter, PRICING_LABELS, PRICING_MODELS, type PricingFilter } from "@/lib/pricing";
import { pageHead } from "@/lib/seo";
import { absoluteUrl, countLabel } from "@/lib/site";
import { dropAI } from "@/lib/tool-utils";
import { SectionAtmosphere } from "@/components/site/HeroDecor";

type ToolsSearch = {
  q?: string | undefined;
  category?: string | undefined;
  pricing?: PricingFilter | undefined;
};

// /tools is the "All Tools" view of the category pages: the same sidebar (All Tools active), heading box, featured strip
// and grid. It is pre-built with the default first page (48 tools); search, pricing and "Load more" query /api/search
// from the browser, so the HTML never depends on the query string and the page stays static. Choosing a category in
// the sidebar opens that category's pre-built page.
export const Route = createFileRoute("/tools/")({
  validateSearch: (s: Record<string, unknown>): ToolsSearch => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"].slice(0, 100) } : {}),
    ...(typeof s["category"] === "string" && s["category"]
      ? { category: s["category"].slice(0, 80) }
      : {}),
    ...(isPricingFilter(s["pricing"]) && s["pricing"] !== "all" ? { pricing: s["pricing"] } : {}),
  }),
  loader: async () => {
    const [page, browse] = await Promise.all([
      fetchToolsPage({ data: { q: "", category: "", pricing: "all", tag: "", page: 1 } }),
      fetchBrowse(),
    ]);
    return {
      page,
      toolCount: browse.toolCount,
      categories: browse.categories.map(({ name, slug, toolCount }) => ({ name, slug, toolCount })),
      featured: browse.featured,
    };
  },
  staleTime: Infinity, // never refetch in the browser (that would call the Worker's page renderer)
  head: ({ loaderData }) => {
    const n = loaderData ? countLabel(loaderData.toolCount) : "";
    return {
      ...pageHead({
        title: "All AI Tools — Search & Filter | TryAITools",
        description: `Search and filter ${n ? `${n} ` : ""}AI tools by category, pricing model and use case, from writing and images to coding, marketing and education.`,
        path: "/tools",
      }),
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
              {
                "@type": "ListItem",
                position: 2,
                name: "All AI Tools",
                item: absoluteUrl("/tools"),
              },
            ],
          }),
        },
      ],
    };
  },
  component: ToolsPage,
});

function ToolsPage() {
  const search = Route.useSearch();
  const { page: initial, toolCount, categories, featured } = Route.useLoaderData();
  const navigate = useNavigate({ from: "/tools/" });
  const [result, setResult] = useState<ToolsPageData>(initial);
  const [items, setItems] = useState<PublicTool[]>(initial.items);
  const [q, setQ] = useState(search.q ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  // Fetch the first page for the query in the URL whenever it differs from what is shown (after mount, so the first
  // browser render matches the pre-built HTML).
  const wantQ = (search.q ?? "").trim().toLowerCase();
  const wantCategory = search.category ?? "";
  const wantPricing: PricingFilter = search.pricing ?? "all";
  useEffect(() => {
    if (
      result.q === wantQ &&
      result.category === wantCategory &&
      (result.pricing ?? "all") === wantPricing &&
      result.page === 1
    )
      return;
    const ctrl = new AbortController();
    setBusy(true);
    setError(false);
    searchTools(
      { q: wantQ, category: wantCategory, pricing: wantPricing, tag: "", page: 1 },
      ctrl.signal,
    )
      .then((r) => {
        setResult(r);
        setItems(r.items);
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setError(true);
      })
      .finally(() => setBusy(false));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the requested query changes
  }, [wantQ, wantCategory, wantPricing]);
  useEffect(() => setQ(search.q ?? ""), [search.q]);

  // Typing updates the URL (and so the search) after a short pause.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(() => {
      const next = q.trim();
      void navigate({
        search: (s: ToolsSearch) => ({ ...s, q: next || undefined }),
        replace: true,
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q, navigate]);

  async function loadMore() {
    setBusy(true);
    setError(false);
    try {
      const next = await searchTools({
        q: result.q,
        category: result.category,
        pricing: result.pricing ?? "all",
        tag: "",
        page: result.page + 1,
      });
      setItems((prev) => [...prev, ...next.items]);
      setResult(next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const nav = toolCategoryNav(categories, toolCount);
  // an old ?category= link still filters the list; the sidebar then shows that category as current
  const legacyCategory = categories.find((c) => c.slug === result.category);
  const filtering = !!(result.q || result.category || (result.pricing ?? "all") !== "all");
  return (
    <Page>
      <div className="page-container lg:flex lg:items-start lg:gap-8 lg:pt-6">
        <DirectorySidebar title="Categories" items={nav} current={result.category} />

        <div className="min-w-0 flex-1">
          <section className="relative isolate -mx-4 overflow-hidden bg-hero px-4 pb-12 pt-14 sm:-mx-6 sm:px-6 lg:mx-0 lg:mt-0 lg:rounded-3xl lg:border lg:border-white/90 lg:p-7 lg:shadow-[0_24px_50px_-36px_rgb(60_50_190/0.45)]">
            <div className="absolute inset-0 -z-10">
              <SectionAtmosphere theme="tools" fade={false} />
            </div>
            <nav aria-label="Breadcrumb" className="hidden lg:block">
              <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                <li>
                  <a href="/" className="hover:text-primary">
                    TryAITools
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li aria-current="page" className="font-semibold text-foreground">
                  All AI Tools
                </li>
              </ol>
            </nav>
            <h1 className="mt-3 flex items-center gap-3 text-4xl font-bold">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-primary text-primary-foreground shadow-soft">
                <LayoutGrid aria-hidden className="h-5 w-5" />
              </span>
              All AI Tools
            </h1>
            <p className="mt-2 text-foreground/70" aria-live="polite">
              {filtering
                ? `${result.total.toLocaleString()} matching tools`
                : `${toolCount.toLocaleString()} tools across ${categories.length} categories`}
            </p>
            <p className="mt-4 max-w-3xl text-foreground/80">
              Every AI tool in the directory, from writing, image and video tools to coding,
              marketing, business and education. Search by name or use case, filter by pricing, or
              pick a category to narrow the list.
            </p>
            <ToolSearchInput
              value={q}
              onChange={(v) => {
                typed.current = true;
                setQ(v);
              }}
              suggest={(s) => [
                ...bestFirst(
                  items.filter((t) => matchesQuery(t, s)),
                  s,
                  (t) => t.name,
                )
                  .slice(0, 4)
                  .map((t): Suggestion => ({
                    id: t.slug,
                    label: t.name,
                    sub: t.subcategory || t.category,
                    href: toolPath(t),
                  })),
                ...categories
                  .filter((c) => hits(s, c.name))
                  .slice(0, 2)
                  .map((c): Suggestion => ({
                    id: `category:${c.slug}`,
                    label: c.name,
                    sub: `Category · ${c.toolCount} tools`,
                    href: categoryPath(c.slug),
                  })),
              ]}
              label="Search all AI tools"
              placeholder="Search all AI tools…"
            />
          </section>
          <DirectoryNavMobile
            title="Category"
            items={nav}
            current={result.category}
            className="mt-4"
          />
          {!filtering && featured.length > 0 && (
            <CategoryPicksStrip
              picks={featured.map((f) => ({
                slug: f.slug,
                name: f.label,
                logo: f.logo,
                path: f.path,
              }))}
              label="all categories"
            />
          )}
          <div className="pt-8">
            {legacyCategory && (
              <p className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">Showing only</span>
                <button
                  type="button"
                  onClick={() =>
                    void navigate({ search: (s: ToolsSearch) => ({ ...s, category: undefined }) })
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-secondary px-3 py-1 font-medium text-primary hover:border-primary/60"
                >
                  {dropAI(legacyCategory.name)}
                  <X aria-hidden className="h-3.5 w-3.5" />
                  <span className="sr-only"> (show all tools)</span>
                </button>
              </p>
            )}
            <div role="group" aria-label="Filter by pricing">
              <h2 className="filter-heading">Pricing</h2>
              <div className="flex flex-wrap items-center gap-2">
                {(["all", ...PRICING_MODELS] as PricingFilter[]).map((p) => {
                  const on = (result.pricing ?? "all") === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        void navigate({
                          search: (s: ToolsSearch) => ({
                            ...s,
                            pricing: p === "all" ? undefined : p,
                          }),
                        })
                      }
                      className={`inline-flex min-h-10 items-center rounded-full border px-3 py-1 text-xs xl:min-h-0 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground/80 hover:border-primary/40"
                      }`}
                    >
                      {p === "all" ? "All" : PRICING_LABELS[p]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:gap-6 xl:grid-cols-3 2xl:grid-cols-4"
              aria-busy={busy}
            >
              {items.map((t) => (
                <ToolCard key={t.slug} tool={t} />
              ))}
            </div>
            {result.total === 0 && !busy && (
              <p className="py-20 text-center text-muted-foreground">
                {(result.pricing ?? "all") !== "all"
                  ? `No tools with ${PRICING_LABELS[result.pricing as Exclude<PricingFilter, "all">]} pricing match yet. Pricing is shown only once it has been verified for a tool.`
                  : "No tools match your search."}
              </p>
            )}
            {error && (
              <p role="alert" className="mt-6 text-center text-sm text-destructive">
                Could not load tools. Please try again.
              </p>
            )}
            {items.length < result.total && (
              <div className="mt-10 pb-12 text-center">
                <p className="mb-3 text-sm text-muted-foreground">
                  Showing {items.length.toLocaleString()} of {result.total.toLocaleString()}
                </p>
                <button
                  onClick={() => void loadMore()}
                  disabled={busy}
                  className="rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft disabled:opacity-60"
                >
                  {busy ? "Loading…" : "Load more"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}
