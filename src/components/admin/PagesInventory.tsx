import { useState } from "react";
import { ChevronDown, ChevronRight, Download, ExternalLink, Pencil, Settings2 } from "lucide-react";
import { api, qs } from "./client";
import type { AdminSearch, Nav } from "./AdminApp";
import { useListScroll, useListState, useSearchText } from "./list-state";
import {
  Banner,
  btnGhost,
  EmptyState,
  errorMessage,
  fmtDate,
  inputCls,
  LoadingBlock,
  PageHeader,
  useAsync,
} from "./ui";

// Admin > Pages: every public URL of the site (src/lib/admin/inventory.ts), with the sitemap's own eligibility rules.
// The editable fixed pages open the Pages editor; everything else links to the Admin section that already manages it,
// so no second editing system exists. Search, filters and page live in the URL (list-state.ts).

type Row = {
  type: string;
  path: string;
  title: string;
  slug: string | null;
  status: string;
  public: number;
  indexing: string;
  in_sitemap: number;
  http: number;
  updated_at: string | null;
  has_draft: number;
  url_issue: string | null;
  admin_view: string | null;
  admin_slug: string | null;
  admin_q: string | null;
};
type List = { items: Row[]; total: number; page: number; pageSize: number };
type Summary = {
  total: number;
  types: {
    type: string;
    n: number;
    in_sitemap: number;
    public: number;
    noindex: number;
    drafts: number;
  }[];
};

const TYPE_LABEL: Record<string, string> = {
  static: "Static page",
  section: "Section page",
  tool: "AI tool",
  category: "Category",
  subcategory: "Subcategory",
  course: "Course",
  book: "Book",
  tutorial: "Tutorial",
  gadget: "AI gadget",
  agent: "AI agent",
  guest_article: "Guest article",
  blog: "Blog post",
  news: "AI News article",
  news_category: "AI News category",
  redirect: "Old URL (redirect)",
};
const SOURCE: Record<string, string> = {
  static: "Site code (built-in) · Admin > Pages for the editable ones",
  section: "Site code; lists its section's published entries",
  tool: "Tools (tools table)",
  category: "Categories (categories table)",
  subcategory: "Category subcategory list (filter view of the category page)",
  course: "Courses & books (courses table)",
  book: "Courses & books (courses table)",
  tutorial: "Tutorials (tutorials table)",
  gadget: "Gadgets (gadgets table)",
  agent: "AI Agents (agents table)",
  guest_article: "Guest articles (guest_articles table)",
  blog: "Blog (blog_posts table)",
  news: "AI News (news_articles table)",
  news_category: "AI News (fixed category list)",
  redirect: "Tool redirects (tool_redirects table)",
};
const TYPE_FILTERS: [string, string][] = [
  ["", "All page types"],
  ["static", "Static pages"],
  ["section", "Section pages"],
  ["tool", "AI tools"],
  ["category", "Categories"],
  ["subcategory", "Subcategories"],
  ["learning", "Learning Hub (courses, books)"],
  ["tutorial", "Tutorials"],
  ["gadget", "AI gadgets"],
  ["agent", "AI Agents"],
  ["news", "AI News"],
  ["blog", "Blog"],
  ["guest_article", "Guest articles"],
  ["redirect", "Old URLs (redirects)"],
];
const ISSUE_FILTERS: [string, string][] = [
  ["", "Any (no issue filter)"],
  ["noindex", "Marked noindex"],
  ["not_in_sitemap", "Public but missing from sitemap"],
  ["published_not_indexable", "Published but not indexable"],
  ["unreachable", "Published but unreachable (orphaned?)"],
  ["has_draft", "Has an unpublished draft"],
  ["url_problem", "Missing or failing official URL"],
  ["broken_redirect", "Redirects to a hidden page"],
];
const ISSUE_TEXT: Record<string, string> = {
  missing: "No official URL",
  dead: "Official URL is dead (last check)",
  error: "Official URL failed (last check)",
  broken_redirect: "Redirects to a page that is not public",
};

