import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@/components/site/Layout";
import { fetchToolPlace } from "@/lib/catalog/api";
import { pageHead } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

// Old tool URL (/tools/<slug>, also a retired slug): one 301 to /<category>/<subcategory>/<tool>, query kept; unknown
// slugs 404. The static gate answers the same redirects from the build's /_static/paths.json without this route.
export const Route = createFileRoute("/tools/$slug")({
  loader: ({ params, location }) =>
    fetchToolPlace({ data: { slug: params.slug, search: location.searchStr } }),
  head: ({ params }) =>
    pageHead({
      title: `Tool not found | ${SITE_NAME}`,
      description: "This tool page doesn't exist.",
      path: `/tools/${params.slug}`,
      noindex: true,
      canonical: false,
    }),
  notFoundComponent: () => (
    <Page>
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-3xl font-bold">Tool not found</h1>
        <a href="/tools" className="mt-4 inline-block text-primary">
          Browse all tools
        </a>
      </div>
    </Page>
  ),
});
