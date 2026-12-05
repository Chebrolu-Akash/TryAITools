import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AdminApp, type AdminSearch } from "@/components/admin/AdminApp";
import { pageHead } from "@/lib/seo";

// The admin shell. Access is enforced on the server (src/server.ts -> guardAdminPage) before this page is
// served, and again by every /api/admin call. Nothing here is trusted for authorization.
const VIEWS = [
  "tools",
  "categories",
  "pages",
  "blog",
  "courses",
  "tutorials",
  "gadgets",
  "agents",
  "guest-articles",
  "news",
  "offers",
] as const;
const slugLike = (v: unknown) =>
  typeof v === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 80 ? v : undefined;
/** A filter value from the URL: short, plain characters only (the lists and the API validate the meaning). */
const token = (v: unknown) =>
  typeof v === "string" && /^[a-z0-9_-]{1,40}$/i.test(v) ? v : undefined;
// Search text: kept exactly as typed (trimmed only by the API); control characters and very long values are dropped.
const searchText = (v: unknown) =>
  typeof v === "string" && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v) ? v : undefined; // eslint-disable-line no-control-regex

export const Route = createFileRoute("/admin")({
  validateSearch: (s: Record<string, unknown>): AdminSearch => ({
    view: (VIEWS as readonly unknown[]).includes(s["view"])
      ? (s["view"] as AdminSearch["view"])
      : undefined,
    slug: slugLike(s["slug"]),
    new: s["new"] === "1" || s["new"] === 1 ? "1" : undefined,
    // list state (see src/components/admin/list-state.tsx)
    q: searchText(s["q"] === undefined ? undefined : String(s["q"])),
    status: token(s["status"]),
    review: s["review"] === "1" || s["review"] === 1 ? "1" : undefined,
    category: token(s["category"]),
    subcategory: searchText(s["subcategory"] === undefined ? undefined : String(s["subcategory"])),
    indexing: token(s["indexing"]),
    review_status: token(s["review_status"]),
    type: token(s["type"]),
    sitemap: token(s["sitemap"]),
    issue: token(s["issue"]),
    // Offers dashboard filters: a vendor domain and a tool slug
    vendor:
      typeof s["vendor"] === "string" && /^[a-z0-9.-]{1,120}$/.test(s["vendor"])
        ? s["vendor"]
        : undefined,
    tool: slugLike(s["tool"]),
    // a plain number in the URL (?page=3)
    page: /^[1-9][0-9]{0,4}$/.test(String(s["page"] ?? "")) ? Number(s["page"]) : undefined,
  }),
  head: () =>
    pageHead({
      title: "Admin | TryAITools",
      description: "Private admin area.",
      path: "/admin",
      noindex: true,
    }),
  component: AdminRoute,
});

function AdminRoute() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/admin" });
  return (
    <AdminApp
      search={search}
      nav={(s, opts) =>
        void navigate({
          to: "/admin",
          search: s,
          replace: !!opts?.replace,
        })
      }
    />
  );
}
