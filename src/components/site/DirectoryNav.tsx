// The directory navigation shared by AI Tools, AI Gadgets, the Learning Hub and AI Agents: a category sidebar on the left
// from xl (1280px), and below xl (phones, tablets, tablets in landscape) a compact "Category: <current>" disclosure
// whose options wrap (no sideways scrolling, no long chip rows). At lg the 16rem sidebar left too little room and cut
// long names off; labels now wrap everywhere instead of being truncated. Items are links (pre-built pages such as
// /<category-slug>) or buttons (filters on the same page).
import { ChevronDown, LayoutGrid } from "lucide-react";
import { CategoryIcon } from "@/components/site/CategoryIcon";
import { dropAI } from "@/lib/tool-utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { categoryPath } from "@/lib/urls";

export type NavItem = {
  key: string;
  label: string;
  count?: number | undefined;
  href?: string | undefined;
  icon?: ReactNode;
  /** Optional heading: a heading is shown above the first item of each group. */
  group?: string | undefined;
};

type NavProps = {
  /** Heading above the list, e.g. "Categories". */
  title: string;
  items: NavItem[];
  /** The key of the active item ("" for "All"). */
  current: string;
  /** For button items (same-page filters). */
  onSelect?: ((key: string) => void) | undefined;
};

const itemCls = (on: boolean) =>
  `flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    on
      ? "bg-primary text-primary-foreground"
      : "text-foreground/80 hover:bg-accent hover:text-primary"
  }`;

function Item({
  item,
  on,
  onSelect,
}: {
  item: NavItem;
  on: boolean;
  onSelect?: NavProps["onSelect"];
}) {
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {item.icon}
        <span className="min-w-0 break-words leading-snug">{item.label}</span>
      </span>
      {item.count !== undefined && (
        <span
          className={`shrink-0 text-xs ${on ? "text-primary-foreground/85" : "text-muted-foreground"}`}
        >
          {item.count.toLocaleString()}
        </span>
      )}
    </>
  );
  // A link either way, so it works before the page's script loads and can open in a new tab; with onSelect a plain
  // click filters in place instead of loading the page again.
  return item.href ? (
    <a
      href={item.href}
      aria-current={on ? (onSelect ? "true" : "page") : undefined}
      onClick={
        onSelect &&
        ((e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onSelect(item.key);
        })
      }
      className={itemCls(on)}
    >
      {body}
    </a>
  ) : (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onSelect?.(item.key)}
      className={itemCls(on)}
    >
      {body}
    </button>
  );
}

/** The items, with a group heading wherever the group changes. */
function Items({ items, current, onSelect }: Omit<NavProps, "title">) {
  return (
    <>
      {items.map((it, i) => (
        <span key={it.key || "all"} className="contents">
          {it.group && it.group !== items[i - 1]?.group && (
            <span className="col-span-full px-3 pb-1 pt-3 text-[0.7rem] font-bold uppercase tracking-wider text-muted-foreground">
              {it.group}
            </span>
          )}
          <Item item={it} on={it.key === current} onSelect={onSelect} />
        </span>
      ))}
    </>
  );
}

/** The left sidebar (xl and up). */
export function DirectorySidebar({ title, items, current, onSelect }: NavProps) {
  return (
    <aside
      aria-label={title}
      className="hidden xl:sticky xl:top-24 xl:block xl:max-h-[calc(100vh-7rem)] xl:w-64 xl:shrink-0 xl:overflow-y-auto xl:rounded-3xl xl:border xl:border-border xl:bg-secondary xl:p-3"
    >
      <p className="px-3 pb-2 pt-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <nav aria-label={title} className="flex flex-col gap-0.5">
        <Items items={items} current={current} onSelect={onSelect} />
      </nav>
    </aside>
  );
}

/** Below xl: one compact row showing the current category; opening it lists every category in a wrapping grid. */
export function DirectoryNavMobile({
  title,
  items,
  current,
  onSelect,
  className = "",
  hideFrom = "xl",
}: NavProps & { className?: string; hideFrom?: "lg" | "xl" }) {
  const active = items.find((it) => it.key === current) ?? items[0];
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  // The open list overlays the content (absolute), so opening never changes the page height or scroll position.
  // An open list closes once the page itself scrolls (touch, wheel, trackpad or keys) more than a few pixels, so it never
  // covers the content. Scrolling inside the list does not move the page (overscroll-contain), so it stays open.
  useEffect(() => {
    if (!open) return;
    const from = window.scrollY;
    const onScroll = () => {
      if (Math.abs(window.scrollY - from) > 24) ref.current?.removeAttribute("open");
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [open]);
  return (
    // Sticky just below the floating header bar (68px tall on phones, 80px from sm) while the page scrolls.
    <details
      ref={ref}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className={`group sticky top-[4.75rem] z-30 rounded-2xl border border-primary/20 bg-card/95 shadow-soft backdrop-blur sm:top-[5.5rem] ${hideFrom === "lg" ? "lg:hidden" : "xl:hidden"} ${className}`}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2.5 pl-2.5 pr-4 text-sm [&::-webkit-details-marker]:hidden">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <LayoutGrid aria-hidden className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1 break-words">
          <span className="text-muted-foreground">{title}: </span>
          <span className="font-semibold">{active?.label}</span>
          {active?.count !== undefined && (
            <span className="text-muted-foreground"> ({active.count.toLocaleString()})</span>
          )}
        </span>
        <ChevronDown
          aria-hidden
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <nav
        aria-label={title}
        className="absolute inset-x-0 top-full mt-2 grid max-h-[calc(100dvh-10rem)] grid-cols-1 gap-0.5 overflow-y-auto overscroll-contain rounded-2xl border border-primary/20 bg-card p-2 shadow-soft sm:grid-cols-2 lg:grid-cols-3"
        onClick={(e) => {
          // a same-page choice closes the menu; a link navigates away anyway
          if ((e.target as HTMLElement).closest("a, button"))
            e.currentTarget.parentElement?.removeAttribute("open");
        }}
      >
        <Items items={items} current={current} onSelect={onSelect} />
      </nav>
    </details>
  );
}

/** The AI Tools sidebar: "All Tools" (the complete directory at /tools), then each category page. */
export function toolCategoryNav(
  categories: { name: string; slug: string; toolCount: number }[],
  total: number,
): NavItem[] {
  return [
    {
      key: "",
      label: "All Tools",
      count: total,
      href: "/tools",
      icon: <LayoutGrid aria-hidden className="h-4 w-4 opacity-80" />,
    },
    ...categories.map((c) => ({
      key: c.slug,
      label: dropAI(c.name),
      count: c.toolCount,
      href: categoryPath(c.slug),
      icon: <CategoryIcon slug={c.slug} className="h-4 w-4 opacity-80" />,
    })),
  ];
}
