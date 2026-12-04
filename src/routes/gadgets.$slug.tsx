import { createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import {
  AffiliateButton,
  ContentDetailPage,
  ContentNotFound,
} from "@/components/site/ContentViews";
import { AVAILABILITY_CLS, GadgetDetailBlocks } from "@/components/site/GadgetCards";
import { fetchContentItem } from "@/lib/content/api";
import {
  GADGET_AVAILABILITY,
  GADGET_TYPES,
  type GadgetCard,
  type GadgetDetail,
} from "@/lib/content/model";
import { detailHead, notFoundHead } from "@/lib/content/seo";

const SECTION = { label: "AI Gadgets", path: "/gadgets" };

export const Route = createFileRoute("/gadgets/$slug")({
  loader: ({ params }) => fetchContentItem({ data: { section: "gadgets", slug: params.slug } }),
  staleTime: Infinity,
  head: ({ loaderData, params }) => {
    const path = `/gadgets/${params.slug}`;
    const g = loaderData?.item as GadgetDetail | undefined;
    if (!g) return notFoundHead(path, "Gadget");
    // No Product schema: we hold no live price or availability, and Product without an offer or review is invalid.
    return detailHead({
      path,
      section: SECTION,
      title: g.title,
      seoTitle: g.seoTitle,
      description:
        g.seoDescription ?? g.summary ?? `${g.title}: what its AI does and where to buy it.`,
      indexable: g.indexable,
      canonical: null,
      // an uploaded image, else the site's own copy of the maker's product photo
      image:
        g.image ??
        (g.imageUrl
          ? {
              url: g.imageUrl,
              alt: `${g.title}${g.brand ? ` by ${g.brand}` : ""}`,
              width: 800,
              height: null,
            }
          : null),
    });
  },
  notFoundComponent: () => (
    <ContentNotFound what="Gadget" href="/gadgets" back="Browse AI gadgets" />
  ),
  component: GadgetPage,
});

function GadgetPage() {
  const { item, related } = Route.useLoaderData();
  const g = item as GadgetDetail;
  return (
    <ContentDetailPage
      section={{ label: SECTION.label, href: SECTION.path }}
      title={g.title}
      badges={
        <>
          <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold text-primary">
            {GADGET_TYPES[g.type] ?? g.type}
          </span>
          {g.subcategory && (
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold text-primary">
              {g.subcategory}
            </span>
          )}
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${AVAILABILITY_CLS[g.availability] ?? ""}`}
          >
            {GADGET_AVAILABILITY[g.availability]}
          </span>
        </>
      }
      meta={[g.brand ? `by ${g.brand}` : null, g.region].filter(Boolean).join(" · ") || null}
      lead={g.summary}
      actions={
        <>
          {g.officialUrl && (
            <a
              href={g.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
            >
              Visit official site <ArrowUpRight aria-hidden className="h-4 w-4" />
            </a>
          )}
          {g.url && (
            <AffiliateButton href={g.url}>
              {g.retailer ? `Check price on ${g.retailer}` : "Check price"}
            </AffiliateButton>
          )}
        </>
      }
      image={null}
      aside={<GadgetDetailBlocks g={g} related={related as GadgetCard[]} />}
      body={g.body}
      sponsored={!!g.url || g.otherRetailers.length > 0}
    />
  );
}
