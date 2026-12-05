import { createFileRoute } from "@tanstack/react-router";
import {
  CategoryNotFound,
  CategoryPageView,
  categoryHead,
  validateCategorySearch,
} from "@/components/site/CategoryPageView";
import { fetchCategory } from "@/lib/catalog/api";

// /<category> (docs/url-architecture.md). Fixed routes (/tools, /news, ...) rank before this one; any other first segment
// that is not a public category is a 404.
export const Route = createFileRoute("/$category/")({
  validateSearch: validateCategorySearch,
  loader: ({ params }) => fetchCategory({ data: params.category }),
  // The page is pre-built HTML; its data never needs refetching in the browser (that would call the Worker).
  staleTime: Infinity,
  head: ({ loaderData, params }) => categoryHead(loaderData, null, `/${params.category}`),
  notFoundComponent: CategoryNotFound,
  component: function CategoryPage() {
    return <CategoryPageView data={Route.useLoaderData()} sub={null} />;
  },
});
