import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  BookOpen,
  GraduationCap,
  Bot,
  Cpu,
  FileText,
  Files,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Newspaper,
  TicketPercent,
  Wrench,
  X,
} from "lucide-react";
import { AdminApiError, api } from "./client";
import { BlogList, PostEditor } from "./BlogView";
import { CategoriesView } from "./CategoriesView";
import { Dashboard } from "./Dashboard";
import {
  hasListParams,
  LIST_KEYS,
  listParamsOf,
  ListStateProvider,
  mergeListParams,
  savedListParams,
  saveListParams,
  type ListParams,
} from "./list-state";
import { NewsView } from "./NewsView";
import { OfferEditor, OffersList } from "./OffersView";
import { PagesList } from "./PagesInventory";
import { PageEditor } from "./PagesView";
import { SectionEditor, SectionList } from "./SectionsView";
import { ToolEditor } from "./ToolEditor";
import { ToolsList } from "./ToolsList";
import { Banner, DirtyProvider, errorMessage, ToastProvider, useAsync } from "./ui";

export type AdminSearch = {
  view?:
    | undefined
    | "tools"
    | "categories"
    | "pages"
    | "blog"
    | "courses"
    | "tutorials"
    | "gadgets"
    | "agents"
    | "guest-articles"
    | "news"
    | "offers";
  slug?: string | undefined;
  new?: "1" | undefined;
  /** List page, a plain number in the URL (?page=3). */
  page?: number | undefined;
} & Omit<ListParams, "page">;
/** The search object with these list params (the page as a number); `replace` drops the old list params first. */
const withList = (s: AdminSearch, p: ListParams, replace = false): AdminSearch => {
  const base: AdminSearch = { ...s };
  if (replace) for (const k of LIST_KEYS) delete base[k];
  const { page, ...rest } = p;
  return { ...base, ...rest, ...(page ? { page: Number(page) } : {}) };
};
export type Nav = (s: AdminSearch, opts?: { replace?: boolean }) => void;
type Session = { email: string; mode?: "access" | "local-dev" };

const NAV: {
  view: AdminSearch["view"] | undefined;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { view: undefined, label: "Dashboard", icon: LayoutDashboard },
  { view: "tools", label: "Tools", icon: Wrench },
  { view: "categories", label: "Categories", icon: FolderTree },
  { view: "pages", label: "Pages", icon: Files },
  { view: "courses", label: "Courses & books", icon: BookOpen },
  { view: "tutorials", label: "Tutorials", icon: GraduationCap },
  { view: "gadgets", label: "Gadgets", icon: Cpu },
  { view: "agents", label: "AI Agents", icon: Bot },
  { view: "guest-articles", label: "Guest articles", icon: Megaphone },
  { view: "blog", label: "Blog", icon: FileText },
  { view: "news", label: "AI News", icon: Newspaper },
  { view: "offers", label: "Referral & Offers", icon: TicketPercent },
];

