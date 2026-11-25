// Shared loader and <head> for the five managed page routes.
//
// These pages are static: the published version from Admin > Pages is read only while a page is rendered on the server,
// which on the live site means the static build (pre-render from the D1 snapshot). Visitors get the pre-built HTML; an
// edit published in Admin appears with the next release (rebuild + deploy), never through a live render.
import { redirect } from "@tanstack/react-router";
import { pageHead } from "@/lib/seo";
import { fetchSitePage } from "./api";
import type { ManagedPath } from "./model";
import type { PublishedPage } from "./reader";

/**
 * Server (pre-render): the published version, or null for the built-in page.
 * Browser: in-app navigation never calls the app or D1. The page is loaded as the pre-built static file instead (the
 * same request as following the footer link). The first page load is not affected: its data comes with the HTML.
 */
export async function loadSitePage(path: ManagedPath): Promise<{ page: PublishedPage | null }> {
  if (typeof window !== "undefined") throw redirect({ href: path, reloadDocument: true });
  // A read error fails the render (and so the static build) rather than silently shipping the built-in text.
  return fetchSitePage({ data: path });
}

/** The route's own title/description unless a published version overrides them; the canonical stays the page itself
 * unless the editor set one. */
export const managedHead = (
  path: ManagedPath,
  page: PublishedPage | null | undefined,
  builtin: { title: string; description: string },
) =>
  pageHead({
    title: page?.seo_title || builtin.title,
    description: page?.seo_description || builtin.description,
    path,
    canonicalUrl: page?.canonical || null,
  });
