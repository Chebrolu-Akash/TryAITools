// The navbar's site-wide search: a button, Ctrl/Cmd+K, and a command-palette style panel over the current page. Results
// come from /api/search?scope=site (src/static/search.ts), which also picks each result's canonical URL. A native modal
// <dialog> gives the focus trap, Escape, the inert page behind it and focus back on the button, with no extra bundle.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  BookOpen,
  Bot,
  Cpu,
  GraduationCap,
  LayoutGrid,
  Loader2,
  Newspaper,
  PenLine,
  PlayCircle,
  Search,
  Tags,
  X,
} from "lucide-react";
import { Highlight } from "@/components/site/SearchSuggest";
import { searchSite } from "@/lib/catalog/search-client";
import type { SearchHit, SiteSearchData } from "@/static/search";

const TYPES: Record<SearchHit["type"], { label: string; one: string; Icon: typeof Search }> = {
  tool: { label: "AI Tools", one: "Tool", Icon: LayoutGrid },
  category: { label: "Categories", one: "Category", Icon: Tags },
  agent: { label: "AI Agents", one: "Agent", Icon: Bot },
  course: { label: "Courses", one: "Course", Icon: GraduationCap },
  book: { label: "Books", one: "Book", Icon: BookOpen },
  tutorial: { label: "Tutorials", one: "Tutorial", Icon: PlayCircle },
  gadget: { label: "Gadgets", one: "Gadget", Icon: Cpu },
  news: { label: "AI News", one: "News", Icon: Newspaper },
  "guest article": { label: "Guest Articles", one: "Article", Icon: PenLine },
  "blog post": { label: "Blog", one: "Blog", Icon: PenLine },
};
const BROWSE = [
  { href: "/tools", ...TYPES.tool },
  { href: "/agents", ...TYPES.agent },
  { href: "/learn/courses", ...TYPES.course },
  { href: "/learn/books", ...TYPES.book },
  { href: "/gadgets", ...TYPES.gadget },
  { href: "/news", ...TYPES.news },
];
export const SEARCH_DEBOUNCE_MS = 200;
const SEARCH_TIMEOUT_MS = 10_000;

