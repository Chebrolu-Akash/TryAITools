import { createFileRoute } from "@tanstack/react-router";
import { GuestLanding } from "@/components/site/LandingPages";
import { fetchContentList } from "@/lib/content/api";
import type { GuestCard } from "@/lib/content/model";
import { pageHead } from "@/lib/seo";

// noindex while the section has no published entries (an empty listing should not be indexed).
export const Route = createFileRoute("/guest-articles/")({
  loader: () => fetchContentList({ data: "guest-articles" }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    pageHead({
      title: "Guest Articles | TryAITools",
      description:
        "Sponsored articles about AI from companies and contributors, each clearly labelled as sponsored.",
      path: "/guest-articles",
      noindex: !loaderData?.items.length,
    }),
  component: GuestArticlesPage,
});

function GuestArticlesPage() {
  return <GuestLanding items={Route.useLoaderData().items as GuestCard[]} />;
}
