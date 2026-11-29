import { createFileRoute } from "@tanstack/react-router";
import { AgentsDirectory } from "@/components/site/AgentsViews";
import { fetchContentList } from "@/lib/content/api";
import type { AgentCard } from "@/lib/content/model";
import { pageHead } from "@/lib/seo";
import { SITE_NAME, absoluteUrl } from "@/lib/site";

const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\u003c");

// noindex while the directory has no published agents (an empty listing should not be indexed). The ItemList names
// only the agents on the page; no ratings or rankings.
export const Route = createFileRoute("/agents/")({
  loader: () => fetchContentList({ data: "agents" }),
  staleTime: Infinity,
  head: ({ loaderData }) => {
    const items = (loaderData?.items ?? []) as AgentCard[];
    const base = pageHead({
      title: items.length
        ? `AI Agents Directory: ${items.length} Agents, Builders & Frameworks | ${SITE_NAME}`
        : `AI Agents | ${SITE_NAME}`,
      description:
        "Compare AI agents for coding, research, browsing, support, sales and workflow automation, plus agent frameworks, with features, platforms and pricing from official pages.",
      path: "/agents",
      noindex: items.length === 0,
    });
    if (items.length === 0) return base;
    return {
      ...base,
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "CollectionPage",
                name: "AI Agents Directory",
                url: absoluteUrl("/agents"),
                isPartOf: { "@type": "WebSite", name: SITE_NAME, url: absoluteUrl("/") },
                mainEntity: {
                  "@type": "ItemList",
                  numberOfItems: items.length,
                  itemListElement: items.map((a, i) => ({
                    "@type": "ListItem",
                    position: i + 1,
                    name: a.title,
                    url: absoluteUrl(`/agents/${a.slug}`),
                  })),
                },
              },
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  { "@type": "ListItem", position: 1, name: SITE_NAME, item: absoluteUrl("/") },
                  {
                    "@type": "ListItem",
                    position: 2,
                    name: "AI Agents",
                    item: absoluteUrl("/agents"),
                  },
                ],
              },
            ],
          }),
        },
      ],
    };
  },
  component: AgentsPage,
});

function AgentsPage() {
  const items = Route.useLoaderData().items as AgentCard[];
  return <AgentsDirectory items={items} />;
}
