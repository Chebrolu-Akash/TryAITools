import { createFileRoute } from "@tanstack/react-router";
import { CategoryNotFound } from "@/components/site/CategoryPageView";
import { fetchCategoryPlace } from "@/lib/catalog/api";
import { pageHead } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

// Old category URL: /categories/<slug> -> 301 /<slug>; /categories/<slug>?sub=<Name> -> 301 /<slug>/<subcategory-slug>
// (the category when that subcategory has no page). Other query parameters are kept; unknown categories 404. The static
// gate answers the same redirects from the build's /_static/paths.json without this route.
export const Route = createFileRoute("/categories/$slug")({
  loader: ({ params, location }) => {
    const q = new URLSearchParams(location.searchStr);
    const sub = q.get("sub") ?? undefined;
    q.delete("sub");
    const rest = q.toString();
    return fetchCategoryPlace({
      data: { slug: params.slug, sub, search: rest ? `?${rest}` : "" },
    });
  },
  head: ({ params }) =>
    pageHead({
      title: `Category not found | ${SITE_NAME}`,
      description: "This category page doesn't exist.",
      path: `/categories/${params.slug}`,
      noindex: true,
      canonical: false,
    }),
  notFoundComponent: CategoryNotFound,
});
