import { createFileRoute } from "@tanstack/react-router";
import { Cpu } from "lucide-react";
import { ContentDetailPage, ContentNotFound, SPONSORED_REL } from "@/components/site/ContentViews";
import {
  AVAILABILITY_CLS,
  GADGET_TYPE_INFO,
  GadgetDetailBlocks,
} from "@/components/site/GadgetCards";
import { HERO_CHIP, HERO_CHIP_SOFT, HeroCta } from "@/components/site/ToolHero";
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
      hero={{
        type: "AI Gadget",
        category: GADGET_TYPES[g.type] ?? g.type,
        Icon: GADGET_TYPE_INFO[g.type]?.Icon ?? Cpu,
        orb: "gadget",
      }}
      title={g.title}
      badges={
        <>
          <span className={HERO_CHIP}>{GADGET_TYPES[g.type] ?? g.type}</span>
          {g.subcategory && <span className={HERO_CHIP_SOFT}>{g.subcategory}</span>}
          <span
            className={`rounded-full px-3.5 py-1.5 font-bold ring-1 ring-inset ring-white ${AVAILABILITY_CLS[g.availability] ?? ""}`}
          >
            {GADGET_AVAILABILITY[g.availability]}
          </span>
        </>
      }
      meta={[g.brand ? `by ${g.brand}` : null, g.region].filter(Boolean).join(" · ") || null}
      lead={g.summary}
      actions={
        <>
          {g.officialUrl && <HeroCta href={g.officialUrl}>Visit official site</HeroCta>}
          {g.url && (
            <HeroCta href={g.url} rel={SPONSORED_REL}>
              {g.retailer ? `Check price on ${g.retailer}` : "Check price"}
            </HeroCta>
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
