import { createFileRoute } from "@tanstack/react-router";
import { BlogLanding } from "@/components/site/LandingPages";
import { fetchContentList } from "@/lib/content/api";
import type { PostCard } from "@/lib/content/model";
import { pageHead } from "@/lib/seo";

// noindex until the first post is published (an empty listing should not be indexed).
export const Route = createFileRoute("/blog/")({
  loader: () => fetchContentList({ data: "blog" }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    pageHead({
      title: "Blog | TryAITools",
      description: "Guides, comparisons and news about AI tools from the TryAITools team.",
      path: "/blog",
      noindex: !loaderData?.items.length,
    }),
  component: BlogPage,
});

function BlogPage() {
  return <BlogLanding items={Route.useLoaderData().items as PostCard[]} />;
}