export function SiteSearch() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // The dialog gives the focus back to what had it. Opened by the shortcut with nothing focused, that is the page itself.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // autofill sends key events without a key
      if (e.key?.toLowerCase() !== "k" || e.ctrlKey === e.metaKey || e.shiftKey || e.altKey) return;
      if (e.defaultPrevented || e.repeat) return;
      const el = e.target;
      if (el instanceof HTMLElement && el.closest("input, textarea, select, [contenteditable]"))
        return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search the site"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        title="Search (Ctrl+K)"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-foreground/75 transition-colors hover:bg-primary/10 hover:text-primary lg:h-9 lg:w-9"
      >
        <Search aria-hidden className="h-5 w-5" />
      </button>
      {open && <SearchPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, SiteSearchData>());
  const listId = useId();
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ q: string; data: SiteSearchData | null }>(); // null = failed
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);

  const q = typed.trim().replace(/\s+/g, " ").toLowerCase();
  const fresh = result?.q === q ? result : undefined;
  const failed = fresh?.data === null;
  const loading = q !== "" && !fresh;
  // the previous results stay (dimmed) while the next ones load, so the panel does not flicker
  const data = q ? result?.data : null;
  const hits = data?.hits ?? [];
  const allTools = data && data.total > hits.filter((h) => h.type === "tool").length;

  useLayoutEffect(() => {
    const d = dialog.current;
    d?.showModal();
    input.current?.focus();
    return () => d?.close(); // gives the focus back
  }, []);

  // the page behind stays where it is; its scrollbar's room is kept, so nothing shifts
  useLayoutEffect(() => {
    const root = document.documentElement;
    const { overflow, scrollbarGutter } = root.style;
    if (root.scrollHeight > root.clientHeight) root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = overflow;
      root.style.scrollbarGutter = scrollbarGutter;
    };
  }, []);

  // an on-screen keyboard covers the page without resizing it: keep the panel in the part still visible
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const fit = () => {
      if (!dialog.current || !view || view.scale > 1) return; // pinch-zoomed: leave it alone
      dialog.current.style.height = `${view.height}px`;
      dialog.current.style.top = `${view.offsetTop}px`;
    };
    fit();
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    return () => {
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
    };
  }, []);

  useEffect(() => {
    if (!q) return;
    const show = (data: SiteSearchData | null) => {
      setResult({ q, data });
      setActive(0);
    };
    const known = cache.current.get(q);
    if (known) return show(known);
    const abort = new AbortController();
    let timer = setTimeout(() => {
      timer = setTimeout(() => {
        show(null);
        abort.abort();
      }, SEARCH_TIMEOUT_MS);
      searchSite(q, abort.signal)
        .then(
          (data) => {
            cache.current.set(q, data);
            if (!abort.signal.aborted) show(data);
          },
          () => abort.signal.aborted || show(null),
        )
        .finally(() => clearTimeout(timer));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [q, attempt]);

  const pressedOutside = useRef(false);
  const option = (i: number) => list.current?.querySelector<HTMLElement>(`[data-i="${i}"]`);
  useEffect(() => {
    option(active)?.scrollIntoView({ block: "nearest" });
  }, [active, result]);

  const summary = data?.close
    ? `No exact match, ${hits.length} similar`
    : `${hits.length} ${hits.length === 1 ? "result" : "results"}`;
  const count = hits.length + (allTools ? 1 : 0);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (count) setActive((active + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (fresh) option(active)?.click(); // never a result of an older query
    } else if (e.key === "Escape") {
      e.preventDefault(); // a search field would clear its text first
      onClose();
    } else if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) e.preventDefault();
  };
  const optionProps = (i: number) => ({
    id: `${listId}-${i}`,
    "data-i": i,
    role: "option" as const,
    "aria-selected": i === active,
    tabIndex: -1,
    onMouseMove: () => i !== active && setActive(i),
    onClick: onClose,
  });

  return (
    <dialog
      ref={dialog}
      aria-label="Search the site"
      onCancel={onClose}
      // the dialog fills the screen: a click on it, outside the panel, is a click outside. The press must start there too
      // (selecting the typed text may end there); closing on the press would let a tap reach the page behind.
      onMouseDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
      onClick={(e) => e.target === e.currentTarget && pressedOutside.current && onClose()}
      className="fixed inset-0 m-0 hidden h-dvh max-h-none w-full max-w-none justify-center overflow-hidden overscroll-contain bg-foreground/30 p-3 pt-3 text-foreground backdrop:bg-transparent open:flex sm:pt-[12vh]"
    >
      <div className="flex max-h-full w-full max-w-2xl flex-col self-start overflow-hidden rounded-2xl border border-border bg-popover text-left text-popover-foreground shadow-[0_24px_60px_-20px_rgb(40_30_120/.5)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-150 sm:max-h-[70vh]">
        <div className="flex shrink-0 items-center gap-3 border-b border-border pl-4 pr-2">
          {loading ? (
            <Loader2
              aria-hidden
              className="h-5 w-5 shrink-0 text-primary motion-safe:animate-spin"
            />
          ) : (
            <Search aria-hidden className="h-5 w-5 shrink-0 text-primary" />
          )}
          <input
            ref={input}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-label="Search AI tools, agents, courses, books and more"
            aria-autocomplete="list"
            aria-expanded={count > 0}
            aria-controls={listId}
            aria-activedescendant={count ? `${listId}-${active}` : undefined}
            placeholder="Search AI tools, agents, courses, books..."
            maxLength={100}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            // 16px: a smaller font makes iOS zoom the page
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div tabIndex={-1} className="min-h-0 overflow-y-auto overscroll-contain outline-none">
          <p role="status" className="sr-only">
            {loading ? "Searching" : failed || !q ? "" : summary}
          </p>
          {!q ? (
            <nav aria-label="Browse" className="p-4">
              <p className="text-xs font-semibold text-muted-foreground">Or browse</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {BROWSE.map(({ href, label, Icon }) => (
                  <a
                    key={href}
                    href={href}
                    onClick={onClose}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border sm:min-h-10 border-border px-3.5 text-sm font-medium transition-colors hover:border-primary/40 hover:text-primary"
                  >
                    <Icon aria-hidden className="h-4 w-4 text-primary" />
                    {label}
                  </a>
                ))}
              </div>
            </nav>
          ) : failed ? (
            <div role="alert" className="px-4 py-8 text-center text-sm text-muted-foreground">
              Search isn't available right now.{" "}
              <button
                type="button"
                className="font-semibold text-primary hover:underline"
                onClick={() => {
                  setResult(undefined);
                  setAttempt(attempt + 1);
                  input.current?.focus();
                }}
              >
                Try again
              </button>
            </div>
          ) : count === 0 ? (
            <p className="break-words px-4 py-8 text-center text-sm text-muted-foreground">
              {loading ? "Searching…" : `No results for “${typed.trim()}”. Try a shorter word.`}
            </p>
          ) : null}
          {data?.close && (
            <p aria-hidden className="px-5 pt-4 text-sm text-muted-foreground">
              No exact match. Did you mean:
            </p>
          )}
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label="Search results"
            hidden={failed || count === 0}
            className={`p-2 transition-opacity ${loading ? "opacity-60" : ""}`}
          >
            {[...new Set(hits.map((h) => h.type))].map((type) => (
              <div key={type} role="group" aria-labelledby={`${listId}-${type.replace(" ", "-")}`}>
                <p
                  id={`${listId}-${type.replace(" ", "-")}`}
                  role="presentation"
                  className="px-3 pb-1 pt-2.5 text-xs font-semibold text-muted-foreground"
                >
                  {TYPES[type].label}
                </p>
                {hits.map(
                  (h, i) =>
                    h.type === type && (
                      <Row
                        key={h.href}
                        hit={h}
                        query={result!.q}
                        active={i === active}
                        props={optionProps(i)}
                      />
                    ),
                )}
              </div>
            ))}
            {allTools && (
              <a
                {...optionProps(hits.length)}
                href={`/tools?q=${encodeURIComponent(result!.q)}`}
                className={`mt-1 block rounded-xl px-3 py-2.5 text-sm font-semibold text-primary ${active === hits.length ? "bg-secondary" : ""}`}
              >
                See all {data.total} tools for “{result!.q}”
              </a>
            )}
          </div>
        </div>

        <p
          aria-hidden
          className="hidden shrink-0 gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground sm:flex"
        >
          <span>↑↓ to move</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </p>
      </div>
    </dialog>
  );
}

function Row({
  hit,
  query,
  active,
  props,
}: {
  hit: SearchHit;
  query: string;
  active: boolean;
  props: React.HTMLAttributes<HTMLAnchorElement>;
}) {
  const { one, Icon } = TYPES[hit.type];
  const [image, setImage] = useState<"loading" | "loaded" | "failed">("loading");
  const sub = [hit.by, hit.text].filter(Boolean).join(" — ");
  const title = hit.title.toLowerCase();
  const marked = [query, ...query.split(" ")].find((t) => t.length > 1 && title.includes(t)) ?? "";
  return (
    <>
      <a
        {...props}
        href={hit.href}
        // scrolled to with the keyboard, the first row brings its heading along
        className={`flex scroll-my-10 items-center gap-3 rounded-xl px-3 py-2 ${active ? "bg-secondary" : ""}`}
      >
        <span
          aria-hidden
          className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-background text-primary"
        >
          {(!hit.image || image !== "loaded") && <Icon className="h-4 w-4" />}
          {hit.image && image !== "failed" && (
            <img
              src={hit.image}
              alt=""
              decoding="async"
              onLoad={() => setImage("loaded")}
              onError={() => setImage("failed")}
              className={`absolute inset-0 ${
                hit.type === "tool" || hit.type === "agent"
                  ? "m-auto h-6 w-6 object-contain"
                  : "h-full w-full object-cover"
              }`}
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${active ? "text-primary" : ""}`}>
            <Highlight text={hit.title} query={marked} />
          </span>
          {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
          {one}
        </span>
      </a>
    </>
  );
}
