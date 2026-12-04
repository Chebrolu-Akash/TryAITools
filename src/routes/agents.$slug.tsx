import { createFileRoute } from "@tanstack/react-router";
import { AgentDetailView } from "@/components/site/AgentsViews";
import { ContentNotFound } from "@/components/site/ContentViews";
import { fetchContentItem } from "@/lib/content/api";
import { AGENT_CATEGORIES, type AgentCard, type AgentDetail } from "@/lib/content/model";
import { detailHead, notFoundHead } from "@/lib/content/seo";

const SECTION = { label: "AI Agents", path: "/agents" };
// schema.org applicationCategory for each directory category
const APP_CATEGORY: Record<string, string> = {
  coding: "DeveloperApplication",
  frameworks: "DeveloperApplication",
};

export const Route = createFileRoute("/agents/$slug")({
  loader: ({ params }) => fetchContentItem({ data: { section: "agents", slug: params.slug } }),
  staleTime: Infinity,
  head: ({ loaderData, params }) => {
    const path = `/agents/${params.slug}`;
    const a = loaderData?.item as AgentDetail | undefined;
    if (!a) return notFoundHead(path, "Agent");
    // Pages stay noindex until an editor writes an overview and allows indexing (thin pages are not indexed).
    // SoftwareApplication with only recorded facts: an Offer of 0 only when a free plan is recorded; no ratings.
    const free = a.hasFreePlan || a.pricingModel === "free" || a.pricingModel === "open-source";
    return detailHead({
      path,
      section: SECTION,
      title: a.title,
      // sized so titleWithSite() keeps the " | TryAITools" suffix (60 characters in all)
      seoTitle:
        a.seoTitle ??
        (a.title.length <= 13
          ? `${a.title}: Features, Pricing & Alternatives`
          : a.title.length <= 27
            ? `${a.title}: Features & Pricing`
            : a.title),
      description:
        a.seoDescription ??
        `${a.summary ?? `${a.title}: ${AGENT_CATEGORIES[a.category]}.`} Features, pricing and alternatives from official pages.`,
      indexable: a.indexable,
      canonical: null,
      image: a.image,
      extra: [
        {
          "@type": "SoftwareApplication",
          name: a.title,
          ...(a.summary ? { description: a.summary } : {}),
          applicationCategory: APP_CATEGORY[a.category] ?? "BusinessApplication",
          ...(a.url ? { url: a.url } : {}),
          ...(a.vendor ? { publisher: { "@type": "Organization", name: a.vendor } } : {}),
          ...(free ? { offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } } : {}),
        },
      ],
    });
  },
  notFoundComponent: () => <ContentNotFound what="Agent" href="/agents" back="Browse AI agents" />,
  component: AgentPage,
});

function AgentPage() {
  const { item, related } = Route.useLoaderData();
  return <AgentDetailView a={item as AgentDetail} related={related as AgentCard[]} />;
}
