import { createFileRoute } from "@tanstack/react-router";
import {
  CategoryNotFound,
  CategoryPageView,
  categoryHead,
  validateCategorySearch,
} from "@/components/site/CategoryPageView";
import { fetchSubcategory } from "@/lib/catalog/api";

// /<category>/<subcategory> (docs/url-architecture.md): 404 unless that subcategory has public tools in the category.
export const Route = createFileRoute("/$category/$sub/")({
  validateSearch: validateCategorySearch,
  loader: ({ params }) =>
    fetchSubcategory({ data: { category: params.category, sub: params.sub } }),
  staleTime: Infinity,
  head: ({ loaderData, params }) =>
    categoryHead(
      loaderData,
      loaderData ? { ...loaderData.sub, indexable: loaderData.subIndexable } : null,
      `/${params.category}/${params.sub}`,
    ),
  notFoundComponent: CategoryNotFound,
  component: function SubcategoryPage() {
    const data = Route.useLoaderData();
    return <CategoryPageView data={data} sub={data.sub} />;
  },
});