/** Where a row is managed in Admin (no second editing system: the existing sections). */
function manageTarget(r: Row): { label: string; to: AdminSearch } | null {
  if (!r.admin_view) return null;
  const view = r.admin_view as NonNullable<AdminSearch["view"]>;
  if (view === "pages" && r.admin_slug)
    return { label: "Edit page", to: { view, slug: r.admin_slug } };
  if (r.type === "redirect" && r.admin_slug)
    return { label: "Open target tool", to: { view: "tools", slug: r.admin_slug } };
  if (r.admin_slug) return { label: "Manage", to: { view, slug: r.admin_slug } };
  if (r.admin_q) return { label: "Manage", to: { view, q: r.admin_q } };
  return { label: "Open section", to: { view } };
}

const pill = (text: string, tone: "ok" | "warn" | "muted" | "info") => (
  <span
    className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
      tone === "ok"
        ? "bg-green-600/15 text-green-700 dark:text-green-300"
        : tone === "warn"
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          : tone === "info"
            ? "bg-primary/10 text-primary"
            : "bg-muted text-muted-foreground"
    }`}
  >
    {text}
  </span>
);
const indexPill = (r: Row) =>
  r.indexing === "index"
    ? pill("index", "ok")
    : r.indexing === "noindex"
      ? pill("noindex", "warn")
      : r.indexing === "canonical"
        ? pill("canonical elsewhere", "muted")
        : pill("n/a", "muted");
/** The public URL to open (subcategory names are query values). */
const href = (path: string) => {
  const i = path.indexOf("?sub=");
  return i < 0 ? path : `${path.slice(0, i)}?sub=${encodeURIComponent(path.slice(i + 5))}`;
};

export function PagesList({ nav }: { nav: Nav }) {
  const ls = useListState();
  const [q, setQ, clearQ] = useSearchText();
  const filters = {
    q: ls.get("q"),
    type: ls.get("type"),
    status: ls.get("status"),
    indexing: ls.get("indexing"),
    sitemap: ls.get("sitemap"),
    issue: ls.get("issue"),
  };
  const page = Math.max(1, Number(ls.get("page") || 1));
  const list = useAsync(
    () => api.get<List>(`pages/inventory${qs({ ...filters, page })}`),
    [...Object.values(filters), page],
  );
  useListScroll("pages", !!list.data);
  const [open, setOpen] = useState<string | null>(null);
  const [showTotals, setShowTotals] = useState(false);
  const summary = useAsync(
    () => (showTotals ? api.get<Summary>("pages/inventory-summary") : Promise.resolve(null)),
    [showTotals],
  );
  const d = list.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const filtered = Object.values(filters).some(Boolean);
  const select = (
    key: "type" | "status" | "indexing" | "sitemap" | "issue",
    label: string,
    options: [string, string][],
  ) => (
    <select
      aria-label={label}
      className={`${inputCls} max-w-[15rem]`}
      value={filters[key]}
      onChange={(e) => ls.set({ [key]: e.target.value })}
    >
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pages"
        description="Every public URL of TryAITools, from the live data: what it is, whether it is published, indexable and in the sitemap (same rules as sitemap.xml), and where it is managed. Fixed pages such as About and Privacy are edited here (draft → preview → publish, live with the next release); everything else opens its own Admin section."
        actions={
          <a
            className={btnGhost}
            href={`/api/admin/pages/inventory.csv${qs({ ...filters })}`}
            download
            title="Download the pages matching the current filters as CSV"
          >
            <Download className="h-4 w-4" /> Export CSV
          </a>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search pages"
          placeholder="Search title, URL or slug"
          className={`${inputCls} max-w-sm`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {select("type", "Page type", TYPE_FILTERS)}
        {select("status", "Publication status", [
          ["", "Any status"],
          ["published", "Published"],
          ["draft", "Draft"],
          ["archived", "Archived"],
          ["other", "Other (redirect, pending…)"],
        ])}
        {select("indexing", "Indexing", [
          ["", "Index or noindex"],
          ["index", "Indexable"],
          ["noindex", "Noindex"],
        ])}
        {select("sitemap", "Sitemap", [
          ["", "In or out of sitemap"],
          ["in", "In sitemap"],
          ["out", "Not in sitemap"],
        ])}
        {select("issue", "Issues", ISSUE_FILTERS)}
        {filtered && (
          <button
            type="button"
            className={btnGhost}
            onClick={() => {
              clearQ();
              ls.set({ q: "", type: "", status: "", indexing: "", sitemap: "", issue: "" });
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <div className="text-xs">
        <button
          type="button"
          className="font-semibold text-primary hover:underline"
          aria-expanded={showTotals}
          onClick={() => setShowTotals(!showTotals)}
        >
          {showTotals ? "Hide" : "Show"} totals by page type
        </button>
        {showTotals && summary.data && (
          <div className="mt-2 overflow-x-auto rounded-2xl border border-primary/10 bg-card">
            <table className="w-full min-w-[30rem] text-left text-xs">
              <caption className="sr-only">Totals by page type</caption>
              <thead className="text-muted-foreground">
                <tr>
                  {["Type", "URLs", "Public", "In sitemap", "Noindex", "Drafts"].map((h) => (
                    <th key={h} scope="col" className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/10">
                {summary.data.types.map((t) => (
                  <tr key={t.type}>
                    <td className="px-3 py-1.5 font-semibold">{TYPE_LABEL[t.type] ?? t.type}</td>
                    <td className="px-3 py-1.5">{t.n.toLocaleString()}</td>
                    <td className="px-3 py-1.5">{t.public.toLocaleString()}</td>
                    <td className="px-3 py-1.5">{t.in_sitemap.toLocaleString()}</td>
                    <td className="px-3 py-1.5">{t.noindex.toLocaleString()}</td>
                    <td className="px-3 py-1.5">{t.drafts.toLocaleString()}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="px-3 py-1.5">All</td>
                  <td className="px-3 py-1.5">{summary.data.total.toLocaleString()}</td>
                  <td colSpan={4} />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {list.error ? (
        <Banner kind="error">
          {errorMessage(list.error)}{" "}
          <button className="font-bold underline" onClick={list.reload}>
            Retry
          </button>
        </Banner>
      ) : list.loading && !d ? (
        <LoadingBlock label="Loading pages…" />
      ) : !d || d.items.length === 0 ? (
        <EmptyState title="No pages match these filters" />
      ) : (
        <>
          <p className="text-xs text-muted-foreground" role="status">
            {d.total.toLocaleString()} {d.total === 1 ? "page" : "pages"}
            {filtered ? " match these filters" : " in total"}
          </p>
          <div className="overflow-x-auto rounded-3xl border border-primary/10 bg-card shadow-card">
            <table className="w-full min-w-[62rem] text-left text-sm">
              <caption className="sr-only">Pages</caption>
              <thead className="bg-accent/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  {["Page", "Type", "Status", "Indexing", "Sitemap", "Last updated", ""].map(
                    (h, i) => (
                      <th key={i} scope="col" className="px-4 py-3">
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/10">
                {d.items.map((r) => {
                  const target = manageTarget(r);
                  const isOpen = open === r.path;
                  return (
                    <PageRow
                      key={r.path}
                      r={r}
                      isOpen={isOpen}
                      target={target}
                      onToggle={() => setOpen(isOpen ? null : r.path)}
                      nav={nav}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              className={btnGhost}
              disabled={page <= 1}
              onClick={() => ls.set({ page: page - 1 > 1 ? String(page - 1) : "" })}
            >
              Previous
            </button>
            <span className="text-muted-foreground">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              className={btnGhost}
              disabled={page >= pages}
              onClick={() => ls.set({ page: String(page + 1) })}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function PageRow({
  r,
  isOpen,
  target,
  onToggle,
  nav,
}: {
  r: Row;
  isOpen: boolean;
  target: ReturnType<typeof manageTarget>;
  onToggle: () => void;
  nav: Nav;
}) {
  const issues = [
    r.public === 1 && r.indexing === "noindex" ? "Marked noindex" : null,
    r.status === "published" && r.public === 0
      ? "Published, but the URL does not answer 200"
      : null,
    r.public === 1 && r.in_sitemap === 0 && r.indexing === "index"
      ? "Indexable but not in the sitemap"
      : null,
    r.has_draft
      ? r.type === "tool"
        ? "A review draft is waiting"
        : "An unpublished draft is waiting"
      : null,
    r.url_issue ? (ISSUE_TEXT[r.url_issue] ?? r.url_issue) : null,
  ].filter(Boolean) as string[];
  return (
    <>
      <tr>
        <td className="max-w-[22rem] px-4 py-3">
          <button
            type="button"
            className="flex items-start gap-1 text-left"
            aria-expanded={isOpen}
            aria-label={`Details of ${r.title}`}
            onClick={onToggle}
          >
            {isOpen ? (
              <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>
              <span className="block font-bold">{r.title}</span>
              <span className="block break-all font-mono text-xs text-muted-foreground">
                {r.path}
              </span>
            </span>
          </button>
        </td>
        <td className="px-4 py-3 text-xs">{TYPE_LABEL[r.type] ?? r.type}</td>
        <td className="px-4 py-3">
          {r.status === "published" || r.status === "live"
            ? pill(r.status === "live" ? "live" : "published", "ok")
            : r.status === "redirect"
              ? pill("redirect 301", "info")
              : pill(r.status, "muted")}
          {r.has_draft ? <span className="ml-1">{pill("draft", "warn")}</span> : null}
        </td>
        <td className="px-4 py-3">{indexPill(r)}</td>
        <td className="px-4 py-3">
          {r.in_sitemap ? pill("in sitemap", "ok") : pill("not in sitemap", "muted")}
        </td>
        <td className="px-4 py-3 text-xs text-muted-foreground">
          {r.updated_at ? fmtDate(r.updated_at) : "—"}
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-right">
          {target && (
            <button
              type="button"
              className={btnGhost}
              aria-label={`${target.label}: ${r.title}`}
              onClick={() => nav(target.to)}
            >
              {target.label === "Edit page" ? (
                <Pencil className="h-4 w-4" />
              ) : (
                <Settings2 className="h-4 w-4" />
              )}{" "}
              {target.label}
            </button>
          )}
          {r.http === 200 && (
            <a
              className={`${btnGhost} ml-1`}
              href={href(r.path)}
              target="_blank"
              rel="noreferrer"
              aria-label={`View ${r.title} on the site`}
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-accent/30">
          <td colSpan={7} className="px-6 py-3 text-xs">
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr]">
              <dt className="font-semibold">URL</dt>
              <dd className="break-all font-mono">https://tryaitools.io{r.path}</dd>
              <dt className="font-semibold">Answers</dt>
              <dd>
                HTTP {r.http}
                {r.http === 301
                  ? " (redirects to its current page)"
                  : r.http === 404
                    ? " (not public)"
                    : ""}
              </dd>
              <dt className="font-semibold">Content source</dt>
              <dd>{SOURCE[r.type] ?? r.type}</dd>
              <dt className="font-semibold">Slug</dt>
              <dd className="font-mono">{r.slug ?? "—"}</dd>
              <dt className="font-semibold">Indexing</dt>
              <dd>
                {r.indexing === "canonical"
                  ? "Canonical points elsewhere (a filtered or republished view), so it is not listed in the sitemap"
                  : r.indexing}
                {" · "}
                {r.in_sitemap ? "listed in sitemap.xml" : "not listed in sitemap.xml"}
              </dd>
              <dt className="font-semibold">Issues</dt>
              <dd>{issues.length ? issues.join(" · ") : "None found"}</dd>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}