export function AdminApp({ search, nav: rawNav }: { search: AdminSearch; nav: Nav }) {
  const session = useAsync(() => api.get<Session>("session"), []);
  const dirty = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const prev = document.title;
    document.title = "Admin | TryAITools";
    return () => void (document.title = prev);
  }, []);

  // Every in-app navigation asks first when an editor has unsaved changes. Going to a section list without explicit
  // filters (sidebar, an editor's "Back") restores that section's last search and filters.
  const nav: Nav = (s, opts) => {
    if (dirty.current && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    dirty.current = false;
    setMenuOpen(false);
    const toList = !!s.view && !s.slug && !s.new;
    rawNav(toList && !hasListParams(s) ? withList(s, savedListParams(s.view!)) : s, opts);
  };
  const isList = !!search.view && !search.slug && !search.new;
  const listParams = listParamsOf(search);
  const listKey = JSON.stringify(listParams);
  useEffect(() => {
    if (isList) saveListParams(search.view!, listParams);
    // listKey stands for listParams
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isList, search.view, listKey]);
  // List filters change the URL in place (no new history entry per keystroke); a change resets the page.
  const setList = (patch: ListParams) =>
    rawNav(withList(search, mergeListParams(listParamsOf(search), patch), true), { replace: true });

  if (session.loading && !session.data)
    return (
      <main className="grid min-h-screen place-items-center bg-background">
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          Checking your sign-in…
        </p>
      </main>
    );
  if (session.error || !session.data) {
    const status = session.error instanceof AdminApiError ? session.error.status : 0;
    return (
      <main className="mx-auto max-w-lg px-4 py-24">
        <Banner kind="error">
          {status === 401
            ? "You are not signed in. Open this page through Cloudflare Access."
            : status === 403
              ? "This account is not on the admin allowlist."
              : status === 503
                ? "Admin access is not configured or cannot be verified right now."
                : errorMessage(session.error)}
        </Banner>
      </main>
    );
  }

  const view = search.view;
  const localDev = session.data.mode === "local-dev";
  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 py-5">
        <span className="text-lg font-extrabold tracking-tight">
          TryAITools <span className="text-primary">Admin</span>
        </span>
        <button
          type="button"
          className="rounded-full p-1.5 lg:hidden"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav aria-label="Admin" className="flex-1 space-y-1 px-3">
        {NAV.map(({ view: v, label, icon: Icon }) => {
          const active = view === v;
          return (
            <button
              key={label}
              type="button"
              onClick={() => nav(v ? { view: v } : {})}
              aria-current={active ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </button>
          );
        })}
      </nav>
      <div className="space-y-3 border-t border-primary/10 px-5 py-4 text-xs">
        <div className="flex flex-wrap gap-1.5">
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-bold text-amber-700 dark:text-amber-300">
            {localDev ? "Local database" : "Preview database"}
          </span>
          {localDev && (
            <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 font-bold text-destructive">
              Local dev sign-in
            </span>
          )}
        </div>
        <div className="text-muted-foreground">
          Signed in as
          <div className="truncate font-semibold text-foreground" title={session.data.email}>
            {session.data.email}
          </div>
        </div>
        {!localDev && (
          <a
            href="/cdn-cgi/access/logout"
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </a>
        )}
      </div>
    </div>
  );

  return (
    <ToastProvider>
      <DirtyProvider value={dirty}>
        <div className="min-h-screen bg-background lg:grid lg:grid-cols-[16rem_1fr]">
          <aside className="hidden border-r border-primary/10 bg-card lg:sticky lg:top-0 lg:block lg:h-screen">
            {sidebar}
          </aside>
          {menuOpen && (
            <div className="fixed inset-0 z-40 lg:hidden">
              <button
                type="button"
                aria-label="Close menu"
                className="absolute inset-0 bg-foreground/30"
                onClick={() => setMenuOpen(false)}
              />
              <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-card shadow-card">
                {sidebar}
              </aside>
            </div>
          )}
          <div className="min-w-0">
            <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-primary/10 bg-card/95 px-4 py-3 backdrop-blur lg:hidden">
              <button
                type="button"
                className="rounded-full p-1.5"
                aria-label="Open menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </button>
              <span className="font-extrabold tracking-tight">
                TryAITools <span className="text-primary">Admin</span>
              </span>
              {localDev && (
                <span className="ml-auto rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive">
                  Local dev
                </span>
              )}
            </header>
            <ListStateProvider value={{ params: listParams, set: setList }}>
              <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
                {!view && <Dashboard nav={nav} />}
                {view === "tools" &&
                  (search.slug || search.new ? (
                    <ToolEditor key={search.slug ?? "new"} slug={search.slug} nav={nav} />
                  ) : (
                    <ToolsList nav={nav} />
                  ))}
                {view === "categories" && <CategoriesView startNew={search.new === "1"} />}
                {view === "pages" &&
                  (search.slug ? (
                    <PageEditor key={search.slug} pageKey={search.slug} nav={nav} />
                  ) : (
                    <PagesList nav={nav} />
                  ))}
                {view === "news" && <NewsView />}
                {view === "offers" &&
                  (search.slug || search.new ? (
                    <OfferEditor key={search.slug ?? "new"} id={search.slug} nav={nav} />
                  ) : (
                    <OffersList nav={nav} />
                  ))}
                {view === "blog" &&
                  (search.slug || search.new ? (
                    <PostEditor key={search.slug ?? "new"} slug={search.slug} nav={nav} />
                  ) : (
                    <BlogList nav={nav} />
                  ))}
                {(view === "courses" ||
                  view === "tutorials" ||
                  view === "gadgets" ||
                  view === "agents" ||
                  view === "guest-articles") &&
                  (search.slug || search.new ? (
                    <SectionEditor
                      key={`${view}|${search.slug ?? "new"}`}
                      view={view}
                      slug={search.slug}
                      nav={nav}
                    />
                  ) : (
                    <SectionList key={view} view={view} nav={nav} />
                  ))}
              </main>
            </ListStateProvider>
          </div>
        </div>
      </DirtyProvider>
    </ToastProvider>
  );
}
