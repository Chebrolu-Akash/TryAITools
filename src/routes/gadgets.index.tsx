import { createFileRoute } from "@tanstack/react-router";
import { GadgetsLanding } from "@/components/site/DirectoryLandings";
import { fetchContentList } from "@/lib/content/api";
import type { GadgetCard } from "@/lib/content/model";
import { pageHead } from "@/lib/seo";

// noindex while the section has no published entries (an empty listing should not be indexed).
export const Route = createFileRoute("/gadgets/")({
  loader: () => fetchContentList({ data: "gadgets" }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    pageHead({
      title: "AI Gadgets | TryAITools",
      description:
        "AI gadgets checked against makers' pages: robots, drones, wearables, smart glasses, pet tech and AI computers, with what the AI does and availability.",
      path: "/gadgets",
      noindex: !loaderData?.items.length,
    }),
  component: GadgetsPage,
});

function GadgetsPage() {
  return <GadgetsLanding items={Route.useLoaderData().items as GadgetCard[]} />;
}
